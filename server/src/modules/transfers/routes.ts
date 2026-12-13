import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import { idempotency } from '../../middleware/idempotency';
import {
  executeInternalTransfer,
  executeExternalTransfer,
  getDailyUsage,
} from './engine';
import { createTransferSchema } from './schemas';
import { runNeftBatchNow } from '../../workers/neft-batch';

export const transfersRouter = Router();

transfersRouter.use(authenticate);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ── GET /limits — Public (authenticated) view of transfer limits & OTP threshold ──
transfersRouter.get(
  '/limits',
  asyncHandler(async (_req: Request, res: Response) => {
    const [limitsRes, settingsRes] = await Promise.all([
      pool.query('SELECT mode, per_txn_paise, daily_paise FROM limits_config ORDER BY mode ASC'),
      pool.query("SELECT key, value FROM app_settings WHERE key IN ('otp_threshold_paise', 'beneficiary_cooldown_seconds')"),
    ]);

    const settings: Record<string, string> = {};
    for (const s of settingsRes.rows) {
      settings[s.key] = s.value;
    }

    res.json({
      data: {
        limits: limitsRes.rows,
        otpThresholdPaise: settings.otp_threshold_paise || '5000000',
        beneficiaryCooldownSeconds: settings.beneficiary_cooldown_seconds || '60',
      },
    });
  })
);

// ── POST /neft-batch/run — Manual trigger for staff (Section 5.2) ────────────
transfersRouter.post(
  '/neft-batch/run',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await runNeftBatchNow();
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'NEFT_BATCH_MANUAL_RUN', 'transfers', NULL, $2, $3)`,
      [req.user!.id, req.ip, JSON.stringify(result)]
    );
    res.json({ data: result });
  })
);

// ── GET /daily-usage/:accountId ──────────────────────────────────────────────
transfersRouter.get(
  '/daily-usage/:accountId',
  asyncHandler(async (req: Request, res: Response) => {
    const accountId = Array.isArray(req.params.accountId) ? req.params.accountId[0] : req.params.accountId;
    const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);

    if (!isStaff) {
      const owner = await pool.query(
        'SELECT 1 FROM accounts WHERE id = $1 AND user_id = $2',
        [accountId, req.user!.id]
      );
      if (owner.rows.length === 0) {
        res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Access denied' } });
        return;
      }
    }

    const usage = await getDailyUsage(accountId);
    res.json({ data: { accountId, dailyUsagePaise: usage.toString() } });
  })
);

// ── POST / — Create a transfer ───────────────────────────────────────────────
transfersRouter.post(
  '/',
  idempotency,
  validate(createTransferSchema),
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const idempotencyKey = (req as any).idempotencyKey;
    const body = req.body;

    // Resolve destination account number (e.g. 12 digits) to account UUID if needed
    if (body.mode === 'INTERNAL' && body.destinationAccountId) {
      if (!body.destinationAccountId.includes('-')) {
        const found = await pool.query(
          'SELECT id FROM accounts WHERE account_number = $1',
          [body.destinationAccountId]
        );
        if (found.rows.length === 0) {
          res.status(404).json({
            error: { code: 'ACCOUNT_NOT_FOUND', message: `Destination account number ${body.destinationAccountId} not found` },
          });
          return;
        }
        body.destinationAccountId = found.rows[0].id;
      }
    }

    // Check account ownership (customers can only transfer from their own accounts)
    const isStaff = ['ADMIN', 'TELLER'].includes(req.user!.role);
    if (!isStaff) {
      const acc = await pool.query(
        'SELECT 1 FROM accounts WHERE id = $1 AND user_id = $2',
        [body.sourceAccountId, userId]
      );
      if (acc.rows.length === 0) {
        res.status(403).json({
          error: { code: 'FORBIDDEN', message: 'You can only transfer from your own accounts' },
        });
        return;
      }
    }

    const transferParams = {
      ...body,
      userId,
      idempotencyKey,
    };

    if (body.mode === 'INTERNAL') {
      const result = await executeInternalTransfer(transferParams);
      res.status(200).json({ data: result });
    } else {
      const result = await executeExternalTransfer(transferParams);
      res.status(202).json({ data: result });
    }
  })
);

// ── GET / — List transfers ───────────────────────────────────────────────────
transfersRouter.get(
  '/',
  asyncHandler(async (req: Request, res: Response) => {
    const userId = req.user!.id;
    const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);
    const { status, mode, startDate, endDate, accountId, page = '1', limit = '50' } =
      req.query as any;

    const p = Math.max(1, parseInt(page, 10) || 1);
    const l = Math.min(200, Math.max(1, parseInt(limit, 10) || 50));
    const offset = (p - 1) * l;

    const conditions: string[] = [];
    const params: any[] = [];
    let pIdx = 1;

    if (!isStaff) {
      conditions.push(`t.user_id = $${pIdx++}`);
      params.push(userId);
    }

    if (status) {
      conditions.push(`t.status = $${pIdx++}`);
      params.push(status);
    }

    if (mode) {
      conditions.push(`t.mode = $${pIdx++}`);
      params.push(mode);
    }

    if (accountId) {
      conditions.push(`(t.source_account_id = $${pIdx} OR t.destination_account_id = $${pIdx})`);
      params.push(accountId);
      pIdx++;
    }

    if (startDate) {
      conditions.push(`t.created_at >= $${pIdx++}::timestamptz`);
      params.push(startDate);
    }

    if (endDate) {
      conditions.push(`t.created_at <= ($${pIdx++}::timestamptz + INTERVAL '1 day')`);
      params.push(endDate);
    }

    const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';

    const countRes = await pool.query(
      `SELECT COUNT(*) FROM transfers t ${whereClause}`,
      params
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
        ${whereClause}
        ORDER BY t.created_at DESC
        LIMIT $${pIdx++} OFFSET $${pIdx++}`,
      [...params, l, offset]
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

