import request from 'supertest';
import http from 'http';
import { v4 as uuidv4 } from 'uuid';
import { app } from '../src/index';
import { pool } from '../src/db/pool';
import { config } from '../src/config';
import {
  executeExternalTransfer,
  completeExternalTransfer,
  failExternalTransfer,
} from '../src/modules/transfers/engine';

describe('Saga, Reversals & Recovery', () => {
  let rahulAccId: string;
  let rahulUserId: string;
  let priyaAccId: string;
  let priyaUserId: string;
  let testServer: http.Server;

  beforeAll(async () => {
    await new Promise<void>((resolve) => {
      testServer = app.listen(0, () => {
        const addr = testServer.address() as any;
        config.port = addr.port;
        resolve();
      });
    });

    const rahul = (await pool.query("SELECT id FROM users WHERE email = 'rahul@bank.test'")).rows[0];
    const priya = (await pool.query("SELECT id FROM users WHERE email = 'priya@bank.test'")).rows[0];
    const rAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '401234567891'")).rows[0];
    const pAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '402345678901'")).rows[0];

    rahulUserId = rahul.id;
    rahulAccId = rAcc.id;
    priyaUserId = priya.id;
    priyaAccId = pAcc.id;
  });

  afterAll(async () => {
    if (testServer) {
      await new Promise<void>((resolve) => testServer.close(() => resolve()));
    }
  });

  test('Bank TIMEOUT: transfer stays PENDING (never guessed)', async () => {
    await pool.query("UPDATE bank_sim_config SET mode = 'TIMEOUT' WHERE id = 1");

    const result = await executeExternalTransfer({
      userId: priyaUserId,
      idempotencyKey: uuidv4(),
      sourceAccountId: priyaAccId,
      externalAccountNumber: '987654321098',
      externalIfsc: 'HDFC0001234',
      amountPaise: 100000,
      mode: 'IMPS',
    });

    expect(result.status).toBe('PENDING');

    const transfer = (await pool.query('SELECT status FROM transfers WHERE id = $1', [result.transferId])).rows[0];
    expect(transfer.status).toBe('PENDING');

    await pool.query("UPDATE bank_sim_config SET mode = 'NORMAL' WHERE id = 1");
  });

  test('Bank REJECT: reversal rows posted, transfer marked REVERSED (Table II reproduction)', async () => {
    await pool.query("UPDATE bank_sim_config SET mode = 'ALWAYS_REJECT' WHERE id = 1");

    const beforeBal = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);

    const result = await executeExternalTransfer({
      userId: rahulUserId,
      idempotencyKey: uuidv4(),
      sourceAccountId: rahulAccId,
      externalAccountNumber: '987654321098',
      externalIfsc: 'HDFC0001234',
      amountPaise: 500000, // INR 5,000.00 (as in paper Table II)
      mode: 'IMPS',
    });

    // Wait for the background saga to process rejection and post reversal
    await new Promise((r) => setTimeout(r, 1200));

    await pool.query("UPDATE bank_sim_config SET mode = 'NORMAL' WHERE id = 1");

    const transfer = (await pool.query('SELECT status FROM transfers WHERE id = $1', [result.transferId])).rows[0];
    expect(transfer.status).toBe('REVERSED');

    // Balance is restored
    const afterBal = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);
    expect(afterBal).toBe(beforeBal);

    // Exactly 4 ledger rows (L1, L2 debit+credit to suspense, L3, L4 reversal)
    const ledgerRows = (await pool.query('SELECT * FROM ledger_entries WHERE transfer_id = $1 ORDER BY created_at ASC', [result.transferId])).rows;
    expect(ledgerRows).toHaveLength(4);

    const reversals = ledgerRows.filter((r) => r.is_reversal === true);
    expect(reversals).toHaveLength(2);
  });

  test('completeExternalTransfer moves suspense to settlement and sets COMPLETED', async () => {
    // Initiate an external transfer
    const res = await executeExternalTransfer({
      userId: rahulUserId,
      idempotencyKey: uuidv4(),
      sourceAccountId: rahulAccId,
      externalAccountNumber: '112233445566',
      externalIfsc: 'ICIC0001234',
      amountPaise: 200000,
      mode: 'NEFT',
    });

    const bankRef = 'BANK-CONFIRM-' + uuidv4().slice(0, 8);
    await completeExternalTransfer(res.transferId, bankRef);

    const updated = (await pool.query('SELECT status, bank_reference FROM transfers WHERE id = $1', [res.transferId])).rows[0];
    expect(updated.status).toBe('COMPLETED');
    expect(updated.bank_reference).toBe(bankRef);
  });

  test('External transfer throws when amount exceeds per-transaction limit', async () => {
    await expect(
      executeExternalTransfer({
        userId: rahulUserId,
        idempotencyKey: uuidv4(),
        sourceAccountId: rahulAccId,
        externalAccountNumber: '112233445566',
        externalIfsc: 'ICIC0001234',
        amountPaise: 999_999_999_00,
        mode: 'IMPS',
      })
    ).rejects.toMatchObject({
      code: 'PER_TXN_LIMIT_EXCEEDED',
    });
  });

  test('failExternalTransfer reverses suspense debit and marks REVERSED', async () => {
    const res = await executeExternalTransfer({
      userId: rahulUserId,
      idempotencyKey: uuidv4(),
      sourceAccountId: rahulAccId,
      externalAccountNumber: '112233445566',
      externalIfsc: 'ICIC0001234',
      amountPaise: 100000,
      mode: 'NEFT',
    });

    await failExternalTransfer(res.transferId, 'REASON_TEST_REVERSAL');
    const transfer = (await pool.query('SELECT status, reason_code FROM transfers WHERE id = $1', [res.transferId])).rows[0];
    expect(transfer.status).toBe('REVERSED');
    expect(transfer.reason_code).toBe('REASON_TEST_REVERSAL');
  });

  test('External transfer throws when source account is not active', async () => {
    // Temporarily freeze rahul account
    await pool.query("UPDATE accounts SET status = 'FROZEN' WHERE id = $1", [rahulAccId]);

    try {
      await expect(
        executeExternalTransfer({
          userId: rahulUserId,
          idempotencyKey: uuidv4(),
          sourceAccountId: rahulAccId,
          externalAccountNumber: '112233445566',
          externalIfsc: 'ICIC0001234',
          amountPaise: 50000,
          mode: 'IMPS',
        })
      ).rejects.toMatchObject({
        code: 'ACCOUNT_INACTIVE',
      });
    } finally {
      await pool.query("UPDATE accounts SET status = 'ACTIVE' WHERE id = $1", [rahulAccId]);
    }
  });

  test('Retry limit of 3 enforced on failed transfers (4th attempt rejected)', async () => {
    const adminLogin = await request(app)
      .post('/api/auth/login')
      .send({ email: 'admin1@bank.test', password: 'Demo@12345' });
    const adminToken = adminLogin.body.data.accessToken;

    // Seed a FAILED transfer row
    const origId = uuidv4();
    await pool.query(
      `INSERT INTO transfers (id, idempotency_key, user_id, source_account_id, external_account_number, external_ifsc, mode, amount_paise, status, reason_code, retry_count)
       VALUES ($1, $2, $3, $4, '776655443322', 'SBIN0001234', 'NEFT', 25000, 'FAILED', 'BANK_REJECTED', 0)`,
      [origId, uuidv4(), rahulUserId, rahulAccId]
    );

    let currentId = origId;
    for (let attempt = 1; attempt <= 3; attempt++) {
      const r = await request(app)
        .post(`/api/transfers/${currentId}/retry`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(r.status).toBe(201);
      currentId = r.body.data.transferId;
      // Mark this retry FAILED so the next retry in the chain can run
      await pool.query("UPDATE transfers SET status = 'FAILED' WHERE id = $1", [currentId]);
    }

    // 4th retry must be rejected
    const fourthRes = await request(app)
      .post(`/api/transfers/${currentId}/retry`)
      .set('Authorization', `Bearer ${adminToken}`);
    expect(fourthRes.status).toBe(400);
    expect(fourthRes.body.error.code).toBe('MAX_RETRIES_EXCEEDED');
  });
});
