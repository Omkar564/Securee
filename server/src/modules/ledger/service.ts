import { PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import { pool } from '../../db/pool';

// ── Types ────────────────────────────────────────────────────────────────────

export interface LedgerEntry {
  id: string;
  transaction_id: string;
  account_id: string;
  transfer_id: string;
  entry_type: 'DEBIT' | 'CREDIT';
  amount_paise: string;
  balance_after_paise: string;
  description: string | null;
  is_reversal: boolean;
  reverses_entry_id: string | null;
  created_at: string;
}

export interface AccountBalanceCheck {
  account_id: string;
  account_number: string;
  type: string;
  stored_balance_paise: string;
  opening_balance_paise: string;
  sum_credits_paise: string;
  sum_debits_paise: string;
  computed_balance_paise: string;
  discrepancy_paise: string;
  is_match: boolean;
}

export interface IntegrityResult {
  totalDebits: string;
  totalCredits: string;
  difference: string;
  isBalanced: boolean;
  accounts: AccountBalanceCheck[];
  violatingAccounts: Array<{
    account_id: string;
    account_number: string;
    stored_balance_paise: string;
    computed_balance_paise: string;
    discrepancy_paise: string;
  }>;
}

// ── Post Entries (DEBIT + CREDIT pair) ───────────────────────────────────────

/**
 * Creates a matching DEBIT and CREDIT ledger entry pair within an existing
 * transaction.  The caller MUST supply a pg Client that is already inside a
 * BEGIN/COMMIT block.
 *
 * Uses SELECT ... FOR UPDATE to lock both account rows before mutating
 * balance_paise, preventing concurrent races.
 */
export async function postEntries(
  client: PoolClient,
  transferId: string,
  debitAccountId: string,
  creditAccountId: string,
  amountPaise: bigint
): Promise<[LedgerEntry, LedgerEntry]> {
  if (amountPaise <= 0n) {
    throw new Error('Amount must be positive');
  }

  const transactionId = uuidv4();

  // Lock rows in a deterministic order (by id) to avoid deadlocks
  const [firstId, secondId] =
    debitAccountId < creditAccountId
      ? [debitAccountId, creditAccountId]
      : [creditAccountId, debitAccountId];

  const lockResult = await client.query(
    `SELECT id, balance_paise, status
       FROM accounts
      WHERE id IN ($1, $2)
      ORDER BY id
        FOR UPDATE`,
    [firstId, secondId]
  );

  if (lockResult.rows.length !== 2) {
    throw new Error('One or both accounts not found');
  }

  const accountMap = new Map(
    lockResult.rows.map((r: any) => [r.id, r])
  );

  const debitAccount = accountMap.get(debitAccountId);
  const creditAccount = accountMap.get(creditAccountId);

  if (!debitAccount || !creditAccount) {
    throw new Error('One or both accounts not found');
  }

  if (debitAccount.status !== 'ACTIVE') {
    throw new Error('Debit account is not active');
  }
  if (creditAccount.status !== 'ACTIVE') {
    throw new Error('Credit account is not active');
  }

  const debitBalance = BigInt(debitAccount.balance_paise);
  const creditBalance = BigInt(creditAccount.balance_paise);

  if (debitBalance < amountPaise) {
    throw new Error('Insufficient balance');
  }

  const newDebitBalance = debitBalance - amountPaise;
  const newCreditBalance = creditBalance + amountPaise;

  // Update debit account balance
  await client.query(
    `UPDATE accounts
        SET balance_paise = $1,
            updated_at = NOW()
      WHERE id = $2`,
    [newDebitBalance.toString(), debitAccountId]
  );

  // Update credit account balance
  await client.query(
    `UPDATE accounts
        SET balance_paise = $1,
            updated_at = NOW()
      WHERE id = $2`,
    [newCreditBalance.toString(), creditAccountId]
  );

  // Insert DEBIT entry
  const debitEntryId = uuidv4();
  const debitEntryResult = await client.query(
    `INSERT INTO ledger_entries
       (id, transaction_id, account_id, transfer_id, entry_type,
        amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'DEBIT', $5, $6, false, NULL, NOW())
     RETURNING *`,
    [
      debitEntryId,
      transactionId,
      debitAccountId,
      transferId,
      amountPaise.toString(),
      newDebitBalance.toString(),
    ]
  );

  // Insert CREDIT entry
  const creditEntryId = uuidv4();
  const creditEntryResult = await client.query(
    `INSERT INTO ledger_entries
       (id, transaction_id, account_id, transfer_id, entry_type,
        amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'CREDIT', $5, $6, false, NULL, NOW())
     RETURNING *`,
    [
      creditEntryId,
      transactionId,
      creditAccountId,
      transferId,
      amountPaise.toString(),
      newCreditBalance.toString(),
    ]
  );

  return [debitEntryResult.rows[0], creditEntryResult.rows[0]];
}

// ── Post Reversal Entries ────────────────────────────────────────────────────

/**
 * Creates reversal ledger entries.  The debit/credit sides are MIRRORED:
 *   - CREDIT back to the originally-debited account
 *   - DEBIT  from  the originally-credited account
 *
 * Requires an active pg Client inside a transaction.
 */
export async function postReversalEntries(
  client: PoolClient,
  transferId: string,
  originalDebitEntryId: string,
  originalCreditEntryId: string,
  debitAccountId: string,
  creditAccountId: string,
  amountPaise: bigint
): Promise<[LedgerEntry, LedgerEntry]> {
  if (amountPaise <= 0n) {
    throw new Error('Amount must be positive');
  }

  const transactionId = uuidv4();

  // Lock rows in deterministic order to avoid deadlocks
  const [firstId, secondId] =
    debitAccountId < creditAccountId
      ? [debitAccountId, creditAccountId]
      : [creditAccountId, debitAccountId];

  const lockResult = await client.query(
    `SELECT id, balance_paise, status
       FROM accounts
      WHERE id IN ($1, $2)
      ORDER BY id
        FOR UPDATE`,
    [firstId, secondId]
  );

  if (lockResult.rows.length !== 2) {
    throw new Error('One or both accounts not found');
  }

  const accountMap = new Map(
    lockResult.rows.map((r: any) => [r.id, r])
  );

  const debitAccount = accountMap.get(debitAccountId);
  const creditAccount = accountMap.get(creditAccountId);

  if (!debitAccount || !creditAccount) {
    throw new Error('One or both accounts not found');
  }

  // Reversal: credit back to the originally-debited account,
  //           debit from the originally-credited account.
  // So the "creditAccount" (originally credited) gets debited here.
  const creditAccountBalance = BigInt(creditAccount.balance_paise);
  const debitAccountBalance = BigInt(debitAccount.balance_paise);

  if (creditAccountBalance < amountPaise) {
    throw new Error('Insufficient balance for reversal');
  }

  // Originally-credited account loses money (debit)
  const newCreditAccountBalance = creditAccountBalance - amountPaise;
  // Originally-debited account gets money back (credit)
  const newDebitAccountBalance = debitAccountBalance + amountPaise;

  // Update originally-credited account (debit it)
  await client.query(
    `UPDATE accounts
        SET balance_paise = $1,
            updated_at = NOW()
      WHERE id = $2`,
    [newCreditAccountBalance.toString(), creditAccountId]
  );

  // Update originally-debited account (credit it back)
  await client.query(
    `UPDATE accounts
        SET balance_paise = $1,
            updated_at = NOW()
      WHERE id = $2`,
    [newDebitAccountBalance.toString(), debitAccountId]
  );

  // Insert DEBIT entry on the originally-credited account
  const reversalDebitEntryId = uuidv4();
  const reversalDebitResult = await client.query(
    `INSERT INTO ledger_entries
       (id, transaction_id, account_id, transfer_id, entry_type,
        amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'DEBIT', $5, $6, true, $7, NOW())
     RETURNING *`,
    [
      reversalDebitEntryId,
      transactionId,
      creditAccountId,
      transferId,
      amountPaise.toString(),
      newCreditAccountBalance.toString(),
      originalCreditEntryId,
    ]
  );

  // Insert CREDIT entry on the originally-debited account
  const reversalCreditEntryId = uuidv4();
  const reversalCreditResult = await client.query(
    `INSERT INTO ledger_entries
       (id, transaction_id, account_id, transfer_id, entry_type,
        amount_paise, balance_after_paise, is_reversal, reverses_entry_id, created_at)
     VALUES ($1, $2, $3, $4, 'CREDIT', $5, $6, true, $7, NOW())
     RETURNING *`,
    [
      reversalCreditEntryId,
      transactionId,
      debitAccountId,
      transferId,
      amountPaise.toString(),
      newDebitAccountBalance.toString(),
      originalDebitEntryId,
    ]
  );

  return [reversalDebitResult.rows[0], reversalCreditResult.rows[0]];
}

// ── Integrity Check ──────────────────────────────────────────────────────────

/**
 * Runs a full integrity check across the entire ledger:
 *  1. Total debits must equal total credits (zero-sum).
 *  2. Each account's stored balance_paise must equal
 *     opening_balance + SUM(credits) − SUM(debits).
 */
export async function runIntegrityCheck(): Promise<IntegrityResult> {
  // Global totals
  const totalsResult = await pool.query(`
    SELECT
      COALESCE(SUM(CASE WHEN entry_type = 'DEBIT'  THEN amount_paise ELSE 0 END), 0) AS total_debits,
      COALESCE(SUM(CASE WHEN entry_type = 'CREDIT' THEN amount_paise ELSE 0 END), 0) AS total_credits
    FROM ledger_entries
  `);

  const totalDebits = BigInt(totalsResult.rows[0].total_debits);
  const totalCredits = BigInt(totalsResult.rows[0].total_credits);
  const difference = totalDebits - totalCredits;

  // Per-account check across all accounts
  const perAccountResult = await pool.query(`
    SELECT
      a.id AS account_id,
      a.account_number,
      a.type,
      a.balance_paise AS stored_balance_paise,
      a.opening_balance_paise,
      COALESCE(credits.total, 0) AS sum_credits,
      COALESCE(debits.total, 0) AS sum_debits,
      (
        a.opening_balance_paise
        + COALESCE(credits.total, 0)
        - COALESCE(debits.total, 0)
      ) AS computed_balance_paise
    FROM accounts a
    LEFT JOIN (
      SELECT account_id, SUM(amount_paise) AS total
        FROM ledger_entries
       WHERE entry_type = 'CREDIT'
       GROUP BY account_id
    ) credits ON credits.account_id = a.id
    LEFT JOIN (
      SELECT account_id, SUM(amount_paise) AS total
        FROM ledger_entries
       WHERE entry_type = 'DEBIT'
       GROUP BY account_id
    ) debits ON debits.account_id = a.id
    ORDER BY a.type ASC, a.account_number ASC
  `);

  const accounts: AccountBalanceCheck[] = perAccountResult.rows.map((row: any) => {
    const stored = BigInt(row.stored_balance_paise);
    const computed = BigInt(row.computed_balance_paise);
    const discrepancy = stored - computed;
    return {
      account_id: row.account_id,
      account_number: row.account_number,
      type: row.type,
      stored_balance_paise: stored.toString(),
      opening_balance_paise: row.opening_balance_paise.toString(),
      sum_credits_paise: row.sum_credits.toString(),
      sum_debits_paise: row.sum_debits.toString(),
      computed_balance_paise: computed.toString(),
      discrepancy_paise: discrepancy.toString(),
      is_match: discrepancy === 0n,
    };
  });

  const violatingAccounts = accounts
    .filter((a) => !a.is_match)
    .map((a) => ({
      account_id: a.account_id,
      account_number: a.account_number,
      stored_balance_paise: a.stored_balance_paise,
      computed_balance_paise: a.computed_balance_paise,
      discrepancy_paise: a.discrepancy_paise,
    }));

  return {
    totalDebits: totalDebits.toString(),
    totalCredits: totalCredits.toString(),
    difference: difference.toString(),
    isBalanced: difference === 0n && violatingAccounts.length === 0,
    accounts,
    violatingAccounts,
  };
}