// ── GET /:id — Transfer detail with timeline & ledger rows ──────────────────
transfersRouter.get(
  '/:id',
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);

    const transferRes = await pool.query(
      `SELECT t.*,
              sa.account_number AS source_account_number,
              da.account_number AS destination_account_number
         FROM transfers t
         JOIN accounts sa ON sa.id = t.source_account_id
         LEFT JOIN accounts da ON da.id = t.destination_account_id
        WHERE t.id = $1`,
      [id]
    );

    if (transferRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Transfer not found' } });
      return;
    }

    const transfer = transferRes.rows[0];

    // Ownership check
    if (!isStaff && transfer.user_id !== req.user!.id) {
      res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Access denied' } });
      return;
    }

    // Ledger entries
    const ledgerRes = await pool.query(
      `SELECT le.*, a.account_number
         FROM ledger_entries le
         JOIN accounts a ON a.id = le.account_id
        WHERE le.transfer_id = $1
        ORDER BY le.created_at ASC`,
      [id]
    );

    // Retries (children transfers where parent_transfer_id = id)
    const retriesRes = await pool.query(
      'SELECT id, status, retry_count, created_at FROM transfers WHERE parent_transfer_id = $1 ORDER BY created_at ASC',
      [id]
    );

    res.json({
      data: {
        transfer,
        ledgerEntries: ledgerRes.rows,
        retries: retriesRes.rows,
      },
    });
  })
);

// ── POST /:id/retry — Retry a FAILED transfer (Staff only, max 3 retries) ────
transfersRouter.post(
  '/:id/retry',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const originalRes = await pool.query('SELECT * FROM transfers WHERE id = $1', [id]);
    if (originalRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Transfer not found' } });
      return;
    }

    const orig = originalRes.rows[0];
    if (orig.status !== 'FAILED' && orig.status !== 'REVERSED') {
      res.status(400).json({
        error: { code: 'INVALID_STATUS', message: 'Only FAILED or REVERSED transfers can be retried' },
      });
      return;
    }

    const newRetryCount = orig.retry_count + 1;
    if (newRetryCount > 3) {
      res.status(400).json({
        error: { code: 'MAX_RETRIES_EXCEEDED', message: 'Maximum 3 retries exceeded for this transfer' },
      });
      return;
    }

    const newIdempotencyKey = uuidv4();
    let result: any;

    if (orig.mode === 'INTERNAL') {
      result = await executeInternalTransfer({
        userId: orig.user_id,
        idempotencyKey: newIdempotencyKey,
        sourceAccountId: orig.source_account_id,
        destinationAccountId: orig.destination_account_id,
        amountPaise: Number(orig.amount_paise),
        mode: 'INTERNAL',
        parentTransferId: orig.id,
        retryCount: newRetryCount,
      });
    } else {
      result = await executeExternalTransfer({
        userId: orig.user_id,
        idempotencyKey: newIdempotencyKey,
        sourceAccountId: orig.source_account_id,
        externalAccountNumber: orig.external_account_number || '998877665544',
        externalIfsc: orig.external_ifsc || 'HDFC0001234',
        amountPaise: Number(orig.amount_paise),
        mode: orig.mode,
        parentTransferId: orig.id,
        retryCount: newRetryCount,
      });
    }

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'TRANSFER_RETRY', 'transfers', $2, $3, $4)`,
      [
        req.user!.id,
        result.transferId,
        req.ip,
        JSON.stringify({ parentTransferId: id, retryCount: newRetryCount }),
      ]
    );

    res.status(201).json({ data: result });
  })
);
