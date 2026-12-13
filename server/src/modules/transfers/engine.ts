/**
 * Transfer Engine — core business logic for internal and external transfers.
 *
 * All money values are BIGINT (paise). Never floats.
 * Internal transfers run in a single Postgres transaction with row-level locks.
 * External transfers use a two-phase saga pattern.
 */

import crypto from 'crypto';
import { PoolClient } from 'pg';
import { v4 as uuidv4 } from 'uuid';
import { authenticator } from 'otplib';
import { pool } from '../../db/pool';
import { config } from '../../config';
import { postEntries, postReversalEntries } from '../ledger/service';
import { circuitBreaker } from './circuit-breaker';
import { CreateTransferInput } from './schemas';

// ── Types ───────────────────────────────────────────────────────────────────────

export interface TransferParams extends CreateTransferInput {
  userId: string;
  idempotencyKey: string;
  parentTransferId?: string;
  retryCount?: number;
}

export interface InternalTransferResult {
  transferId: string;
  status: 'COMPLETED';
  amountPaise: number;
  transactionId: string;
  createdAt: string;
}

export interface ExternalTransferResult {
  transferId: string;
  status: 'PENDING';
  amountPaise: number;
  createdAt: string;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────

function computeRequestHash(
  sourceAccountId: string,
  destinationIdentifier: string,
  amountPaise: number
): string {
  return crypto
    .createHash('sha256')
    .update(`${sourceAccountId}|${destinationIdentifier}|${amountPaise}`)
    .digest('hex');
}

/**
 * Get the daily completed transfer total for an account (today, UTC).
 * Uses the client if provided (for in-transaction reads).
 */
export async function getDailyUsage(
  accountId: string,
  clientOrPool: PoolClient | typeof pool = pool
): Promise<bigint> {
  const { rows } = await clientOrPool.query<{ total: string | null }>(
    `SELECT COALESCE(SUM(amount_paise), 0)::text AS total
     FROM transfers
     WHERE source_account_id = $1
       AND status = 'COMPLETED'
       AND created_at >= (CURRENT_DATE AT TIME ZONE 'UTC')`,
    [accountId]
  );
  return BigInt(rows[0].total ?? '0');
}

async function getPerTransactionLimit(client: PoolClient, mode: string = 'INTERNAL'): Promise<bigint> {
  const { rows } = await client.query<{ per_txn_paise: string }>(
    `SELECT per_txn_paise FROM limits_config WHERE mode = $1 LIMIT 1`,
    [mode]
  );
  return rows.length > 0 ? BigInt(rows[0].per_txn_paise) : 20_000_000n;
}

async function getDailyTransferLimit(client: PoolClient, mode: string = 'INTERNAL'): Promise<bigint> {
  const { rows } = await client.query<{ daily_paise: string }>(
    `SELECT daily_paise FROM limits_config WHERE mode = $1 LIMIT 1`,
    [mode]
  );
  return rows.length > 0 ? BigInt(rows[0].daily_paise) : 50_000_000n;
}

async function getOtpThreshold(client: PoolClient): Promise<bigint> {
  const { rows } = await client.query<{ value: string }>(
    `SELECT value FROM app_settings WHERE key = 'otp_threshold_paise' LIMIT 1`
  );
  return rows.length > 0 ? BigInt(rows[0].value) : 5_000_000n;
}

async function getSuspenseAccountId(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE type = 'SUSPENSE' AND status = 'ACTIVE' LIMIT 1`
  );
  if (rows.length === 0) {
    throw Object.assign(new Error('Suspense account not found'), {
      statusCode: 500,
      code: 'MISSING_SUSPENSE_ACCOUNT',
    });
  }
  return rows[0].id;
}

async function getSettlementAccountId(client: PoolClient): Promise<string> {
  const { rows } = await client.query<{ id: string }>(
    `SELECT id FROM accounts WHERE type = 'SETTLEMENT' AND status = 'ACTIVE' LIMIT 1`
  );
  if (rows.length === 0) {
    throw Object.assign(new Error('Settlement account not found'), {
      statusCode: 500,
      code: 'MISSING_SETTLEMENT_ACCOUNT',
    });
  }
  return rows[0].id;
}

async function validateTotpIfNeeded(
  client: PoolClient,
  userId: string,
  amountBig: bigint,
  otpThreshold: bigint,
  otp?: string
): Promise<void> {
  if (amountBig <= otpThreshold) return;

  if (!otp) {
    throw Object.assign(
      new Error('OTP is required for transfers above the threshold'),
      { statusCode: 403, code: 'OTP_REQUIRED' }
    );
  }

  const userRes = await client.query<{ totp_secret: string | null }>(
    'SELECT totp_secret FROM users WHERE id = $1',
    [userId]
  );
  const secret = userRes.rows[0]?.totp_secret;
  if (!secret || !authenticator.verify({ token: otp, secret })) {
    throw Object.assign(
      new Error('Invalid TOTP verification code'),
      { statusCode: 403, code: 'INVALID_TOTP' }
    );
  }
}

async function validateBeneficiaryCooldown(
  client: PoolClient,
  userId: string,
  destinationAccountId?: string,
  externalAccountNumber?: string
): Promise<void> {
  let destAccNumber = externalAccountNumber;

  if (destinationAccountId) {
    // Check if destination account belongs to user (self-transfer has no cooldown)
    const destAcc = await client.query(
      'SELECT user_id, account_number FROM accounts WHERE id = $1',
      [destinationAccountId]
    );
    if (destAcc.rows.length === 0 || destAcc.rows[0].user_id === userId) {
      return; // Self transfer
    }
    destAccNumber = destAcc.rows[0].account_number;
  }

  if (!destAccNumber) return;

  const { rows } = await client.query<{ active_from: Date }>(
    `SELECT active_from FROM beneficiaries
      WHERE user_id = $1 AND account_number = $2
      LIMIT 1`,
    [userId, destAccNumber]
  );

  if (rows.length > 0) {
    const activeFrom = new Date(rows[0].active_from).getTime();
    if (Date.now() < activeFrom) {
      const remainingSec = Math.ceil((activeFrom - Date.now()) / 1000);
      throw Object.assign(
        new Error(`Beneficiary is still in cooldown period (${remainingSec}s remaining)`),
        { statusCode: 400, code: 'BENEFICIARY_COOLDOWN' }
      );
    }
  }
}

// ── saveIdempotentResponse / checkIdempotency ───────────────────────────────────

async function insertIdempotencyKey(
  client: PoolClient,
  userId: string,
  key: string,
  requestHash: string,
  responseBody: object,
  statusCode: number
): Promise<void> {
  await client.query(
    `INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body, created_at)
     VALUES ($1, $2, $3, $4, $5, NOW())`,
    [userId, key, requestHash, statusCode, JSON.stringify(responseBody)]
  );
}

/**
 * Check for an existing idempotency key.
 * Returns null if no prior request, or { response, statusCode } if replayed.
 * Throws 422 if the key was reused with different parameters.
 *
 * NOTE: Due to the UNIQUE(user_id, key) index, a concurrent INSERT with the
 * same key will block until this transaction commits or rolls back, giving us
 * natural serialisation without advisory locks.
 */
async function checkIdempotency(
  client: PoolClient,
  userId: string,
  key: string,
  requestHash: string
): Promise<{ response: any; statusCode: number } | null> {
  const { rows } = await client.query<{
    request_hash: string;
    response_status: number;
    response_body: string;
  }>(
    `SELECT request_hash, response_status, response_body
     FROM idempotency_keys
     WHERE user_id = $1 AND key = $2
     FOR UPDATE`,
    [userId, key]
  );

  if (rows.length === 0) return null;

  const existing = rows[0];
  if (existing.request_hash !== requestHash) {
    throw Object.assign(
      new Error('Idempotency key reused with different request parameters'),
      { statusCode: 422, code: 'IDEMPOTENCY_MISMATCH' }
    );
  }

  return {
    response:
      typeof existing.response_body === 'string'
        ? JSON.parse(existing.response_body)
        : existing.response_body,
    statusCode: existing.response_status,
  };
}

// ── INTERNAL TRANSFER (single Postgres transaction) ─────────────────────────────

export async function executeInternalTransfer(
  clientOrParams: PoolClient | TransferParams,
  maybeParams?: TransferParams
): Promise<InternalTransferResult> {
  let client: PoolClient;
  let params: TransferParams;
  let shouldManageTransaction = false;

  if ('query' in clientOrParams) {
    client = clientOrParams as PoolClient;
    params = maybeParams!;
  } else {
    client = await pool.connect();
    params = clientOrParams as TransferParams;
    shouldManageTransaction = true;
    await client.query('BEGIN');
  }

  try {
    const {
      userId,
      idempotencyKey,
      sourceAccountId,
      destinationAccountId,
      amountPaise,
      otp,
    } = params;

    if (!destinationAccountId) {
      throw Object.assign(new Error('destinationAccountId is required for INTERNAL'), {
        statusCode: 400,
        code: 'MISSING_DESTINATION',
      });
    }

    const amountBig = BigInt(amountPaise);
    const requestHash = computeRequestHash(sourceAccountId, destinationAccountId, amountPaise);

    // ── Step 1: Idempotency check ─────────────────────────────────────────────
    const replay = await checkIdempotency(client, userId, idempotencyKey, requestHash);
    if (replay) {
      if (shouldManageTransaction) {
        await client.query('COMMIT');
      }
      // Caller will set the Idempotent-Replayed header.
      return { ...replay.response, _replayed: true } as any;
    }

    // ── Step 2: Limits & validation ───────────────────────────────────────────
    const [perTxnLimit, dailyLimit, otpThreshold] = await Promise.all([
      getPerTransactionLimit(client, 'INTERNAL'),
      getDailyTransferLimit(client, 'INTERNAL'),
      getOtpThreshold(client),
    ]);

    if (amountBig > perTxnLimit) {
      throw Object.assign(
        new Error(
          `Amount exceeds per-transaction limit of ${perTxnLimit.toString()} paise`
        ),
        { statusCode: 400, code: 'PER_TXN_LIMIT_EXCEEDED' }
      );
    }

    // OTP check for high-value transfers
    await validateTotpIfNeeded(client, userId, amountBig, otpThreshold, otp);

    // Daily limit
    const dailyUsed = await getDailyUsage(sourceAccountId, client);
    if (dailyUsed + amountBig > dailyLimit) {
      throw Object.assign(
        new Error(
          `Transfer would exceed daily limit. Used: ${dailyUsed.toString()}, Limit: ${dailyLimit.toString()}`
        ),
        { statusCode: 400, code: 'DAILY_LIMIT_EXCEEDED' }
      );
    }

    // Beneficiary cooldown (only for internal, where destination is another user's account)
    await validateBeneficiaryCooldown(client, userId, destinationAccountId);

    // ── Step 3: Lock both accounts ORDER BY id ASC (deadlock prevention) ──────
    const [firstId, secondId] =
      sourceAccountId < destinationAccountId
        ? [sourceAccountId, destinationAccountId]
        : [destinationAccountId, sourceAccountId];

    const { rows: lockedAccounts } = await client.query<{
      id: string;
      status: string;
      balance_paise: string;
    }>(
      `SELECT id, status, balance_paise::text
       FROM accounts
       WHERE id = ANY($1)
       ORDER BY id ASC
       FOR UPDATE`,
      [[firstId, secondId]]
    );

    if (lockedAccounts.length < 2) {
      throw Object.assign(new Error('One or both accounts not found'), {
        statusCode: 404,
        code: 'ACCOUNT_NOT_FOUND',
      });
    }

    const sourceAccount = lockedAccounts.find((a) => a.id === sourceAccountId)!;
    const destAccount = lockedAccounts.find((a) => a.id === destinationAccountId)!;

    if (sourceAccount.status !== 'ACTIVE') {
      throw Object.assign(new Error('Source account is not ACTIVE'), {
        statusCode: 400,
        code: 'ACCOUNT_INACTIVE',
      });
    }
    if (destAccount.status !== 'ACTIVE') {
      throw Object.assign(new Error('Destination account is not ACTIVE'), {
        statusCode: 400,
        code: 'ACCOUNT_INACTIVE',
      });
    }

    // ── Step 4: Balance check ─────────────────────────────────────────────────
    const srcBalance = BigInt(sourceAccount.balance_paise);
    if (srcBalance < amountBig) {
      throw Object.assign(new Error('Insufficient balance'), {
        statusCode: 400,
        code: 'INSUFFICIENT_BALANCE',
      });
    }

    // ── Step 5: Create transfer record ────────────────────────────────────────
    const transferId = uuidv4();
    await client.query(
      `INSERT INTO transfers (
         id, idempotency_key, user_id, source_account_id, destination_account_id,
         mode, amount_paise, status, parent_transfer_id, retry_count, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, 'INTERNAL', $6, 'COMPLETED', $7, $8, NOW(), NOW())`,
      [
        transferId,
        idempotencyKey,
        userId,
        sourceAccountId,
        destinationAccountId,
        amountPaise,
        params.parentTransferId || null,
        params.retryCount || 0,
      ]
    );

    // ── Step 6: Post ledger entries (updates balances + creates entries) ───────
    const ledgerResult = await postEntries(
      client,
      transferId,
      sourceAccountId,
      destinationAccountId,
      BigInt(amountPaise)
    );

    // ── Step 7: Outbox event ──────────────────────────────────────────────────
    await client.query(
      `INSERT INTO outbox_events (id, topic, payload, created_at)
       VALUES ($1, 'transfer.completed', $2, NOW())`,
      [
        uuidv4(),
        JSON.stringify({
          transferId,
          mode: 'INTERNAL',
          sourceAccountId,
          destinationAccountId,
          amountPaise,
          transactionId: (ledgerResult as any)[0]?.transaction_id || '',
        }),
      ]
    );

    // ── Step 8: Save idempotent response ──────────────────────────────────────
    const responseBody: InternalTransferResult = {
      transferId,
      status: 'COMPLETED',
      amountPaise,
      transactionId: (ledgerResult as any)[0]?.transaction_id || '',
      createdAt: new Date().toISOString(),
    };

    await insertIdempotencyKey(client, userId, idempotencyKey, requestHash, responseBody, 200);

    if (shouldManageTransaction) {
      await client.query('COMMIT');
    }

    return responseBody;
  } catch (err) {
    if (shouldManageTransaction) {
      await client.query('ROLLBACK').catch(() => {});
    }
    throw err;
  } finally {
    if (shouldManageTransaction) {
      client.release();
    }
  }
}

// ── EXTERNAL TRANSFER (saga: Transaction 1 — debit + PENDING) ───────────────

export async function executeExternalTransfer(
  params: TransferParams
): Promise<ExternalTransferResult> {
  const {
    userId,
    idempotencyKey,
    sourceAccountId,
    externalAccountNumber,
    externalIfsc,
    amountPaise,
    mode,
    otp,
  } = params;

  const amountBig = BigInt(amountPaise);
  const destinationIdentifier = `${externalAccountNumber}@${externalIfsc}`;
  const requestHash = computeRequestHash(sourceAccountId, destinationIdentifier, amountPaise);

  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // ── Idempotency ─────────────────────────────────────────────────────────
    const replay = await checkIdempotency(client, userId, idempotencyKey, requestHash);
    if (replay) {
      await client.query('COMMIT');
      return { ...replay.response, _replayed: true } as any;
    }

    // ── Limits ──────────────────────────────────────────────────────────────
    const [perTxnLimit, dailyLimit, otpThreshold] = await Promise.all([
      getPerTransactionLimit(client, mode),
      getDailyTransferLimit(client, mode),
      getOtpThreshold(client),
    ]);

    if (amountBig > perTxnLimit) {
      throw Object.assign(
        new Error(`Amount exceeds per-transaction limit of ${perTxnLimit.toString()} paise`),
        { statusCode: 400, code: 'PER_TXN_LIMIT_EXCEEDED' }
      );
    }

    await validateTotpIfNeeded(client, userId, amountBig, otpThreshold, otp);

    await validateBeneficiaryCooldown(client, userId, undefined, externalAccountNumber);

    const dailyUsed = await getDailyUsage(sourceAccountId, client);
    if (dailyUsed + amountBig > dailyLimit) {
      throw Object.assign(
        new Error(
          `Transfer would exceed daily limit. Used: ${dailyUsed.toString()}, Limit: ${dailyLimit.toString()}`
        ),
        { statusCode: 400, code: 'DAILY_LIMIT_EXCEEDED' }
      );
    }

    // ── Lock source account + suspense ──────────────────────────────────────
    const suspenseId = await getSuspenseAccountId(client);

    const [lockFirstId, lockSecondId] =
      sourceAccountId < suspenseId
        ? [sourceAccountId, suspenseId]
        : [suspenseId, sourceAccountId];

    const { rows: lockedAccounts } = await client.query<{
      id: string;
      status: string;
      balance_paise: string;
    }>(
      `SELECT id, status, balance_paise::text
       FROM accounts
       WHERE id = ANY($1)
       ORDER BY id ASC
       FOR UPDATE`,
      [[lockFirstId, lockSecondId]]
    );

    const sourceAccount = lockedAccounts.find((a) => a.id === sourceAccountId);
    if (!sourceAccount) {
      throw Object.assign(new Error('Source account not found'), {
        statusCode: 404,
        code: 'ACCOUNT_NOT_FOUND',
      });
    }
    if (sourceAccount.status !== 'ACTIVE') {
      throw Object.assign(new Error('Source account is not ACTIVE'), {
        statusCode: 400,
        code: 'ACCOUNT_INACTIVE',
      });
    }

    const srcBalance = BigInt(sourceAccount.balance_paise);
    if (srcBalance < amountBig) {
      throw Object.assign(new Error('Insufficient balance'), {
        statusCode: 400,
        code: 'INSUFFICIENT_BALANCE',
      });
    }

    // ── Create transfer (PENDING) ───────────────────────────────────────────
    const transferId = uuidv4();
    const bankReference = uuidv4();

    await client.query(
      `INSERT INTO transfers (
         id, idempotency_key, user_id, source_account_id, destination_account_id,
         external_account_number, external_ifsc,
         mode, amount_paise, status, parent_transfer_id, retry_count, bank_reference, created_at, updated_at
       ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'PENDING', $10, $11, $12, NOW(), NOW())`,
      [
        transferId,
        idempotencyKey,
        userId,
        sourceAccountId,
        suspenseId,
        externalAccountNumber,
        externalIfsc,
        mode,
        amountPaise,
        params.parentTransferId || null,
        params.retryCount || 0,
        bankReference,
      ]
    );

    // ── Debit customer → credit SUSPENSE ────────────────────────────────────
    await postEntries(client, transferId, sourceAccountId, suspenseId, BigInt(amountPaise));

    // ── Outbox event ────────────────────────────────────────────────────────
    await client.query(
      `INSERT INTO outbox_events (id, topic, payload, created_at)
       VALUES ($1, 'transfer.initiated', $2, NOW())`,
      [
        uuidv4(),
        JSON.stringify({
          transferId,
          mode,
          sourceAccountId,
          externalAccountNumber,
          externalIfsc,
          amountPaise,
          bankReference,
        }),
      ]
    );

    // ── Save idempotent response ────────────────────────────────────────────
    const responseBody: ExternalTransferResult = {
      transferId,
      status: 'PENDING',
      amountPaise,
      createdAt: new Date().toISOString(),
    };

    await insertIdempotencyKey(client, userId, idempotencyKey, requestHash, responseBody, 202);

    await client.query('COMMIT');

    // ── Fire-and-forget: process IMPS immediately ───────────────────────────
    if (mode === 'IMPS') {
      // Intentionally not awaited — runs in the background.
      processExternalWithBank(transferId, bankReference, 'IMPS').catch((err) => {
        console.error(`[TransferEngine] Background IMPS processing failed for ${transferId}:`, err);
      });
    }
    // NEFT transfers are left as PENDING for the batch worker.

    return responseBody;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ── Background processing: call simulated bank ─────────────────────────────────

const MAX_RETRIES = 3;
const BASE_DELAY_MS = 1_000;

/**
 * Calls the simulated bank endpoint with exponential back-off + circuit breaker.
 * On success → completeExternalTransfer()
 * On reject  → failExternalTransfer()
 * On timeout → leaves PENDING for recovery job.
 */
export async function processExternalWithBank(
  transferId: string,
  bankReference: string,
  mode: 'IMPS' | 'NEFT'
): Promise<void> {
  // Fetch the transfer to get details for the bank call.
  const { rows } = await pool.query<{
    external_account_number: string;
    external_ifsc: string;
    amount_paise: string;
  }>(
    `SELECT external_account_number, external_ifsc, amount_paise::text
     FROM transfers WHERE id = $1`,
    [transferId]
  );

  if (rows.length === 0) {
    console.error(`[TransferEngine] Transfer ${transferId} not found for bank processing`);
    return;
  }

  const transfer = rows[0];
  const bankUrl = `http://localhost:${config.port}/bank/transfer`;

