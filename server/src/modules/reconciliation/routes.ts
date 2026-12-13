import { Router, Request, Response, NextFunction } from 'express';
import { v4 as uuidv4 } from 'uuid';
import PDFDocument from 'pdfkit';
import { parse } from 'csv-parse/sync';
import { pool } from '../../db/pool';
import { authenticate } from '../../middleware/auth';
import { authorize } from '../../middleware/rbac';
import { runReconciliationMatching, BankRow } from './engine';

export const reconciliationRouter = Router();

reconciliationRouter.use(authenticate);

function asyncHandler(
  fn: (req: Request, res: Response, next: NextFunction) => Promise<any>
) {
  return (req: Request, res: Response, next: NextFunction) => {
    fn(req, res, next).catch(next);
  };
}

// ── GET /api/reconciliation/runs ─────────────────────────────────────────────
reconciliationRouter.get(
  '/runs',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await pool.query(
      `SELECT r.*,
              (SELECT COUNT(*) FROM reconciliation_items WHERE run_id = r.id AND resolution = 'EXCEPTION') AS exceptions_count
         FROM reconciliation_runs r
        ORDER BY r.started_at DESC`
    );
    res.json({ data: result.rows });
  })
);

// ── GET /api/reconciliation/runs/:id ─────────────────────────────────────────
reconciliationRouter.get(
  '/runs/:id',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const runRes = await pool.query('SELECT * FROM reconciliation_runs WHERE id = $1', [id]);
    if (runRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reconciliation run not found' } });
      return;
    }

    const itemsRes = await pool.query(
      `SELECT ri.*, e.id AS exception_id, e.status AS exception_status,
              e.proposed_by, e.proposed_action, e.approved_by,
              pu.name AS proposed_by_name, au.name AS approved_by_name
         FROM reconciliation_items ri
         LEFT JOIN exceptions e ON e.item_id = ri.id
         LEFT JOIN users pu ON pu.id = e.proposed_by
         LEFT JOIN users au ON au.id = e.approved_by
        WHERE ri.run_id = $1
        ORDER BY ri.class ASC, ri.reference ASC`,
      [id]
    );

    // Compute class summary
    const summary: Record<string, number> = {
      MATCHED: 0,
      AMOUNT_MISMATCH: 0,
      STATUS_MISMATCH: 0,
      DUPLICATE: 0,
      MISSING_IN_LEDGER: 0,
      MISSING_IN_BANK: 0,
    };

    for (const item of itemsRes.rows) {
      if (summary[item.class] !== undefined) {
        summary[item.class]++;
      }
    }

    res.json({
      data: {
        run: runRes.rows[0],
        summary,
        items: itemsRes.rows,
      },
    });
  })
);

// ── POST /api/reconciliation/load-paper-sample ───────────────────────────────
/**
 * Loads the paper's exact dataset from Fig. 6:
 * - 10 ledger records (in DB transfers table with bank_reference)
 * - 11 bank rows
 * Output:
 * - 6 MATCHED
 * - 1 AMOUNT_MISMATCH
 * - 2 STATUS_MISMATCH (1 ledger PENDING / bank SUCCESS, 1 ledger FAILED / bank SUCCESS)
 * - 1 DUPLICATE
 * - 1 MISSING_IN_LEDGER
 * - 1 MISSING_IN_BANK
 * Total bank rows = 11, total ledger = 10, match rate = 6/11 = 54.5%
 */
