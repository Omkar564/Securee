import { Router, Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { pool } from '../../db/pool';
import { config } from '../../config';
import { authenticate } from '../../middleware/auth';

export const eventsRouter = Router();

// In-memory registry of SSE connections by user ID
const sseClients = new Map<string, Set<Response>>();

export function broadcastToUser(userId: string, data: any) {
  const userClients = sseClients.get(userId);
  if (userClients) {
    const payload = `data: ${JSON.stringify(data)}\n\n`;
    for (const client of userClients) {
      try {
        client.write(payload);
      } catch {
        userClients.delete(client);
      }
    }
  }
}

export function broadcastToAll(data: any) {
  const payload = `data: ${JSON.stringify(data)}\n\n`;
  for (const [_userId, clients] of sseClients.entries()) {
    for (const client of clients) {
      try {
        client.write(payload);
      } catch {
        clients.delete(client);
      }
    }
  }
}

// ── GET /api/events (SSE Stream) ─────────────────────────────────────────────
// Supports token in query param (?token=...) or Authorization header for EventSource
eventsRouter.get('/', (req: Request, res: Response) => {
  let token = req.query.token as string;
  if (!token && req.headers.authorization?.startsWith('Bearer ')) {
    token = req.headers.authorization.slice(7);
  }

  if (!token) {
    res.status(401).json({ error: { code: 'UNAUTHORIZED', message: 'Token required for SSE' } });
    return;
  }

  let user: any;
  try {
    user = jwt.verify(token, config.jwt.secret);
  } catch {
    res.status(401).json({ error: { code: 'INVALID_TOKEN', message: 'Invalid or expired token' } });
    return;
  }

  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // disable proxy buffering
  res.flushHeaders?.();

  // Register client
  if (!sseClients.has(user.id)) {
    sseClients.set(user.id, new Set());
  }
  sseClients.get(user.id)!.add(res);

  // Send connected ping
  res.write(`data: ${JSON.stringify({ type: 'CONNECTED', timestamp: new Date().toISOString() })}\n\n`);

  // Keep alive heartbeat every 20 seconds
  const heartbeat = setInterval(() => {
    try {
      res.write(': heartbeat\n\n');
    } catch {
      clearInterval(heartbeat);
    }
  }, 20000);

  req.on('close', () => {
    clearInterval(heartbeat);
    const clients = sseClients.get(user.id);
    if (clients) {
      clients.delete(res);
      if (clients.size === 0) {
        sseClients.delete(user.id);
      }
    }
  });
});

// ── Notification endpoints (require standard auth header) ────────────────────
eventsRouter.get('/notifications', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { unreadOnly = 'false', page = '1', limit = '20' } = req.query as any;

    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 20));
    const offset = (p - 1) * l;

    let whereClause = 'WHERE user_id = $1';
    const params: any[] = [userId];

    if (unreadOnly === 'true') {
      whereClause += ' AND read = false';
    }

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM notifications ${whereClause}`,
      params
    );
    const total = parseInt(countRes.rows[0].count, 10);

    const result = await pool.query(
      `SELECT * FROM notifications
       ${whereClause}
       ORDER BY created_at DESC
       LIMIT $2 OFFSET $3`,
      [userId, l, offset]
    );

    res.json({
      data: {
        notifications: result.rows,
        pagination: {
          page: p,
          limit: l,
          total,
          totalPages: Math.ceil(total / l),
        },
      },
    });
  } catch (err) {
    next(err);
  }
});

eventsRouter.get('/notifications/count', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const result = await pool.query(
      'SELECT COUNT(*) FROM notifications WHERE user_id = $1 AND read = false',
      [userId]
    );
    res.json({ data: { unreadCount: parseInt(result.rows[0].count, 10) } });
  } catch (err) {
    next(err);
  }
});

eventsRouter.patch('/notifications/:id/read', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { id } = req.params;
    const userId = req.user!.id;

    await pool.query(
      'UPDATE notifications SET read = true WHERE id = $1 AND user_id = $2',
      [id, userId]
    );

    res.json({ data: { message: 'Marked as read' } });
  } catch (err) {
    next(err);
  }
});

eventsRouter.patch('/notifications/read-all', authenticate, async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    await pool.query(
      'UPDATE notifications SET read = true WHERE user_id = $1 AND read = false',
      [userId]
    );
    res.json({ data: { message: 'All notifications marked as read' } });
  } catch (err) {
    next(err);
  }
});