  let lastError: Error | null = null;

  for (let attempt = 0; attempt < MAX_RETRIES; attempt++) {
    if (attempt > 0) {
      // Exponential back-off: 1s, 2s, 4s
      const delay = BASE_DELAY_MS * Math.pow(2, attempt - 1);
      await new Promise((resolve) => setTimeout(resolve, delay));
    }

    try {
      const result = await circuitBreaker.call(async () => {
        const controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10_000); // 10s timeout

        try {
          const resp = await fetch(bankUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              bankReference,
              mode,
              accountNumber: transfer.external_account_number,
              ifsc: transfer.external_ifsc,
              amountPaise: transfer.amount_paise,
            }),
            signal: controller.signal,
          });

          const body = await resp.json();
          return { status: resp.status, body };
        } finally {
          clearTimeout(timeout);
        }
      });

      // Evaluate bank response
      const body = result.body as any;
      if (result.status === 200 && (body?.status === 'SUCCESS' || body?.status === 'COMPLETED')) {
        await completeExternalTransfer(transferId, bankReference);
        return;
      }

      if (result.status >= 400 && result.status < 500) {
        // Definitive rejection — do not retry.
        const reasonCode = body?.reasonCode || body?.reason || 'BANK_REJECTED';
        await failExternalTransfer(transferId, reasonCode);
        return;
      }

      // 5xx — transient, retry.
      lastError = new Error(`Bank returned ${result.status}`);
    } catch (err: any) {
      if (err.code === 'CIRCUIT_OPEN') {
        console.warn(`[TransferEngine] Circuit open for transfer ${transferId}, attempt ${attempt + 1}`);
        lastError = err;
        // Still retry after back-off — circuit might transition to half-open.
        continue;
      }
      if (err.name === 'AbortError') {
        console.warn(`[TransferEngine] Bank call timed out for transfer ${transferId}, attempt ${attempt + 1}`);
        lastError = err;
        continue;
      }
      lastError = err;
    }
  }

  // All retries exhausted — leave PENDING for recovery job.
  console.error(
    `[TransferEngine] All ${MAX_RETRIES} retries exhausted for transfer ${transferId}. Last error:`,
    lastError?.message
  );

  // Record the retry exhaustion in the transfer timeline.
  await pool.query(
    `INSERT INTO outbox_events (id, topic, payload, created_at)
     VALUES ($1, 'bank.retries_exhausted', $2, NOW())`,
    [
      uuidv4(),
      JSON.stringify({ transferId, retries: MAX_RETRIES, lastError: lastError?.message }),
    ]
  );
}