reconciliationRouter.post(
  '/load-paper-sample',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    // 1. Get a customer user and account for sample records
    const custRes = await pool.query("SELECT id, user_id FROM accounts WHERE type = 'CUSTOMER' LIMIT 1");
    const testAccId = custRes.rows[0].id;
    const testUserId = custRes.rows[0].user_id;

    // Clean up any previous PAPER-SAMPLE transfers to keep it pristine
    await pool.query("DELETE FROM transfers WHERE bank_reference LIKE 'PAPER-%'");

    // Create the 10 ledger transfers:
    // 6 Matched (L1 to L6)
    // 1 Amount Mismatch (L7)
    // 2 Status Mismatches (L8: PENDING, L9: FAILED)
    // 1 Missing in Bank (L10: in ledger, never in bank file)
    const ledgerTransfers = [
      { ref: 'PAPER-REF-001', amt: 100000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-002', amt: 250000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-003', amt: 500000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-004', amt: 750000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-005', amt: 120000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-006', amt: 300000n, status: 'COMPLETED' },
      { ref: 'PAPER-REF-007', amt: 400000n, status: 'COMPLETED' }, // will have amount mismatch (bank says 450000)
      { ref: 'PAPER-REF-008', amt: 150000n, status: 'PENDING' },   // status mismatch (bank says COMPLETED, auto-resolvable)
      { ref: 'PAPER-REF-009', amt: 200000n, status: 'FAILED' },    // status mismatch (bank says COMPLETED, exception)
      { ref: 'PAPER-REF-010', amt: 600000n, status: 'COMPLETED' }, // missing in bank! (bank file won't have this)
    ];

    for (const lt of ledgerTransfers) {
      await pool.query(
        `INSERT INTO transfers
           (id, idempotency_key, user_id, source_account_id, mode, amount_paise, status, bank_reference)
         VALUES ($1, $2, $3, $4, 'IMPS', $5, $6, $7)`,
        [uuidv4(), uuidv4(), testUserId, testAccId, lt.amt.toString(), lt.status, lt.ref]
      );
    }

    // Now construct the 11 bank rows:
    // 6 Matched
    // 1 Amount mismatch (bank has 450000 for PAPER-REF-007)
    // 2 Status mismatch (bank has COMPLETED for PAPER-REF-008 and PAPER-REF-009)
    // 1 Duplicate (PAPER-REF-001 repeated)
    // 1 Missing in ledger (PAPER-REF-099 only in bank)
    const bankRows: BankRow[] = [
      { reference: 'PAPER-REF-001', amountPaise: 100000n, status: 'COMPLETED', rowNumber: 1 },
      { reference: 'PAPER-REF-002', amountPaise: 250000n, status: 'COMPLETED', rowNumber: 2 },
      { reference: 'PAPER-REF-003', amountPaise: 500000n, status: 'COMPLETED', rowNumber: 3 },
      { reference: 'PAPER-REF-004', amountPaise: 750000n, status: 'COMPLETED', rowNumber: 4 },
      { reference: 'PAPER-REF-005', amountPaise: 120000n, status: 'COMPLETED', rowNumber: 5 },
      { reference: 'PAPER-REF-006', amountPaise: 300000n, status: 'COMPLETED', rowNumber: 6 },
      { reference: 'PAPER-REF-007', amountPaise: 450000n, status: 'COMPLETED', rowNumber: 7 }, // Amount mismatch!
      { reference: 'PAPER-REF-008', amountPaise: 150000n, status: 'COMPLETED', rowNumber: 8 }, // Status mismatch (auto-resolvable)
      { reference: 'PAPER-REF-009', amountPaise: 200000n, status: 'COMPLETED', rowNumber: 9 }, // Status mismatch (exception)
      { reference: 'PAPER-REF-001', amountPaise: 100000n, status: 'COMPLETED', rowNumber: 10 }, // Duplicate!
      { reference: 'PAPER-REF-099', amountPaise: 800000n, status: 'COMPLETED', rowNumber: 11 }, // Missing in ledger!
    ];

    // Run reconciliation matching
    const report = await runReconciliationMatching(bankRows, 'MANUAL');

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'PAPER_RECON_SAMPLE_RUN', 'reconciliation_runs', $2, $3, $4)`,
      [req.user!.id, report.runId, req.ip, JSON.stringify(report.counts)]
    );

    res.json({ data: report });
  })
);

// ── POST /api/reconciliation/run-now ─────────────────────────────────────────
reconciliationRouter.post(
  '/run-now',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    // Support either pre-parsed bankRows or uploaded csvText (`reference,amount,status`)
    let bankRows: BankRow[] = req.body.bankRows;
    let fileId: string | undefined;

    if ((!bankRows || bankRows.length === 0) && typeof req.body.csvText === 'string' && req.body.csvText.trim()) {
      const records = parse(req.body.csvText.trim(), {
        columns: true,
        skip_empty_lines: true,
        trim: true,
      }) as Array<Record<string, string>>;

      const filename = req.body.filename || `uploaded-${Date.now()}.csv`;
      fileId = uuidv4();
      await pool.query(
        'INSERT INTO bank_settlement_files (id, filename, uploaded_by) VALUES ($1, $2, $3)',
        [fileId, filename, req.user!.id]
      );

      bankRows = records.map((r, idx) => {
        const rawAmt = r.amount_paise ?? r.amount ?? '0';
        // Support rupees with decimal point (e.g. "1000.00") or integer paise if column is amount_paise
        let amtPaise = 0n;
        if (r.amount_paise !== undefined) {
          amtPaise = BigInt(rawAmt);
        } else if (rawAmt.includes('.')) {
          const [whole, frac = ''] = rawAmt.split('.');
          amtPaise = BigInt(whole || '0') * 100n + BigInt(frac.slice(0, 2).padEnd(2, '0'));
        } else {
          amtPaise = BigInt(rawAmt);
        }

        return {
          reference: r.reference || r.ref || '',
          amountPaise: amtPaise,
          status: (r.status || 'COMPLETED').toUpperCase(),
          rowNumber: idx + 1,
        };
      });

      for (const b of bankRows) {
        await pool.query(
          `INSERT INTO bank_settlement_rows (id, file_id, reference, amount_paise, status, row_number)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [uuidv4(), fileId, b.reference, b.amountPaise.toString(), b.status, b.rowNumber]
        );
      }
    }

    if (!bankRows || bankRows.length === 0) {
      // Pull all transactions from bank simulator
      const bankTxns = await pool.query(
        'SELECT reference, amount_paise, status FROM bank_sim_transactions ORDER BY created_at ASC'
      );
      bankRows = bankTxns.rows.map((r: any, idx: number) => ({
        reference: r.reference,
        amountPaise: BigInt(r.amount_paise),
        status: r.status,
        rowNumber: idx + 1,
      }));
    }

    if (bankRows.length === 0) {
      res.status(400).json({
        error: { code: 'NO_BANK_DATA', message: 'No bank settlement rows to reconcile against. Upload a CSV or process an IMPS/NEFT transfer first.' },
      });
      return;
    }

    const report = await runReconciliationMatching(bankRows, 'MANUAL', fileId);
    res.json({ data: report });
  })
);

