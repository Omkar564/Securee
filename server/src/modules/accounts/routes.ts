import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { validate } from '../../middleware/validate';
import {
  openAccountSchema,
  updateAccountStatusSchema,
  getAccountByIdSchema,
  statementQuerySchema,
  statementExportQuerySchema,
  addBeneficiarySchema,
  deleteBeneficiarySchema,
} from './schemas';

export const accountsRouter = Router();

accountsRouter.use(authenticate);

// ── GET /api/accounts/summary/spending-7d ────────────────────────────────────
accountsRouter.get('/summary/spending-7d', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const { rows } = await pool.query(
      `WITH days AS (
         SELECT generate_series(
           CURRENT_DATE - INTERVAL '6 days',
           CURRENT_DATE,
           INTERVAL '1 day'
         )::date AS day
       )
       SELECT
         TO_CHAR(d.day, 'DD Mon') AS label,
         d.day::text AS date,
         COALESCE(SUM(CASE WHEN le.entry_type = 'DEBIT' THEN le.amount_paise ELSE 0 END), 0)::text AS debit_paise,
         COALESCE(SUM(CASE WHEN le.entry_type = 'CREDIT' THEN le.amount_paise ELSE 0 END), 0)::text AS credit_paise
       FROM days d
       LEFT JOIN ledger_entries le
         ON DATE(le.created_at) = d.day
        AND le.account_id IN (SELECT id FROM accounts WHERE user_id = $1)
       GROUP BY d.day
       ORDER BY d.day ASC`,
      [userId]
    );

    res.json({
      data: rows.map((r: any) => ({
        label: r.label,
        date: r.date,
        debitPaise: r.debit_paise,
        creditPaise: r.credit_paise,
        debitInr: Number(r.debit_paise) / 100,
        creditInr: Number(r.credit_paise) / 100,
      })),
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /api/accounts/beneficiaries ──────────────────────────────────────────
accountsRouter.get('/beneficiaries', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const userId = req.user!.id;
    const result = await pool.query(
      `SELECT id, user_id, name, account_number, bank_name, ifsc, created_at, active_from
         FROM beneficiaries
        WHERE user_id = $1
        ORDER BY created_at DESC`,
      [userId]
    );

    const now = new Date();
    const beneficiaries = result.rows.map((b: any) => {
      const activeFrom = new Date(b.active_from);
      const remainingMs = Math.max(0, activeFrom.getTime() - now.getTime());
      const cooldownRemaining = Math.ceil(remainingMs / 1000);
      return {
        id: b.id,
        name: b.name,
        accountNumber: b.account_number,
        bankName: b.bank_name,
        ifsc: b.ifsc,
        createdAt: b.created_at,
        activeFrom: b.active_from,
        isActive: cooldownRemaining === 0,
        cooldownRemaining,
      };
    });

    res.json({ data: beneficiaries });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/accounts/beneficiaries ─────────────────────────────────────────
accountsRouter.post(
  '/beneficiaries',
  validate(addBeneficiarySchema.shape.body, 'body'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const { name, accountNumber, bankName, ifsc } = req.body;

      // Get cooldown duration from app_settings
      const settingRes = await pool.query(
        "SELECT value FROM app_settings WHERE key = 'beneficiary_cooldown_seconds'"
      );
      const cooldownSec = parseInt(settingRes.rows[0]?.value || '60', 10);

      const id = uuidv4();
      const activeFrom = new Date(Date.now() + cooldownSec * 1000);

      const result = await pool.query(
        `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_name, ifsc, active_from)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         RETURNING id, name, account_number, bank_name, ifsc, created_at, active_from`,
        [id, userId, name, accountNumber, bankName, ifsc, activeFrom]
      );

      // Audit log
      await pool.query(
        `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
         VALUES ($1, 'BENEFICIARY_ADDED', 'beneficiaries', $2, $3, $4)`,
        [userId, id, req.ip, JSON.stringify({ name, accountNumber, bankName, ifsc })]
      );

      res.status(201).json({
        data: {
          ...result.rows[0],
          isActive: false,
          cooldownRemaining: cooldownSec,
        },
      });
    } catch (err: any) {
      if (err.code === '23505') {
        res.status(409).json({
          error: { code: 'DUPLICATE_BENEFICIARY', message: 'Beneficiary already exists for this account' },
        });
        return;
      }
      next(err);
    }
  }
);

// ── DELETE /api/accounts/beneficiaries/:id ───────────────────────────────────
accountsRouter.delete(
  '/beneficiaries/:id',
  validate(deleteBeneficiarySchema.shape.params, 'params'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;
      const { id } = req.params;

      const result = await pool.query(
        'DELETE FROM beneficiaries WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, userId]
      );

      if (result.rowCount === 0) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Beneficiary not found' },
        });
        return;
      }

      res.json({ data: { message: 'Beneficiary removed' } });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/accounts ────────────────────────────────────────────────────────
accountsRouter.get('/', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);
    let query: string;
    let params: any[] = [];

    if (isStaff) {
      query = `
        SELECT a.id, a.user_id, a.account_number, a.type, a.status,
               a.balance_paise, a.daily_limit_paise, a.created_at,
               u.name AS user_name, u.email AS user_email
          FROM accounts a
          LEFT JOIN users u ON u.id = a.user_id
         ORDER BY a.created_at DESC
      `;
    } else {
      query = `
        SELECT a.id, a.user_id, a.account_number, a.type, a.status,
               a.balance_paise, a.daily_limit_paise, a.created_at
          FROM accounts a
         WHERE a.user_id = $1
         ORDER BY a.created_at ASC
      `;
      params = [req.user!.id];
    }

    const result = await pool.query(query, params);
    res.json({ data: result.rows });
  } catch (err) {
    next(err);
  }
});