// ── Transaction 2: complete external transfer ───────────────────────────────

export async function completeExternalTransfer(
  transferId: string,
  bankReference: string
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the transfer row
    const { rows } = await client.query<{
      status: string;
      source_account_id: string;
      destination_account_id: string;
      amount_paise: string;
    }>(
      `SELECT status, source_account_id, destination_account_id, amount_paise::text
       FROM transfers WHERE id = $1 FOR UPDATE`,
      [transferId]
    );

    if (rows.length === 0) {
      throw new Error(`Transfer ${transferId} not found`);
    }

    const transfer = rows[0];
    if (transfer.status !== 'PENDING') {
      // Already processed (idempotent).
      await client.query('COMMIT');
      return;
    }

    const suspenseId = transfer.destination_account_id; // Suspense was the "credit" side.

    // Get settlement account
    const { rows: settlementRows } = await client.query<{ id: string }>(
      `SELECT id FROM accounts WHERE type = 'SETTLEMENT' AND status = 'ACTIVE' LIMIT 1`
    );
    if (settlementRows.length === 0) {
      throw Object.assign(new Error('Settlement account not found'), {
        statusCode: 500,
        code: 'MISSING_SETTLEMENT_ACCOUNT',
      });
    }
    const settlementId = settlementRows[0].id;

    // Move SUSPENSE → SETTLEMENT
    await postEntries(
      client,
      transferId,
      suspenseId,
      settlementId,
      BigInt(transfer.amount_paise)
    );

    // Mark COMPLETED
    await client.query(
      `UPDATE transfers
       SET status = 'COMPLETED', bank_reference = $2, updated_at = NOW()
       WHERE id = $1`,
      [transferId, bankReference]
    );

    // Outbox event
    await client.query(
      `INSERT INTO outbox_events (id, topic, payload, created_at)
       VALUES ($1, 'transfer.completed', $2, NOW())`,
      [
        uuidv4(),
        JSON.stringify({ transferId, bankReference }),
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

// ── Transaction 2: fail external transfer (with reversal) ───────────────────

export async function failExternalTransfer(
  transferId: string,
  reasonCode: string
): Promise<void> {
  const client = await pool.connect();
  try {
    await client.query('BEGIN');

    // Lock the transfer row
    const { rows } = await client.query<{
      status: string;
      source_account_id: string;
      destination_account_id: string;
      amount_paise: string;
    }>(
      `SELECT status, source_account_id, destination_account_id, amount_paise::text
       FROM transfers WHERE id = $1 FOR UPDATE`,
      [transferId]
    );

    if (rows.length === 0) {
      throw new Error(`Transfer ${transferId} not found`);
    }

    const transfer = rows[0];
    if (transfer.status !== 'PENDING') {
      // Already processed (idempotent).
      await client.query('COMMIT');
      return;
    }

    const suspenseId = transfer.destination_account_id;
    const sourceAccountId = transfer.source_account_id;
    const amountPaise = parseInt(transfer.amount_paise, 10);

    // Find the original ledger entries for this transfer to pass to reversal.
    const { rows: entries } = await client.query<{
      id: string;
      entry_type: string;
    }>(
      `SELECT id, entry_type FROM ledger_entries
       WHERE transfer_id = $1
       ORDER BY created_at ASC
       LIMIT 2`,
      [transferId]
    );

    const debitEntry = entries.find((e) => e.entry_type === 'DEBIT');
    const creditEntry = entries.find((e) => e.entry_type === 'CREDIT');

    if (!debitEntry || !creditEntry) {
      throw new Error(`Original ledger entries not found for transfer ${transferId}`);
    }

    // Post reversal entries: customer gets credited back, suspense gets debited
    await postReversalEntries(
      client,
      transferId,
      debitEntry.id,
      creditEntry.id,
      sourceAccountId, // originally debited -> gets credited back
      suspenseId,      // originally credited -> gets debited
      BigInt(amountPaise)
    );

    // Mark FAILED, then REVERSED
    await client.query(
      `UPDATE transfers
       SET status = 'FAILED', reason_code = $2, updated_at = NOW()
       WHERE id = $1`,
      [transferId, reasonCode]
    );
    await client.query(
      `UPDATE transfers
       SET status = 'REVERSED', updated_at = NOW()
       WHERE id = $1`,
      [transferId]
    );

    // Outbox event
    await client.query(
      `INSERT INTO outbox_events (id, topic, payload, created_at)
       VALUES ($1, 'transfer.reversed', $2, NOW())`,
      [
        uuidv4(),
        JSON.stringify({ transferId, reasonCode }),
      ]
    );

    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