// ── GET /api/reconciliation/exceptions ───────────────────────────────────────
reconciliationRouter.get(
  '/exceptions',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (_req: Request, res: Response) => {
    const result = await pool.query(
      `SELECT e.*, ri.reference, ri.class, ri.ledger_amount, ri.bank_amount,
              ri.ledger_status, ri.bank_status,
              pu.name AS proposed_by_name,
              au.name AS approved_by_name
         FROM exceptions e
         JOIN reconciliation_items ri ON ri.id = e.item_id
         LEFT JOIN users pu ON pu.id = e.proposed_by
         LEFT JOIN users au ON au.id = e.approved_by
        ORDER BY e.status ASC, e.proposed_at DESC NULLS LAST`
    );

    res.json({ data: result.rows });
  })
);

// ── POST /api/reconciliation/exceptions/:id/propose ──────────────────────────
reconciliationRouter.post(
  '/exceptions/:id/propose',
  authorize('ADMIN', 'TELLER'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const proposedAction = req.body.proposedAction || req.body.action;
    const userId = req.user!.id;

    if (!proposedAction) {
      res.status(400).json({ error: { code: 'ACTION_REQUIRED', message: 'proposedAction is required' } });
      return;
    }

    const updateRes = await pool.query(
      `UPDATE exceptions
          SET status = 'PROPOSED',
              proposed_by = $1,
              proposed_action = $2,
              proposed_at = NOW()
        WHERE id = $3
        RETURNING *`,
      [userId, proposedAction, id]
    );

    if (updateRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Exception not found' } });
      return;
    }

    res.json({ data: updateRes.rows[0] });
  })
);

