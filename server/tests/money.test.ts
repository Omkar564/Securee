import { v4 as uuidv4 } from 'uuid';
import { pool } from '../src/db/pool';
import {
  executeInternalTransfer,
  completeExternalTransfer,
  failExternalTransfer,
} from '../src/modules/transfers/engine';
import { runIntegrityCheck } from '../src/modules/ledger/service';

jest.setTimeout(60000);

describe('Money Correctness & Table IV Scenarios', () => {
  let rahulAccId: string;
  let priyaAccId: string;
  let rahulUserId: string;

  beforeAll(async () => {
    const rahul = (await pool.query("SELECT id FROM users WHERE email = 'rahul@bank.test'")).rows[0];
    const rAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '401234567890'")).rows[0];
    const pAcc = (await pool.query("SELECT id FROM accounts WHERE account_number = '402345678901'")).rows[0];

    rahulUserId = rahul.id;
    rahulAccId = rAcc.id;
    priyaAccId = pAcc.id;
  });

  test('Normal transfer creates 2 ledger rows and updates both balances', async () => {
    const amountPaise = 500000; // INR 5,000.00
    const key = uuidv4();

    const beforeR = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);
    const beforeP = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [priyaAccId])).rows[0].balance_paise);

    const result = await executeInternalTransfer({
      userId: rahulUserId,
      idempotencyKey: key,
      sourceAccountId: rahulAccId,
      destinationAccountId: priyaAccId,
      amountPaise,
      mode: 'INTERNAL',
    });

    expect(result.status).toBe('COMPLETED');
    expect(result.transferId).toBeDefined();

    const afterR = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);
    const afterP = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [priyaAccId])).rows[0].balance_paise);

    expect(afterR).toBe(beforeR - BigInt(amountPaise));
    expect(afterP).toBe(beforeP + BigInt(amountPaise));

    // Verify exactly 2 ledger entries exist for this transfer
    const entries = (await pool.query('SELECT * FROM ledger_entries WHERE transfer_id = $1 ORDER BY entry_type ASC', [result.transferId])).rows;
    expect(entries).toHaveLength(2);

    const debit = entries.find((e) => e.entry_type === 'DEBIT');
    const credit = entries.find((e) => e.entry_type === 'CREDIT');

    expect(debit).toBeDefined();
    expect(credit).toBeDefined();
    expect(debit.account_id).toBe(rahulAccId);
    expect(credit.account_id).toBe(priyaAccId);
    expect(debit.amount_paise).toBe(amountPaise.toString());
    expect(credit.amount_paise).toBe(amountPaise.toString());
    expect(debit.transaction_id).toBe(credit.transaction_id);
  });

  test('Same Idempotency-Key twice produces only one debit and replays response', async () => {
    const key = uuidv4();
    const amountPaise = 250000;

    const beforeR = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);

    // Call 1
    const res1 = await executeInternalTransfer({
      userId: rahulUserId,
      idempotencyKey: key,
      sourceAccountId: rahulAccId,
      destinationAccountId: priyaAccId,
      amountPaise,
      mode: 'INTERNAL',
    });

    const midR = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);
    expect(midR).toBe(beforeR - BigInt(amountPaise));

    // Call 2 with identical key
    const res2 = await executeInternalTransfer({
      userId: rahulUserId,
      idempotencyKey: key,
      sourceAccountId: rahulAccId,
      destinationAccountId: priyaAccId,
      amountPaise,
      mode: 'INTERNAL',
    });

    const afterR = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);
    expect(afterR).toBe(midR); // Zero additional debit

    expect(res2.transferId).toBe(res1.transferId);
  });

  test('Same key + different payload throws HTTP 422', async () => {
    const key = uuidv4();

    // Call 1
    await executeInternalTransfer({
      userId: rahulUserId,
      idempotencyKey: key,
      sourceAccountId: rahulAccId,
      destinationAccountId: priyaAccId,
      amountPaise: 10000,
      mode: 'INTERNAL',
    });

    // Call 2 with different amount (99999)
    await expect(
      executeInternalTransfer({
        userId: rahulUserId,
        idempotencyKey: key,
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 99999,
        mode: 'INTERNAL',
      })
    ).rejects.toMatchObject({
      statusCode: 422,
    });
  });

  test('200 parallel transfers on one account -> 0 negative balances, 0 deadlocks', async () => {
    const count = 200;
    const amountPerTxn = 10000; // INR 100

    const startBalance = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);

    let succeeded = 0;
    let rejected = 0;
    let deadlocks = 0;

    const promises = Array.from({ length: count }, async () => {
      try {
        await executeInternalTransfer({
          userId: rahulUserId,
          idempotencyKey: uuidv4(),
          sourceAccountId: rahulAccId,
          destinationAccountId: priyaAccId,
          amountPaise: amountPerTxn,
          mode: 'INTERNAL',
        });
        succeeded++;
      } catch (err: any) {
        if (err.message?.includes('deadlock') || err.code === '40P01') {
          deadlocks++;
        } else {
          rejected++;
        }
      }
    });

    await Promise.all(promises);

    const endBalance = BigInt((await pool.query('SELECT balance_paise FROM accounts WHERE id = $1', [rahulAccId])).rows[0].balance_paise);

    expect(deadlocks).toBe(0);
    expect(endBalance >= 0n).toBe(true);
    expect(endBalance).toBe(startBalance - BigInt(succeeded * amountPerTxn));
  });

  test('Database triggers reject UPDATE and DELETE on ledger_entries and audit_log', async () => {
    const entryId = (await pool.query('SELECT id FROM ledger_entries LIMIT 1')).rows[0].id;

    await expect(
      pool.query('UPDATE ledger_entries SET amount_paise = 99999 WHERE id = $1', [entryId])
    ).rejects.toThrow(/append-only table: ledger_entries cannot be modified or deleted/);

    await expect(
      pool.query('DELETE FROM ledger_entries WHERE id = $1', [entryId])
    ).rejects.toThrow(/append-only table: ledger_entries cannot be modified or deleted/);

    const auditId = (await pool.query('SELECT id FROM audit_log LIMIT 1')).rows[0].id;
    await expect(
      pool.query('UPDATE audit_log SET action = $1 WHERE id = $2', ['HACKED', auditId])
    ).rejects.toThrow(/append-only table: audit_log cannot be modified or deleted/);

    await expect(
      pool.query('DELETE FROM audit_log WHERE id = $1', [auditId])
    ).rejects.toThrow(/append-only table: audit_log cannot be modified or deleted/);
  });

  test('Transfer fails when insufficient balance', async () => {
    await expect(
      executeInternalTransfer({
        userId: rahulUserId,
        idempotencyKey: uuidv4(),
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 999_999_999_00, // INR 99.9 Cr (more than balance)
        mode: 'INTERNAL',
      })
    ).rejects.toThrow();
  });

  test('Transfer fails when amount exceeds per-transaction limit', async () => {
    await expect(
      executeInternalTransfer({
        userId: rahulUserId,
        idempotencyKey: uuidv4(),
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 25_000_000, // Exceeds INTERNAL limit (20,000,000 paise = 2 Lakh)
        mode: 'INTERNAL',
      })
    ).rejects.toMatchObject({
      code: 'PER_TXN_LIMIT_EXCEEDED',
    });
  });

  test('Transfer above OTP threshold requires OTP code', async () => {
    await expect(
      executeInternalTransfer({
        userId: rahulUserId,
        idempotencyKey: uuidv4(),
        sourceAccountId: rahulAccId,
        destinationAccountId: priyaAccId,
        amountPaise: 6_000_000, // Exceeds OTP threshold (5,000,000 paise = 50k)
        mode: 'INTERNAL',
      })
    ).rejects.toMatchObject({
      code: 'OTP_REQUIRED',
    });
  });

  test('Internal transfer requires destinationAccountId', async () => {
    await expect(
      executeInternalTransfer({
        userId: rahulUserId,
        idempotencyKey: uuidv4(),
        sourceAccountId: rahulAccId,
        amountPaise: 1000,
        mode: 'INTERNAL',
      } as any)
    ).rejects.toMatchObject({
      code: 'MISSING_DESTINATION',
    });
  });

  test('completeExternalTransfer and failExternalTransfer throw if transfer not found', async () => {
    const fakeId = uuidv4();
    await expect(completeExternalTransfer(fakeId, 'REF')).rejects.toThrow();
    await expect(failExternalTransfer(fakeId, 'REASON')).rejects.toThrow();
  });

  test('completeExternalTransfer and failExternalTransfer are idempotent if already processed', async () => {
    // Find an already COMPLETED transfer
    const completedTransfer = (await pool.query("SELECT id FROM transfers WHERE status = 'COMPLETED' LIMIT 1")).rows[0];
    await expect(completeExternalTransfer(completedTransfer.id, 'REF')).resolves.toBeUndefined();
    await expect(failExternalTransfer(completedTransfer.id, 'REASON')).resolves.toBeUndefined();
  });

  test('Integrity check: ledger sums to zero, all accounts equal opening + credits - debits', async () => {
    const integrity = await runIntegrityCheck();
    expect(integrity.isBalanced).toBe(true);
    expect(integrity.difference).toBe('0');
    expect(integrity.violatingAccounts).toHaveLength(0);
  });
});
