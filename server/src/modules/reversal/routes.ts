import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { failExternalTransfer } from '../transfers/engine';

export const reversalRouter = Router();

reversalRouter.use(authenticate);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ── GET /api/reversals/failed ────────────────────────────────────────────────
reversalRouter.get(
  '/failed',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { page = '1', limit = '50' } = req.query as any;
    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (p - 1) * l;

    const countRes = await pool.query(
      "SELECT COUNT(*) FROM transfers WHERE status IN ('FAILED', 'REVERSED', 'REVIEW')"
    );
    const total = parseInt(countRes.rows[0].count, 10);

    const result = await pool.query(
      `SELECT t.*,
              sa.account_number AS source_account_number,
              da.account_number AS destination_account_number,
              u.name AS user_name, u.email AS user_email
         FROM transfers t
         JOIN accounts sa ON sa.id = t.source_account_id
         LEFT JOIN accounts da ON da.id = t.destination_account_id
         LEFT JOIN users u ON u.id = t.user_id
        WHERE t.status IN ('FAILED', 'REVERSED', 'REVIEW')
        ORDER BY t.created_at DESC
        LIMIT $1 OFFSET $2`,
      [l, offset]
    );

    res.json({
      data: {
        transfers: result.rows,
        pagination: {
          page: p,
          limit: l,
          total,
          totalPages: Math.ceil(total / l),
        },
      },
    });
  })
);

// ── GET /api/reversals/reversed ──────────────────────────────────────────────
reversalRouter.get(
  '/reversed',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await pool.query(
      `SELECT t.id, t.mode, t.amount_paise, t.status, t.reason_code, t.created_at,
              le.id AS ledger_entry_id, le.entry_type, le.amount_paise AS entry_amount_paise,
              le.balance_after_paise, le.reverses_entry_id, le.created_at AS entry_created_at,
              a.account_number
         FROM transfers t
         JOIN ledger_entries le ON le.transfer_id = t.id AND le.is_reversal = true
         JOIN accounts a ON a.id = le.account_id
        ORDER BY le.created_at DESC`
    );

    res.json({ data: result.rows });
  })
);

// ── POST /api/reversals/manual ───────────────────────────────────────────────
reversalRouter.post(
  '/manual',
  authorize('ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const { transferId, reasonCode = 'MANUAL_STAFF_REVERSAL' } = req.body;

    const transferRes = await pool.query('SELECT * FROM transfers WHERE id = $1', [transferId]);
    if (transferRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Transfer not found' } });
      return;
    }

    const t = transferRes.rows[0];
    if (t.status === 'REVERSED') {
      res.status(400).json({ error: { code: 'ALREADY_REVERSED', message: 'Transfer is already reversed' } });
      return;
    }

    await failExternalTransfer(transferId, reasonCode);

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'MANUAL_REVERSAL_TRIGGERED', 'transfers', $2, $3, $4)`,
      [req.user!.id, transferId, req.ip, JSON.stringify({ reasonCode })]
    );

    res.json({ data: { message: 'Transfer reversed successfully', transferId } });
  })
);