// ── POST /api/reconciliation/exceptions/:id/approve (Maker-Checker enforced) ──
reconciliationRouter.post(
  '/exceptions/:id/approve',
  authorize('ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const approverId = req.user!.id;

    // Fetch exception to check proposer
    const exRes = await pool.query('SELECT * FROM exceptions WHERE id = $1', [id]);
    if (exRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Exception not found' } });
      return;
    }

    const exception = exRes.rows[0];

    // MAKER-CHECKER ENFORCEMENT AT API LEVEL:
    if (exception.proposed_by === approverId) {
      res.status(403).json({
        error: {
          code: 'MAKER_CHECKER_VIOLATION',
          message: 'Maker-Checker policy: You cannot approve an exception that you proposed.',
        },
      });
      return;
    }

    if (exception.status !== 'PROPOSED') {
      res.status(400).json({
        error: { code: 'INVALID_STATUS', message: 'Only PROPOSED exceptions can be approved' },
      });
      return;
    }

    // Database update will also enforce CHECK (approved_by <> proposed_by)
    const updateRes = await pool.query(
      `UPDATE exceptions
          SET status = 'APPROVED',
              approved_by = $1,
              approved_at = NOW()
        WHERE id = $2
        RETURNING *`,
      [approverId, id]
    );

    // Audit log
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details)
       VALUES ($1, 'EXCEPTION_APPROVED', 'exceptions', $2, $3, $4)`,
      [approverId, id, req.ip, JSON.stringify({ proposedBy: exception.proposed_by })]
    );

    res.json({ data: updateRes.rows[0] });
  })
);

// ── POST /api/reconciliation/exceptions/:id/reject ───────────────────────────
reconciliationRouter.post(
  '/exceptions/:id/reject',
  authorize('ADMIN'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;
    const rejecterId = req.user!.id;

    const updateRes = await pool.query(
      `UPDATE exceptions
          SET status = 'REJECTED',
              approved_by = $1,
              approved_at = NOW()
        WHERE id = $2
        RETURNING *`,
      [rejecterId, id]
    );

    if (updateRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Exception not found' } });
      return;
    }

    res.json({ data: updateRes.rows[0] });
  })
);

// ── GET /api/reconciliation/runs/:id/export-csv ──────────────────────────────
reconciliationRouter.get(
  '/runs/:id/export-csv',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const itemsRes = await pool.query(
      'SELECT * FROM reconciliation_items WHERE run_id = $1 ORDER BY class, reference',
      [id]
    );

    const header = 'Reference,Class,Ledger Amount (INR),Bank Amount (INR),Ledger Status,Bank Status,Resolution\n';
    const rows = itemsRes.rows.map((r: any) => {
      const lAmt = r.ledger_amount ? (Number(r.ledger_amount) / 100).toFixed(2) : '';
      const bAmt = r.bank_amount ? (Number(r.bank_amount) / 100).toFixed(2) : '';
      return `"${r.reference || ''}","${r.class}","${lAmt}","${bAmt}","${r.ledger_status || ''}","${r.bank_status || ''}","${r.resolution}"`;
    });

    res.setHeader('Content-Type', 'text/csv');
    res.setHeader('Content-Disposition', `attachment; filename="reconciliation-run-${id.slice(0, 8)}.csv"`);
    res.send(header + rows.join('\n'));
  })
);

// ── GET /api/reconciliation/runs/:id/export-pdf ──────────────────────────────
reconciliationRouter.get(
  '/runs/:id/export-pdf',
  authorize('ADMIN', 'TELLER', 'AUDITOR'),
  asyncHandler(async (req: Request, res: Response) => {
    const { id } = req.params;

    const runRes = await pool.query('SELECT * FROM reconciliation_runs WHERE id = $1', [id]);
    if (runRes.rows.length === 0) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Reconciliation run not found' } });
      return;
    }
    const run = runRes.rows[0];

    const itemsRes = await pool.query(
      'SELECT * FROM reconciliation_items WHERE run_id = $1 ORDER BY class, reference',
      [id]
    );

    const doc = new PDFDocument({ margin: 40 });
    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `attachment; filename="reconciliation-report-${id.slice(0, 8)}.pdf"`);
    doc.pipe(res);

    // Title & Header
    doc.fontSize(20).text('Secure Banking Reconciliation Report', { align: 'center' });
    doc.moveDown(0.5);
    doc.fontSize(10).fillColor('#666666').text(`Run ID: ${run.id}`, { align: 'center' });
    doc.text(`Triggered: ${run.triggered_by} | Started: ${new Date(run.started_at).toLocaleString()}`, { align: 'center' });
    doc.moveDown(1);

    // Summary Box
    doc.rect(40, doc.y, 520, 80).fillAndStroke('#f3f4f6', '#d1d5db');
    doc.fillColor('#111827').fontSize(12).text('Reconciliation Metrics', 50, doc.y - 70);
    doc.fontSize(10);
    doc.text(`Total Bank Records: ${run.total_bank}    |    Total Ledger Records: ${run.total_ledger}`);
    doc.text(`Matched Records: ${run.matched}          |    Match Rate: ${run.match_rate}%`);
    doc.moveDown(2);

    // Items table header
    doc.fillColor('#111827').fontSize(11).text('Classified Items & Exceptions:', 40, doc.y);
    doc.moveDown(0.5);

    doc.fontSize(9).fillColor('#374151');
    doc.text('Reference              Class                 Ledger (INR)     Bank (INR)       Resolution', 40, doc.y);
    doc.text('------------------------------------------------------------------------------------------', 40, doc.y + 10);
    doc.moveDown(1.5);

    for (const item of itemsRes.rows.slice(0, 30)) {
      const lAmt = item.ledger_amount ? (Number(item.ledger_amount) / 100).toFixed(2) : '-';
      const bAmt = item.bank_amount ? (Number(item.bank_amount) / 100).toFixed(2) : '-';
      const ref = (item.reference || '-').padEnd(20);
      const cls = (item.class || '-').padEnd(22);
      const la = lAmt.padEnd(16);
      const ba = bAmt.padEnd(16);
      const resText = item.resolution;

      doc.text(`${ref} ${cls} ${la} ${ba} ${resText}`, { width: 520 });
    }

    if (itemsRes.rows.length > 30) {
      doc.moveDown(0.5);
      doc.text(`... and ${itemsRes.rows.length - 30} more items. (See full CSV export for complete list)`);
    }

    doc.end();
  })
);
