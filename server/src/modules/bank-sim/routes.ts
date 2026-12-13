import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../../db/pool';

export const bankSimRouter = Router();

// ── GET /bank/config ─────────────────────────────────────────────────────────
bankSimRouter.get('/config', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query('SELECT * FROM bank_sim_config WHERE id = 1');
    res.json({ data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── PUT /bank/config ─────────────────────────────────────────────────────────
bankSimRouter.put('/config', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { mode, latency_ms, failure_percent } = req.body;
    const result = await pool.query(
      `UPDATE bank_sim_config
          SET mode = COALESCE($1, mode),
              latency_ms = COALESCE($2, latency_ms),
              failure_percent = COALESCE($3, failure_percent)
        WHERE id = 1
        RETURNING *`,
      [mode, latency_ms, failure_percent]
    );
    res.json({ data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── POST /bank/transfer ──────────────────────────────────────────────────────
bankSimRouter.post('/transfer', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const {
      reference,
      bankReference,
      amountPaise,
      sourceAccount,
      destinationAccount,
      accountNumber,
      destinationIfsc,
      ifsc,
    } = req.body;

    const configRes = await pool.query('SELECT * FROM bank_sim_config WHERE id = 1');
    const simConfig = configRes.rows[0] || { mode: 'NORMAL', latency_ms: 200, failure_percent: 0 };

    const ref = reference || bankReference || `BANK-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    const destAcc = destinationAccount || accountNumber || null;
    const destIfsc = destinationIfsc || ifsc || null;
    const amt = BigInt(amountPaise || 0);

    // Mode-specific behavior:
    if (simConfig.mode === 'TIMEOUT') {
      // Simulate timeout by not responding for 45 seconds (client timeout will trigger first)
      await new Promise((resolve) => setTimeout(resolve, 45000));
      res.status(504).json({ error: { code: 'GATEWAY_TIMEOUT', message: 'Bank did not respond' } });
      return;
    }

    if (simConfig.mode === 'ALWAYS_REJECT') {
      // Save rejected transaction in bank_sim_transactions
      await pool.query(
        `INSERT INTO bank_sim_transactions
           (reference, amount_paise, status, source_account, destination_account, destination_ifsc, completed_at)
         VALUES ($1, $2, 'FAILED', $3, $4, $5, NOW())
         ON CONFLICT (reference) DO UPDATE SET status = 'FAILED'`,
        [ref, amt.toString(), sourceAccount, destAcc, destIfsc]
      );
      res.status(400).json({ status: 'FAILED', reason: 'BANK_REJECTED', reference: ref });
      return;
    }

    if (simConfig.mode === 'FLAKY') {
      const rand = Math.random() * 100;
      if (rand < simConfig.failure_percent) {
        await pool.query(
          `INSERT INTO bank_sim_transactions
             (reference, amount_paise, status, source_account, destination_account, destination_ifsc, completed_at)
           VALUES ($1, $2, 'FAILED', $3, $4, $5, NOW())
           ON CONFLICT (reference) DO UPDATE SET status = 'FAILED'`,
          [ref, amt.toString(), sourceAccount, destAcc, destIfsc]
        );
        res.status(400).json({ status: 'FAILED', reason: 'FLAKY_NETWORK_FAILURE', reference: ref });
        return;
      }
    }

    // Normal / Slow: add latency
    const latency = simConfig.latency_ms || 200;
    if (latency > 0) {
      await new Promise((resolve) => setTimeout(resolve, latency));
    }

    // Record success
    await pool.query(
      `INSERT INTO bank_sim_transactions
         (reference, amount_paise, status, source_account, destination_account, destination_ifsc, completed_at)
       VALUES ($1, $2, 'COMPLETED', $3, $4, $5, NOW())
       ON CONFLICT (reference) DO UPDATE SET status = 'COMPLETED'`,
      [ref, amt.toString(), sourceAccount, destAcc, destIfsc]
    );

    res.json({
      status: 'COMPLETED',
      reference: ref,
      settlementTime: new Date().toISOString(),
    });
  } catch (err) {
    next(err);
  }
});

// ── GET /bank/status/:ref ────────────────────────────────────────────────────
bankSimRouter.get('/status/:ref', async (req: Request, res: Response, next: NextFunction) => {
  try {
    const { ref } = req.params;
    const result = await pool.query(
      'SELECT * FROM bank_sim_transactions WHERE reference = $1',
      [ref]
    );

    if (result.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Transaction reference unknown to bank' } });
      return;
    }

    res.json({ data: result.rows[0] });
  } catch (err) {
    next(err);
  }
});

// ── GET /bank/transactions ───────────────────────────────────────────────────
bankSimRouter.get('/transactions', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT * FROM bank_sim_transactions ORDER BY created_at DESC LIMIT 100'
    );
    res.json({ data: result.rows });
  } catch (err) {
    next(err);
  }
});

// ── GET /bank/settlement-file ────────────────────────────────────────────────
bankSimRouter.get('/settlement-file', async (_req: Request, res: Response, next: NextFunction) => {
  try {
    const result = await pool.query(
      'SELECT reference, amount_paise, status FROM bank_sim_transactions ORDER BY created_at ASC'
    );

    const header = 'reference,amount,status\n';
    const rows = result.rows.map((r: any) => `${r.reference},${r.amount_paise},${r.status}`);
    const csv = header + rows.join('\n');

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', 'attachment; filename="bank-settlement.csv"');
    res.send(csv);
  } catch (err) {
    next(err);
  }
});
