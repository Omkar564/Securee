import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { circuitBreaker } from '../transfers/circuit-breaker';
import { runIntegrityCheck } from '../ledger/service';

export const adminRouter = Router();

adminRouter.use(authenticate);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ── GET /api/admin/summary — KPI Dashboard Metrics ───────────────────────────
adminRouter.get(
  '/summary',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    // 1. Transaction stats (today / overall)
    const statsRes = await pool.query(`
      SELECT
        COUNT(*) AS total_transfers,
        COALESCE(SUM(amount_paise), 0) AS total_volume_paise,
        COUNT(*) FILTER (WHERE status = 'COMPLETED') AS completed_count,
        COUNT(*) FILTER (WHERE status = 'FAILED' OR status = 'REVERSED') AS failed_count,
        COUNT(*) FILTER (WHERE status = 'PENDING') AS pending_count,
        COUNT(*) FILTER (WHERE status = 'REVIEW') AS review_count
      FROM transfers
    `);

    const stats = statsRes.rows[0];
    const totalCount = parseInt(stats.total_transfers, 10);
    const completedCount = parseInt(stats.completed_count, 10);
    const successRate = totalCount > 0 ? Number(((completedCount / totalCount) * 100).toFixed(1)) : 100;

    // 2. Open mismatches / exceptions
    const exRes = await pool.query(
      "SELECT COUNT(*) FROM exceptions WHERE status IN ('OPEN', 'PROPOSED')"
    );
    const openMismatches = parseInt(exRes.rows[0].count, 10);

    // 3. Hourly volume (last 24 hours) for charts
    const hourlyRes = await pool.query(`
      SELECT
        TO_CHAR(date_trunc('hour', created_at), 'HH24:00') AS hour,
        COUNT(*) AS count,
        COALESCE(SUM(amount_paise), 0) AS volume_paise
      FROM transfers
      WHERE created_at >= NOW() - INTERVAL '24 hours'
      GROUP BY date_trunc('hour', created_at)
      ORDER BY date_trunc('hour', created_at) ASC
    `);

    // 4. Status distribution for charts
    const statusRes = await pool.query(`
      SELECT status, COUNT(*) AS count
      FROM transfers
      GROUP BY status
    `);

    // 5. System account balances (SUSPENSE, SETTLEMENT, BANK_NOSTRO)
    const sysAccRes = await pool.query(
      `SELECT type, balance_paise::text FROM accounts WHERE type IN ('SUSPENSE', 'SETTLEMENT', 'BANK_NOSTRO')`
    );
    const sysBalances: Record<string, string> = {};
    for (const r of sysAccRes.rows) {
      sysBalances[r.type] = r.balance_paise;
    }

    // 6. Daily volume (last 14 days) for real trend chart
    const dailyRes = await pool.query(`
      SELECT
        TO_CHAR(date_trunc('day', created_at), 'DD Mon') AS day,
        COUNT(*) AS count,
        COALESCE(SUM(amount_paise), 0) AS volume_paise
      FROM transfers
      WHERE created_at >= NOW() - INTERVAL '14 days'
      GROUP BY date_trunc('day', created_at)
      ORDER BY date_trunc('day', created_at) ASC
    `);

    // 7. Circuit breaker state
    const cbState = circuitBreaker.getState();

    res.json({
      data: {
        kpis: {
          totalCount,
          totalVolumePaise: stats.total_volume_paise,
          completedCount,
          failedCount: parseInt(stats.failed_count, 10),
          pendingCount: parseInt(stats.pending_count, 10),
          reviewCount: parseInt(stats.review_count, 10),
          successRate,
          openMismatches,
          nostroBalancePaise: sysBalances.BANK_NOSTRO || '0',
          suspenseBalancePaise: sysBalances.SUSPENSE || '0',
          settlementBalancePaise: sysBalances.SETTLEMENT || '0',
        },
        hourlyVolume: hourlyRes.rows,
        dailyVolume: dailyRes.rows,
        statusDistribution: statusRes.rows,
        circuitBreaker: cbState,
      },
    });
  })
);

// ── GET /api/admin/integrity-check — Section 5.3 endpoint ────────────────────
adminRouter.get(
  '/integrity-check',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await runIntegrityCheck();
    res.json({ data: result });
  })
);

// ── POST /api/admin/circuit-breaker/reset ────────────────────────────────────
adminRouter.post(
  '/circuit-breaker/reset',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    circuitBreaker.reset();
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'CIRCUIT_BREAKER_RESET', 'system', NULL, $2, $3)`,
      [req.user!.id, req.ip, JSON.stringify({ state: circuitBreaker.getState() })]
    );
    res.json({ data: { state: circuitBreaker.getState() } });
  })
);

// ── GET /api/admin/users — List & search users ────────────────────────────────
adminRouter.get(
  '/users',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { role, kycStatus, search, page = '1', limit = '50' } = req.query as any;
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (p - 1) * l;

    const conditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (role) {
      conditions.push(`role = $${pIdx++}`);
      params.push(role);
    }
    if (kycStatus) {
      conditions.push(`kyc_status = $${pIdx++}`);
      params.push(kycStatus);
    }
    if (search) {
      conditions.push(`(name ILIKE $${pIdx} OR email ILIKE $${pIdx} OR phone ILIKE $${pIdx})`);
      params.push(`%${search}%`);
      pIdx++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(`SELECT COUNT(*) FROM users ${whereClause}`, params);
    const total = parseInt(countRes.rows[0].count, 10);

    const result = await pool.query(
      `SELECT id, name, email, phone, role, kyc_status, failed_attempts, locked_until, created_at
         FROM users
        ${whereClause}
        ORDER BY created_at DESC
        LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, l, offset]
    );

    res.json({
      data: {
        users: result.rows,
        pagination: { page: p, limit: l, total, totalPages: Math.ceil(total / l) },
      },
    });
  })
);