// ── POST /api/accounts (Open new account) ────────────────────────────────────
accountsRouter.post(
  '/',
  validate(openAccountSchema.shape.body, 'body'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = req.user!.id;

      // Check KYC status
      const userRes = await pool.query('SELECT kyc_status FROM users WHERE id = $1', [userId]);
      if (userRes.rows[0]?.kyc_status !== 'VERIFIED') {
        res.status(403).json({
          error: {
            code: 'KYC_NOT_VERIFIED',
            message: 'Only KYC-verified customers can open an account',
          },
        });
        return;
      }

      // Generate unique 12-digit account number starting with 4
      let accountNumber = '';
      let exists = true;
      while (exists) {
        accountNumber = '4' + Math.floor(10000000000 + Math.random() * 89999999999).toString();
        const check = await pool.query('SELECT 1 FROM accounts WHERE account_number = $1', [accountNumber]);
        if (check.rows.length === 0) exists = false;
      }

      const id = uuidv4();
      const result = await pool.query(
        `INSERT INTO accounts (id, user_id, account_number, type, status, balance_paise, opening_balance_paise)
         VALUES ($1, $2, $3, 'CUSTOMER', 'PENDING', 0, 0)
         RETURNING *`,
        [id, userId, accountNumber]
      );

      // Audit log
      await pool.query(
        `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
         VALUES ($1, 'ACCOUNT_OPENED', 'accounts', $2, $3, $4)`,
        [userId, id, req.ip, JSON.stringify({ accountNumber })]
      );

      res.status(201).json({ data: result.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/accounts/:id ───────────────────────────────────────────────────
accountsRouter.get(
  '/:id',
  validate(getAccountByIdSchema.shape.params, 'params'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);
      const { id } = req.params;

      let query = 'SELECT * FROM accounts WHERE id = $1';
      const params: any[] = [id];

      if (!isStaff) {
        query += ' AND user_id = $2';
        params.push(req.user!.id);
      }

      const result = await pool.query(query, params);
      if (result.rows.length === 0) {
        res.status(404).json({
          error: { code: 'NOT_FOUND', message: 'Account not found or access denied' },
        });
        return;
      }

      res.json({ data: result.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// ── PATCH /api/accounts/:id/status (Staff only) ──────────────────────────────
accountsRouter.patch(
  '/:id/status',
  authorize('ADMIN', 'TELLER'),
  validate(updateAccountStatusSchema.shape.params, 'params'),
  validate(updateAccountStatusSchema.shape.body, 'body'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { id } = req.params;
      const { status } = req.body;

      const oldRes = await pool.query('SELECT status FROM accounts WHERE id = $1', [id]);
      if (oldRes.rows.length === 0) {
        res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Account not found' } });
        return;
      }

      const prevStatus = oldRes.rows[0].status;
      const result = await pool.query(
        'UPDATE accounts SET status = $1, updated_at = NOW() WHERE id = $2 RETURNING *',
        [status, id]
      );

      // Audit log
      await pool.query(
        `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
         VALUES ($1, 'ACCOUNT_STATUS_CHANGE', 'accounts', $2, $3, $4)`,
        [req.user!.id, id, req.ip, JSON.stringify({ previousStatus: prevStatus, newStatus: status })]
      );

      res.json({ data: result.rows[0] });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/accounts/:id/statement ──────────────────────────────────────────
accountsRouter.get(
  '/:id/statement',
  validate(statementQuerySchema.shape.params, 'params'),
  validate(statementQuerySchema.shape.query, 'query'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);
      const { id } = req.params;
      const { startDate, endDate, type, page, limit } = req.query as any;

      // Ownership check
      if (!isStaff) {
        const ownerCheck = await pool.query('SELECT 1 FROM accounts WHERE id = $1 AND user_id = $2', [
          id,
          req.user!.id,
        ]);
        if (ownerCheck.rows.length === 0) {
          res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Access denied' } });
          return;
        }
      }

      let whereClause = 'WHERE le.account_id = $1';
      const params: any[] = [id];
      let pIdx = 2;

      if (startDate) {
        whereClause += ` AND le.created_at >= $${pIdx}`;
        params.push(startDate);
        pIdx++;
      }
      if (endDate) {
        whereClause += ` AND le.created_at <= $${pIdx}`;
        params.push(endDate + ' 23:59:59.999');
        pIdx++;
      }
      if (type) {
        whereClause += ` AND le.entry_type = $${pIdx}`;
        params.push(type);
        pIdx++;
      }

      const countRes = await pool.query(
        `SELECT COUNT(*) FROM ledger_entries le ${whereClause}`,
        params
      );
      const total = parseInt(countRes.rows[0].count, 10);

      const offset = (page - 1) * limit;
      const entriesRes = await pool.query(
        `SELECT le.id, le.transaction_id, le.transfer_id, le.entry_type,
                le.amount_paise, le.balance_after_paise, le.is_reversal,
                le.reverses_entry_id, le.created_at,
                t.mode, t.status AS transfer_status, t.bank_reference
           FROM ledger_entries le
           LEFT JOIN transfers t ON t.id = le.transfer_id
          ${whereClause}
          ORDER BY le.created_at DESC
          LIMIT $${pIdx} OFFSET $${pIdx + 1}`,
        [...params, limit, offset]
      );

      res.json({
        data: {
          entries: entriesRes.rows,
          pagination: {
            page,
            limit,
            total,
            totalPages: Math.ceil(total / limit),
          },
        },
      });
    } catch (err) {
      next(err);
    }
  }
);

// ── GET /api/accounts/:id/statement/export (CSV) ─────────────────────────────
accountsRouter.get(
  '/:id/statement/export',
  validate(statementExportQuerySchema.shape.params, 'params'),
  validate(statementExportQuerySchema.shape.query, 'query'),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const isStaff = ['ADMIN', 'TELLER', 'AUDITOR'].includes(req.user!.role);
      const { id } = req.params;
      const { startDate, endDate, type } = req.query as any;

      if (!isStaff) {
        const ownerCheck = await pool.query('SELECT 1 FROM accounts WHERE id = $1 AND user_id = $2', [
          id,
          req.user!.id,
        ]);
        if (ownerCheck.rows.length === 0) {
          res.status(403).json({ error: { code: 'FORBIDDEN', message: 'Access denied' } });
          return;
        }
      }

      let whereClause = 'WHERE le.account_id = $1';
      const params: any[] = [id];
      let pIdx = 2;

      if (startDate) {
        whereClause += ` AND le.created_at >= $${pIdx}`;
        params.push(startDate);
        pIdx++;
      }
      if (endDate) {
        whereClause += ` AND le.created_at <= $${pIdx}`;
        params.push(endDate + ' 23:59:59.999');
        pIdx++;
      }
      if (type) {
        whereClause += ` AND le.entry_type = $${pIdx}`;
        params.push(type);
        pIdx++;
      }

      const entriesRes = await pool.query(
        `SELECT le.created_at, le.entry_type, le.amount_paise,
                le.balance_after_paise, le.transaction_id, le.is_reversal,
                t.mode, t.bank_reference
           FROM ledger_entries le
           LEFT JOIN transfers t ON t.id = le.transfer_id
          ${whereClause}
          ORDER BY le.created_at DESC`,
        params
      );

      const header = 'Date,Type,Amount (Paise),Amount (INR),Balance After (INR),Mode,Reference,Is Reversal,Transaction ID\n';
      const rows = entriesRes.rows.map((r: any) => {
        const amtInr = (Number(r.amount_paise) / 100).toFixed(2);
        const balInr = (Number(r.balance_after_paise) / 100).toFixed(2);
        return `"${new Date(r.created_at).toISOString()}","${r.entry_type}",${r.amount_paise},${amtInr},${balInr},"${r.mode || ''}","${r.bank_reference || ''}",${r.is_reversal},"${r.transaction_id}"`;
      });

      res.setHeader('Content-Type', 'text/csv');
      res.setHeader('Content-Disposition', `attachment; filename="statement-${id}.csv"`);
      res.send(header + rows.join('\n'));
    } catch (err) {
      next(err);
    }
  }
);
