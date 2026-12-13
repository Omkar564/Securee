import { Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { pool } from '../db/pool';

/** Regex for a standard UUID v4 (case-insensitive). */
const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Computes a deterministic SHA-256 hash of the transfer parameters so we can
 * verify that a replayed idempotency key carries the same request body.
 */
function computeRequestHash(body: {
  sourceAccountId?: string;
  destinationAccountId?: string;
  externalAccountNumber?: string;
  externalIfsc?: string;
  amountPaise?: number | string;
}): string {
  const dest =
    body.destinationAccountId ||
    (body.externalAccountNumber ? `${body.externalAccountNumber}@${body.externalIfsc ?? ''}` : '');
  const raw = `${body.sourceAccountId ?? ''}|${dest}|${body.amountPaise ?? ''}`;
  return crypto.createHash('sha256').update(raw).digest('hex');
}

/**
 * Idempotency middleware for transfer endpoints.
 *
 * Reads the `Idempotency-Key` header (must be a valid UUID).
 * - If the key already exists for the user with the **same** request hash,
 *   the previously stored response is returned with `Idempotent-Replayed: true`.
 * - If the key exists with a **different** hash, a 422 error is returned.
 * - If the key does not exist, the request proceeds normally. The transfer
 *   engine is expected to call `saveIdempotencyResponse` after completing.
 */
export async function idempotency(req: Request, res: Response, next: NextFunction): Promise<void> {
  const key = req.headers['idempotency-key'] as string | undefined;

  if (!key) {
    res.status(400).json({
      error: {
        code: 'MISSING_IDEMPOTENCY_KEY',
        message: 'The Idempotency-Key header is required for transfer requests.',
      },
    });
    return;
  }

  if (!UUID_REGEX.test(key)) {
    res.status(400).json({
      error: {
        code: 'INVALID_IDEMPOTENCY_KEY',
        message: 'The Idempotency-Key header must be a valid UUID.',
      },
    });
    return;
  }

  const userId = req.user?.id;
  if (!userId) {
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication is required to use idempotency keys.',
      },
    });
    return;
  }

  // If destinationAccountId is a 12-digit account number, resolve to UUID for deterministic hashing
  if (req.body?.destinationAccountId && typeof req.body.destinationAccountId === 'string' && !req.body.destinationAccountId.includes('-')) {
    try {
      const accRes = await pool.query('SELECT id FROM accounts WHERE account_number = $1', [req.body.destinationAccountId]);
      if (accRes.rows.length > 0) {
        req.body.destinationAccountId = accRes.rows[0].id;
      }
    } catch {
      // Ignore lookup error, let downstream validation handle it
    }
  }

  const requestHash = computeRequestHash(req.body);

  try {
    const { rows } = await pool.query(
      `SELECT request_hash, response_status, response_body
         FROM idempotency_keys
        WHERE user_id = $1 AND key = $2`,
      [userId, key],
    );

    if (rows.length > 0) {
      const existing = rows[0];

      if (existing.request_hash !== requestHash) {
        // Same key but different payload — reject
        res.status(422).json({
          error: {
            code: 'IDEMPOTENCY_KEY_MISMATCH',
            message:
              'The Idempotency-Key has already been used with a different request payload. Use a new key.',
          },
        });
        return;
      }

      // Same key, same payload — replay the stored response
      res.set('Idempotent-Replayed', 'true');
      res.status(existing.response_status).json(existing.response_body);
      return;
    }

    // Key not seen before — attach hash to req so the transfer engine can use it
    (req as Request & { idempotencyKey?: string; idempotencyHash?: string }).idempotencyKey = key;
    (req as Request & { idempotencyKey?: string; idempotencyHash?: string }).idempotencyHash = requestHash;

    next();
  } catch (err) {
    next(err);
  }
}

/**
 * Persists the response for a completed idempotent operation so that future
 * replays return the same result.
 *
 * Called by the transfer engine after a successful (or failed-but-final) transfer.
 *
 * @param userId       - The authenticated user's ID.
 * @param key          - The idempotency key (UUID from the header).
 * @param requestHash  - SHA-256 hash computed by `computeRequestHash`.
 * @param status       - The HTTP status code of the response.
 * @param body         - The JSON response body to store.
 */
export async function saveIdempotencyResponse(
  userId: string,
  key: string,
  requestHash: string,
  status: number,
  body: unknown,
): Promise<void> {
  await pool.query(
    `INSERT INTO idempotency_keys (user_id, key, request_hash, response_status, response_body)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (user_id, key) DO NOTHING`,
    [userId, key, requestHash, status, JSON.stringify(body)],
  );
}