// ── PATCH /api/admin/users/:id/kyc — Verify or Reject KYC ─────────────────────
adminRouter.patch(
  '/users/:id/kyc',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const { kycStatus } = req.body;

    if (!['VERIFIED', 'REJECTED'].includes(kycStatus)) {
      res.status(400).json({ error: { code: 'INVALID_STATUS', message: 'kycStatus must be VERIFIED or REJECTED' } });
      return;
    }

    const prevRes = await pool.query('SELECT kyc_status FROM users WHERE id = $1', [id]);
    if (prevRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'User not found' } });
      return;
    }

    const updateRes = await pool.query(
      'UPDATE users SET kyc_status = $1 WHERE id = $2 RETURNING id, name, email, role, kyc_status',
      [kycStatus, id]
    );

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'KYC_STATUS_UPDATED', 'users', $2, $3, $4)`,
      [req.user!.id, id, req.ip, JSON.stringify({ previousStatus: prevRes.rows[0].kyc_status, newStatus: kycStatus })]
    );

    res.json({ data: updateRes.rows[0] });
  })
);

// ── GET /api/admin/limits — View limits configuration ────────────────────────
adminRouter.get(
  '/limits',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await pool.query('SELECT * FROM limits_config ORDER BY mode ASC');
    res.json({ data: result.rows });
  })
);

// ── PUT /api/admin/limits/:mode — Update mode limits ─────────────────────────
adminRouter.put(
  '/limits/:mode',
  authorize('ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const { mode } = req.params;
    const { perTxnPaise, dailyPaise } = req.body;

    const result = await pool.query(
      `UPDATE limits_config
          SET per_txn_paise = COALESCE($1, per_txn_paise),
              daily_paise = COALESCE($2, daily_paise)
        WHERE mode = $3
        RETURNING *`,
      [perTxnPaise, dailyPaise, mode]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Mode not found' } });
      return;
    }

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'LIMITS_UPDATED', 'limits_config', NULL, $2, $3)`,
      [req.user!.id, req.ip, JSON.stringify({ mode, perTxnPaise, dailyPaise })]
    );

    res.json({ data: result.rows[0] });
  })
);

// ── GET /api/admin/settings — View app settings ───────────────────────────────
adminRouter.get(
  '/settings',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await pool.query('SELECT * FROM app_settings ORDER BY key ASC');
    const settingsMap: Record<string, string> = {};
    for (const r of result.rows) {
      settingsMap[r.key] = r.value;
    }
    res.json({ data: settingsMap });
  })
);

// ── PUT /api/admin/settings — Update app settings ────────────────────────────
adminRouter.put(
  '/settings',
  authorize('ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const updates = req.body;
    for (const [key, value] of Object.entries(updates)) {
      await pool.query(
        'INSERT INTO app_settings (key, value) VALUES ($1, $2) ON CONFLICT (key) DO UPDATE SET value = $2',
        [key, String(value)]
      );
    }

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'APP_SETTINGS_UPDATED', 'app_settings', NULL, $2, $3)`,
      [req.user!.id, req.ip, JSON.stringify(updates)]
    );

    res.json({ data: { message: 'Settings updated' } });
  })
);

// ── GET /api/admin/audit-log — Searchable read-only audit log ─────────────────
adminRouter.get(
  '/audit-log',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { action, entity, search, page = '1', limit = '50' } = req.query as any;
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(100, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (p - 1) * l;

    const conditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (action) {
      conditions.push(`al.action = $${pIdx++}`);
      params.push(action);
    }
    if (entity) {
      conditions.push(`al.entity = $${pIdx++}`);
      params.push(entity);
    }
    if (search) {
      conditions.push(`(u.name ILIKE $${pIdx} OR u.email ILIKE $${pIdx} OR al.action ILIKE $${pIdx})`);
      params.push(`%${search}%`);
      pIdx++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM audit_log al LEFT JOIN users u ON u.id = al.actor_id ${whereClause}`,
      params
    );
    const total = parseInt(countRes.rows[0].count, 10);

    const result = await pool.query(
      `SELECT al.*, u.name AS actor_name, u.email AS actor_email, u.role AS actor_role
         FROM audit_log al
         LEFT JOIN users u ON u.id = al.actor_id
        ${whereClause}
        ORDER BY al.created_at DESC
        LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, l, offset]
    );

    res.json({
      data: {
        logs: result.rows,
        pagination: { page: p, limit: l, total, totalPages: Math.ceil(total / l) },
      },
    });
  })
);
