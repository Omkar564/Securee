import { v4 as uuidv4 } from 'uuid';
import { pool } from '../src/db/pool';
import { runReconciliationMatching, BankRow } from '../src/modules/reconciliation/engine';

describe('Reconciliation Engine (Algorithm 1 & Paper Sample Dataset)', () => {
  let testAccId: string;
  let testUserId: string;

  beforeAll(async () => {
    const custRes = await pool.query("SELECT id, user_id FROM accounts WHERE type = 'CUSTOMER' LIMIT 1");
    testAccId = custRes.rows[0].id;
    testUserId = custRes.rows[0].user_id;

    // Clean up test data
    await pool.query("DELETE FROM transfers WHERE bank_reference LIKE 'TEST-RECON-%'");

    // Seed 10 ledger transfers
    const ledgerTransfers = [
      { ref: 'TEST-RECON-001', amt: 100000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-002', amt: 250000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-003', amt: 500000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-004', amt: 750000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-005', amt: 120000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-006', amt: 300000n, status: 'COMPLETED' },
      { ref: 'TEST-RECON-007', amt: 400000n, status: 'COMPLETED' }, // amount mismatch
      { ref: 'TEST-RECON-008', amt: 150000n, status: 'PENDING' },   // status mismatch (auto-resolvable)
      { ref: 'TEST-RECON-009', amt: 200000n, status: 'FAILED' },    // status mismatch (exception)
      { ref: 'TEST-RECON-010', amt: 600000n, status: 'COMPLETED' }, // missing in bank
    ];

    for (const lt of ledgerTransfers) {
      await pool.query(
        `INSERT INTO transfers
           (id, idempotency_key, user_id, source_account_id, mode, amount_paise, status, bank_reference)
         VALUES ($1, $2, $3, $4, 'IMPS', $5, $6, $7)`,
        [uuidv4(), uuidv4(), testUserId, testAccId, lt.amt.toString(), lt.status, lt.ref]
      );
    }
  });

  afterAll(async () => {
    await pool.query("DELETE FROM transfers WHERE bank_reference LIKE 'TEST-RECON-%'");
  });

  test('Paper sample yields 6 matched, 1 amount, 2 status, 1 duplicate, 1 missing in ledger, 1 missing in bank; match rate ~54.5%', async () => {
    const bankRows: BankRow[] = [
      { reference: 'TEST-RECON-001', amountPaise: 100000n, status: 'COMPLETED', rowNumber: 1 },
      { reference: 'TEST-RECON-002', amountPaise: 250000n, status: 'COMPLETED', rowNumber: 2 },
      { reference: 'TEST-RECON-003', amountPaise: 500000n, status: 'COMPLETED', rowNumber: 3 },
      { reference: 'TEST-RECON-004', amountPaise: 750000n, status: 'COMPLETED', rowNumber: 4 },
      { reference: 'TEST-RECON-005', amountPaise: 120000n, status: 'COMPLETED', rowNumber: 5 },
      { reference: 'TEST-RECON-006', amountPaise: 300000n, status: 'COMPLETED', rowNumber: 6 },
      { reference: 'TEST-RECON-007', amountPaise: 450000n, status: 'COMPLETED', rowNumber: 7 }, // Amount mismatch (450000 vs 400000)
      { reference: 'TEST-RECON-008', amountPaise: 150000n, status: 'COMPLETED', rowNumber: 8 }, // Status mismatch (PENDING -> COMPLETED)
      { reference: 'TEST-RECON-009', amountPaise: 200000n, status: 'COMPLETED', rowNumber: 9 }, // Status mismatch (FAILED vs COMPLETED)
      { reference: 'TEST-RECON-001', amountPaise: 100000n, status: 'COMPLETED', rowNumber: 10 }, // Duplicate!
      { reference: 'TEST-RECON-099', amountPaise: 800000n, status: 'COMPLETED', rowNumber: 11 }, // Missing in ledger!
    ];

    const report = await runReconciliationMatching(bankRows, 'MANUAL', undefined, 'TEST-RECON-');

    expect(report.totalBank).toBe(11);
    expect(report.counts.matched).toBe(6);
    expect(report.counts.amountMismatch).toBe(1);
    expect(report.counts.statusMismatch).toBe(2);
    expect(report.counts.duplicate).toBe(1);
    expect(report.counts.missingInLedger).toBe(1);
    expect(report.counts.missingInBank).toBe(1);

    expect(report.matchRate).toBeCloseTo(54.5, 1);
  });

  test('Maker != Checker is enforced by Database CHECK constraint on exceptions', async () => {
    const admin1 = (await pool.query("SELECT id FROM users WHERE email = 'admin1@bank.test'")).rows[0].id;
    const item = (await pool.query('SELECT id FROM reconciliation_items LIMIT 1')).rows[0].id;

    // Database should reject INSERT with approved_by == proposed_by
    await expect(
      pool.query(
        `INSERT INTO exceptions (id, item_id, status, proposed_by, approved_by)
         VALUES ($1, $2, 'APPROVED', $3, $3)`,
        [uuidv4(), item, admin1]
      )
    ).rejects.toThrow(/chk_maker_checker/);
  });
});
