import { Router, Request, Response, NextFunction } from 'express';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { runIntegrityCheck } from './service';

export const ledgerRouter = Router();

ledgerRouter.use(authenticate);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ── GET /entries — List all ledger entries (Teller/Admin/Auditor) ─────────────
ledgerRouter.get(
  '/entries',
  authorize('TELLER', 'ADMIN', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { accountId, transferId, startDate, endDate, isReversal, page = '1', limit = '50' } =
      req.query as any;

    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (p - 1) * l;

    const conditions: string[] = [];
    const params: any[] = [];
    let paramIndex = 1;

    if (accountId) {
      conditions.push(`le.account_id = $${paramIndex}`);
      params.push(accountId);
      paramIndex++;
    }

    if (transferId) {
      conditions.push(`le.transfer_id = $${paramIndex}`);
      params.push(transferId);
      paramIndex++;
    }

    if (startDate) {
      conditions.push(`le.created_at >= $${paramIndex}::timestamptz`);
      params.push(startDate);
      paramIndex++;
    }

    if (endDate) {
      conditions.push(`le.created_at <= ($${paramIndex}::timestamptz + INTERVAL '1 day')`);
      params.push(endDate);
      paramIndex++;
    }

    if (isReversal !== undefined) {
      conditions.push(`le.is_reversal = $${paramIndex}`);
      params.push(isReversal === 'true');
      paramIndex++;
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countResult = await pool.query(
      `SELECT COUNT(*) FROM ledger_entries le ${whereClause}`,
      params
    );
    const total = parseInt(countResult.rows[0].count, 10);

    const entriesResult = await pool.query(
      `SELECT le.id, le.transaction_id, le.account_id, le.transfer_id,
              le.entry_type, le.amount_paise, le.balance_after_paise,
              le.is_reversal, le.reverses_entry_id, le.created_at,
              a.account_number, a.type AS account_type,
              t.mode, t.status AS transfer_status, t.bank_reference
         FROM ledger_entries le
         JOIN accounts a ON a.id = le.account_id
         LEFT JOIN transfers t ON t.id = le.transfer_id
        ${whereClause}
        ORDER BY le.created_at DESC, le.id DESC
        LIMIT $${paramIndex} OFFSET $${paramIndex + 1}`,
      [...params, l, offset]
    );

    res.json({
      data: {
        entries: entriesResult.rows,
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

// ── GET /integrity-check — Run ledger integrity check ────────────────────────
ledgerRouter.get(
  '/integrity-check',
  authorize('TELLER', 'ADMIN', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await runIntegrityCheck();
    res.json({ data: result });
  })
);
