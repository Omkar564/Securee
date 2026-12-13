import { pool } from './pool';
import { migrate } from './migrate';
import argon2 from 'argon2';
import { v4 as uuidv4 } from 'uuid';
import { authenticator } from 'otplib';
import crypto from 'crypto';

// Generate a unique 12-digit account number
function genAccountNumber(): string {
  return '4' + Math.floor(10000000000 + Math.random() * 89999999999).toString();
}

export async function seed(): Promise<void> {
  console.log(' Seeding demo data...');

  const passwordHash = await argon2.hash('Demo@12345');
  const totpSecret = authenticator.generateSecret();

  //  Users 
  const users: { id: string; name: string; email: string; phone: string; role: string; kyc: string }[] = [
    { id: uuidv4(), name: 'Admin One', email: 'admin1@bank.test', phone: '9876543210', role: 'ADMIN', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'Admin Two', email: 'admin2@bank.test', phone: '9876543211', role: 'ADMIN', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'Teller Singh', email: 'teller@bank.test', phone: '9876543212', role: 'TELLER', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'Auditor Sharma', email: 'auditor@bank.test', phone: '9876543213', role: 'AUDITOR', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'Rahul Verma', email: 'rahul@bank.test', phone: '9876543214', role: 'CUSTOMER', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'Priya Patel', email: 'priya@bank.test', phone: '9876543215', role: 'CUSTOMER', kyc: 'VERIFIED' },
    { id: uuidv4(), name: 'New User Gupta', email: 'newuser@bank.test', phone: '9876543216', role: 'CUSTOMER', kyc: 'PENDING' },
  ];

  for (const u of users) {
    const res = await pool.query(
      `INSERT INTO users (id, name, email, phone, password_hash, role, kyc_status, totp_secret)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (email) DO UPDATE SET password_hash = EXCLUDED.password_hash
       RETURNING id`,
      [u.id, u.name, u.email, u.phone, passwordHash, u.role, u.kyc, totpSecret]
    );
    u.id = res.rows[0].id;
  }

  const rahul = users[4];
  const priya = users[5];

  //  System accounts 
  const suspenseId = uuidv4();
  const settlementId = uuidv4();
  const nostroId = uuidv4();

  const systemAccounts = [
    { id: suspenseId, number: '400000000001', type: 'SUSPENSE', balance: 0 },
    { id: settlementId, number: '400000000002', type: 'SETTLEMENT', balance: 0 },
    { id: nostroId, number: '400000000003', type: 'BANK_NOSTRO', balance: 100000000000 }, // INR 1,00,00,000 (INR 1 crore)
  ];

  for (const a of systemAccounts) {
    await pool.query(
      `INSERT INTO accounts (id, user_id, account_number, type, status, balance_paise, opening_balance_paise)
       VALUES ($1, NULL, $2, $3, 'ACTIVE', $4, $5)
       ON CONFLICT (account_number) DO NOTHING`,
      [a.id, a.number, a.type, a.balance, a.balance]
    );
  }

  //  Customer accounts 
  const rahulAcc1Id = uuidv4();
  const rahulAcc1Num = '401234567890';
  const rahulAcc2Id = uuidv4();
  const rahulAcc2Num = '401234567891';
  const priyaAccId = uuidv4();
  const priyaAccNum = '402345678901';

  // Initial balances (before historical transfers)
  // We'll set final balances after creating historical transactions
  const rahulAcc1InitialPaise = 50000000; // INR 5,00,000
  const rahulAcc2InitialPaise = 5000000;  // INR 50,000
  const priyaAccInitialPaise = 20000000;  // INR 2,00,000

  const customerAccounts = [
    { id: rahulAcc1Id, userId: rahul.id, number: rahulAcc1Num, balance: rahulAcc1InitialPaise },
    { id: rahulAcc2Id, userId: rahul.id, number: rahulAcc2Num, balance: rahulAcc2InitialPaise },
    { id: priyaAccId, userId: priya.id, number: priyaAccNum, balance: priyaAccInitialPaise },
  ];

  for (const a of customerAccounts) {
    const res = await pool.query(
      `INSERT INTO accounts (id, user_id, account_number, type, status, balance_paise, opening_balance_paise)
       VALUES ($1, $2, $3, 'CUSTOMER', 'ACTIVE', $4, $5)
       ON CONFLICT (account_number) DO UPDATE SET user_id = EXCLUDED.user_id, balance_paise = EXCLUDED.balance_paise
       RETURNING id`,
      [a.id, a.userId, a.number, a.balance, a.balance]
    );
    a.id = res.rows[0].id;
  }

  //  Beneficiaries 
  const now = new Date();
  const oneHourAgo = new Date(now.getTime() - 3600000);
  const inFuture = new Date(now.getTime() + 45000); // 45 seconds from now

  await pool.query(
    `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_name, ifsc, active_from)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, account_number) DO NOTHING`,
    [uuidv4(), rahul.id, 'Priya Patel', priyaAccNum, 'SecureBank', 'SECB0000001', oneHourAgo]
  );

  await pool.query(
    `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_name, ifsc, active_from)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, account_number) DO NOTHING`,
    [uuidv4(), rahul.id, 'Ankit Sharma', '501234567890', 'HDFC Bank', 'HDFC0001234', inFuture]
  );

  await pool.query(
    `INSERT INTO beneficiaries (id, user_id, name, account_number, bank_name, ifsc, active_from)
     VALUES ($1, $2, $3, $4, $5, $6, $7)
     ON CONFLICT (user_id, account_number) DO NOTHING`,
    [uuidv4(), priya.id, 'Rahul Verma', rahulAcc1Num, 'SecureBank', 'SECB0000001', oneHourAgo]
  );

  //  Historical Transfers (last 14 days, ~40 transfers using real ledger logic) 
  // We create transfers through direct DB inserts to build a history, but we keep
  // the ledger consistent by also inserting ledger entries and adjusting balances.

  let rahulBal1 = rahulAcc1InitialPaise;
  let rahulBal2 = rahulAcc2InitialPaise;
  let priyaBal = priyaAccInitialPaise;

  const transferTemplates = [
    // Internal transfers between Rahul and Priya
    { from: rahulAcc1Id, fromBal: () => rahulBal1, to: priyaAccId, toBal: () => priyaBal, amount: 500000, mode: 'INTERNAL', user: rahul.id, updateFrom: (v: number) => { rahulBal1 = v; }, updateTo: (v: number) => { priyaBal = v; } },
    { from: priyaAccId, fromBal: () => priyaBal, to: rahulAcc1Id, toBal: () => rahulBal1, amount: 250000, mode: 'INTERNAL', user: priya.id, updateFrom: (v: number) => { priyaBal = v; }, updateTo: (v: number) => { rahulBal1 = v; } },
    { from: rahulAcc1Id, fromBal: () => rahulBal1, to: rahulAcc2Id, toBal: () => rahulBal2, amount: 100000, mode: 'INTERNAL', user: rahul.id, updateFrom: (v: number) => { rahulBal1 = v; }, updateTo: (v: number) => { rahulBal2 = v; } },
    { from: rahulAcc1Id, fromBal: () => rahulBal1, to: priyaAccId, toBal: () => priyaBal, amount: 1500000, mode: 'INTERNAL', user: rahul.id, updateFrom: (v: number) => { rahulBal1 = v; }, updateTo: (v: number) => { priyaBal = v; } },
    { from: priyaAccId, fromBal: () => priyaBal, to: rahulAcc2Id, toBal: () => rahulBal2, amount: 300000, mode: 'INTERNAL', user: priya.id, updateFrom: (v: number) => { priyaBal = v; }, updateTo: (v: number) => { rahulBal2 = v; } },
  ];

  let transferCount = 0;
  for (let day = 14; day >= 1; day--) {
    // 2-4 transfers per day
    const txnsPerDay = 2 + Math.floor(Math.random() * 3);
    for (let t = 0; t < txnsPerDay && transferCount < 40; t++) {
      const tmpl = transferTemplates[transferCount % transferTemplates.length];
      const amount = tmpl.amount + Math.floor(Math.random() * 100000);

      // Check sufficient balance
      if (tmpl.fromBal() < amount) continue;

      const transferId = uuidv4();
      const txnId = uuidv4();
      const createdAt = new Date(now.getTime() - day * 86400000 + t * 3600000);
      const idempotencyKey = uuidv4();

      const newFromBal = tmpl.fromBal() - amount;
      const newToBal = tmpl.toBal() + amount;

      // Insert transfer
      await pool.query(
        `INSERT INTO transfers (id, idempotency_key, user_id, source_account_id, destination_account_id, mode, amount_paise, status, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, $7, 'COMPLETED', $8, $8)`,
        [transferId, idempotencyKey, tmpl.user, tmpl.from, tmpl.to, tmpl.mode, amount, createdAt]
      );

      // Insert ledger entries (DEBIT + CREDIT pair)
      await pool.query(
        `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, created_at)
         VALUES ($1, $2, $3, $4, 'DEBIT', $5, $6, $7)`,
        [uuidv4(), txnId, transferId, tmpl.from, amount, newFromBal, createdAt]
      );

      await pool.query(
        `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, created_at)
         VALUES ($1, $2, $3, $4, 'CREDIT', $5, $6, $7)`,
        [uuidv4(), txnId, transferId, tmpl.to, amount, newToBal, createdAt]
      );

      // Insert outbox event (already published)
      await pool.query(
        `INSERT INTO outbox_events (topic, payload, created_at, published_at)
         VALUES ('transfer.completed', $1, $2, $2)`,
        [JSON.stringify({ transferId, amount, from: tmpl.from, to: tmpl.to }), createdAt]
      );

      // Insert idempotency key
      const hash = crypto.createHash('sha256').update(`${tmpl.from}|${tmpl.to}|${amount}`).digest('hex');
      await pool.query(
        `INSERT INTO idempotency_keys (key, user_id, request_hash, response_status, response_body, created_at)
         VALUES ($1, $2, $3, 200, $4, $5)
         ON CONFLICT DO NOTHING`,
        [idempotencyKey, tmpl.user, hash, JSON.stringify({ transferId, status: 'COMPLETED' }), createdAt]
      );

      tmpl.updateFrom(newFromBal);
      tmpl.updateTo(newToBal);
      transferCount++;
    }
  }

  // Update account balances to match ledger
  await pool.query('UPDATE accounts SET balance_paise = $1 WHERE id = $2', [rahulBal1, rahulAcc1Id]);
  await pool.query('UPDATE accounts SET balance_paise = $1 WHERE id = $2', [rahulBal2, rahulAcc2Id]);
  await pool.query('UPDATE accounts SET balance_paise = $1 WHERE id = $2', [priyaBal, priyaAccId]);

  //  Add some FAILED/REVERSED examples 
  const failedTransferId = uuidv4();
  const failedTxnId = uuidv4();
  const failedDate = new Date(now.getTime() - 2 * 86400000);
  const failedAmount = 7500000; // INR 75,000

  await pool.query(
    `INSERT INTO transfers (id, idempotency_key, user_id, source_account_id, destination_account_id, mode, amount_paise, status, reason_code, created_at, updated_at)
     VALUES ($1, $2, $3, $4, NULL, 'IMPS', $5, 'FAILED', 'BANK_REJECTED', $6, $6)`,
    [failedTransferId, uuidv4(), rahul.id, rahulAcc1Id, failedAmount, failedDate]
  );

  // For the failed external transfer, we create the debit+credit to suspense, then reversal entries
  const suspenseAfterDebit = failedAmount;
  rahulBal1 -= failedAmount;

  // Original debit
  await pool.query(
    `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, created_at)
     VALUES ($1, $2, $3, $4, 'DEBIT', $5, $6, $7)`,
    [uuidv4(), failedTxnId, failedTransferId, rahulAcc1Id, failedAmount, rahulBal1, failedDate]
  );
  await pool.query(
    `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, created_at)
     VALUES ($1, $2, $3, $4, 'CREDIT', $5, $6, $7)`,
    [uuidv4(), failedTxnId, failedTransferId, suspenseId, failedAmount, suspenseAfterDebit, failedDate]
  );

  // Reversal entries (L3, L4 pattern)
  const reversalTxnId = uuidv4();
  rahulBal1 += failedAmount;
  const origDebitEntry = (await pool.query('SELECT id FROM ledger_entries WHERE transaction_id = $1 AND entry_type = $2', [failedTxnId, 'DEBIT'])).rows[0];
  const origCreditEntry = (await pool.query('SELECT id FROM ledger_entries WHERE transaction_id = $1 AND entry_type = $2', [failedTxnId, 'CREDIT'])).rows[0];

  await pool.query(
    `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'CREDIT', $5, $6, true, $7, $8)`,
    [uuidv4(), reversalTxnId, failedTransferId, rahulAcc1Id, failedAmount, rahulBal1, origDebitEntry.id, failedDate]
  );
  await pool.query(
    `INSERT INTO ledger_entries (id, transaction_id, transfer_id, account_id, entry_type, amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'DEBIT', $5, $6, true, $7, $8)`,
    [uuidv4(), reversalTxnId, failedTransferId, suspenseId, failedAmount, 0, origCreditEntry.id, failedDate]
  );

  // Update status to REVERSED
  await pool.query(`UPDATE transfers SET status = 'REVERSED' WHERE id = $1`, [failedTransferId]);
  await pool.query('UPDATE accounts SET balance_paise = $1 WHERE id = $2', [rahulBal1, rahulAcc1Id]);
  await pool.query('UPDATE accounts SET balance_paise = 0 WHERE id = $1', [suspenseId]);

  //  Notifications 
  const notifTemplates = [
    { userId: rahul.id, subject: 'Transfer Completed', body: `INR 5,000.00 has been debited from account XXXX7890 and transferred to Priya Patel.` },
    { userId: priya.id, subject: 'Amount Credited', body: `INR 5,000.00 has been credited to your account XXXX8901 from Rahul Verma.` },
    { userId: rahul.id, subject: 'Transfer Failed', body: `Your IMPS transfer of INR 75,000.00 to external account has failed. Reason: Bank Rejected. Amount has been reversed.` },
    { userId: rahul.id, subject: 'KYC Verified', body: `Your KYC verification has been completed successfully. You can now use all banking services.` },
    { userId: rahul.id, subject: 'New Beneficiary Added', body: `Ankit Sharma has been added as a beneficiary. You can send money after the cooldown period.` },
  ];

  for (const n of notifTemplates) {
    await pool.query(
      `INSERT INTO notifications (id, user_id, channel, subject, body) VALUES ($1, $2, 'INAPP', $3, $4)`,
      [uuidv4(), n.userId, n.subject, n.body]
    );
  }

  //  Audit log entries 
  const auditEntries = [
    { actor: users[0].id, action: 'USER_LOGIN', entity: 'users', entityId: users[0].id, details: { ip: '192.168.1.1' } },
    { actor: users[2].id, action: 'KYC_VERIFIED', entity: 'users', entityId: rahul.id, details: { previousStatus: 'PENDING' } },
    { actor: users[2].id, action: 'KYC_VERIFIED', entity: 'users', entityId: priya.id, details: { previousStatus: 'PENDING' } },
    { actor: rahul.id, action: 'TRANSFER_INITIATED', entity: 'transfers', entityId: failedTransferId, details: { amount: failedAmount, mode: 'IMPS' } },
    { actor: users[0].id, action: 'LIMITS_UPDATED', entity: 'limits_config', entityId: null, details: { mode: 'INTERNAL', newLimit: 20000000 } },
  ];

  for (const a of auditEntries) {
    await pool.query(
      `INSERT INTO audit_log (actor_id, action, entity, entity_id, ip, details) VALUES ($1, $2, $3, $4, $5, $6)`,
      [a.actor, a.action, a.entity, a.entityId, '127.0.0.1', JSON.stringify(a.details)]
    );
  }

  console.log(` Seeded: ${users.length} users, ${customerAccounts.length + systemAccounts.length} accounts, ${transferCount} transfers, ${notifTemplates.length} notifications`);
}

// Run directly
if (require.main === module) {
  seed()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('Seed failed:', err);
      process.exit(1);
    });
}
