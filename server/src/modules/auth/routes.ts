import { Router, Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import argon2 from 'argon2';
import { authenticator } from 'otplib';
import { v4 as uuidv4 } from 'uuid';
import crypto from 'crypto';

import { pool } from '../../db/pool';
import { config } from '../../config';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import {
  registerSchema,
  loginSchema,
  refreshSchema,
  verifyTotpSchema,
  changePasswordSchema,
} from './schemas';

const router = Router();

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function hashToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

interface JwtPayload {
  id: string;
  email: string;
  role: string;
  name: string;
}

function generateAccessToken(payload: JwtPayload): string {
  return jwt.sign(payload, config.jwt.secret, { expiresIn: '15m' });
}

function generateRefreshToken(payload: JwtPayload): string {
  return jwt.sign(payload, config.jwt.refreshSecret, { expiresIn: '7d' });
}

async function insertAuditLog(
  actorId: string | null,
  action: string,
  ipAddress: string | undefined,
  details: Record<string, unknown> = {},
): Promise<void> {
  try {
    await pool.query(
      `INSERT INTO audit_log (id, actor_id, action, entity, entity_id, ip, details, created_at)
       VALUES ($1, $2, $3, 'users', $2, $4, $5, NOW())`,
      [uuidv4(), actorId, action, ipAddress ?? 'unknown', JSON.stringify(details)],
    );
  } catch {
    // Audit logging should never break the main flow
  }
}

// ---------------------------------------------------------------------------
// POST /register
// ---------------------------------------------------------------------------

router.post(
  '/register',
  validate(registerSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { name, email, phone, password } = req.body;

      // Check if email already exists
      const existing = await pool.query(
        'SELECT id FROM users WHERE email = $1',
        [email],
      );
      if (existing.rows.length > 0) {
        res.status(409).json({
          error: {
            code: 'EMAIL_EXISTS',
            message: 'A user with this email already exists',
          },
        });
        return;
      }

      const id = uuidv4();
      const passwordHash = await argon2.hash(password);
      const totpSecret = authenticator.generateSecret();

      await pool.query(
        `INSERT INTO users (id, name, email, phone, password_hash, totp_secret, role, kyc_status, failed_attempts, created_at, updated_at)
         VALUES ($1, $2, $3, $4, $5, $6, 'CUSTOMER', 'PENDING', 0, NOW(), NOW())`,
        [id, name, email, phone, passwordHash, totpSecret],
      );

      await insertAuditLog(id, 'REGISTER', req.ip, { email });

      res.status(201).json({
        data: {
          id,
          name,
          email,
          phone,
          role: 'CUSTOMER',
          kycStatus: 'PENDING',
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /login
// ---------------------------------------------------------------------------

router.post(
  '/login',
  validate(loginSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { email, password } = req.body;

      const result = await pool.query(
        `SELECT id, name, email, role, kyc_status, password_hash, failed_attempts, locked_until
         FROM users WHERE email = $1`,
        [email],
      );

      if (result.rows.length === 0) {
        await insertAuditLog(null, 'LOGIN_FAILURE', req.ip, {
          email,
          reason: 'User not found',
        });
        res.status(401).json({
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password',
          },
        });
        return;
      }

      const user = result.rows[0];

      // Check if account is locked
      if (user.locked_until) {
        const lockedUntil = new Date(user.locked_until);
        const now = new Date();
        if (lockedUntil > now) {
          const remainingSeconds = Math.ceil(
            (lockedUntil.getTime() - now.getTime()) / 1000,
          );
          await insertAuditLog(user.id, 'LOGIN_FAILURE', req.ip, {
            email,
            reason: 'Account locked',
          });
          res.status(403).json({
            error: {
              code: 'ACCOUNT_LOCKED',
              message: 'Account is locked due to too many failed attempts',
              details: { remainingSeconds },
            },
          });
          return;
        }
      }

      // Verify password
      const passwordValid = await argon2.verify(user.password_hash, password);
      if (!passwordValid) {
        const newFailedAttempts = (user.failed_attempts || 0) + 1;
        if (newFailedAttempts >= 5) {
          await pool.query(
            `UPDATE users SET failed_attempts = $1, locked_until = NOW() + INTERVAL '15 minutes', updated_at = NOW() WHERE id = $2`,
            [newFailedAttempts, user.id],
          );
        } else {
          await pool.query(
            `UPDATE users SET failed_attempts = $1, updated_at = NOW() WHERE id = $2`,
            [newFailedAttempts, user.id],
          );
        }
        await insertAuditLog(user.id, 'LOGIN_FAILURE', req.ip, {
          email,
          reason: 'Wrong password',
          failedAttempts: newFailedAttempts,
        });
        res.status(401).json({
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Invalid email or password',
          },
        });
        return;
      }

      // Successful login — reset failed attempts
      await pool.query(
        `UPDATE users SET failed_attempts = 0, locked_until = NULL, updated_at = NOW() WHERE id = $1`,
        [user.id],
      );

      const payload: JwtPayload = {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      };

      const accessToken = generateAccessToken(payload);
      const refreshToken = generateRefreshToken(payload);
      const refreshTokenHash = hashToken(refreshToken);

      await pool.query(
        `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked, created_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '7 days', false, NOW())`,
        [uuidv4(), user.id, refreshTokenHash],
      );

      await insertAuditLog(user.id, 'LOGIN_SUCCESS', req.ip, { email });

      res.json({
        data: {
          accessToken,
          refreshToken,
          user: {
            id: user.id,
            name: user.name,
            email: user.email,
            role: user.role,
            kycStatus: user.kyc_status,
          },
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /refresh
// ---------------------------------------------------------------------------

router.post(
  '/refresh',
  validate(refreshSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { refreshToken } = req.body;

      // Verify JWT signature and expiry
      let decoded: JwtPayload;
      try {
        decoded = jwt.verify(refreshToken, config.jwt.refreshSecret) as JwtPayload;
      } catch {
        res.status(401).json({
          error: {
            code: 'INVALID_REFRESH_TOKEN',
            message: 'Refresh token is invalid or expired',
          },
        });
        return;
      }

      const tokenHash = hashToken(refreshToken);

      // Check the token exists and is not revoked/expired
      const result = await pool.query(
        `SELECT id, user_id, revoked, expires_at FROM refresh_tokens
         WHERE token_hash = $1`,
        [tokenHash],
      );

      if (result.rows.length === 0) {
        res.status(401).json({
          error: {
            code: 'INVALID_REFRESH_TOKEN',
            message: 'Refresh token not found',
          },
        });
        return;
      }

      const storedToken = result.rows[0];

      if (storedToken.revoked) {
        res.status(401).json({
          error: {
            code: 'TOKEN_REVOKED',
            message: 'Refresh token has been revoked',
          },
        });
        return;
      }

      if (new Date(storedToken.expires_at) < new Date()) {
        res.status(401).json({
          error: {
            code: 'TOKEN_EXPIRED',
            message: 'Refresh token has expired',
          },
        });
        return;
      }

      // Revoke old refresh token
      await pool.query(
        `UPDATE refresh_tokens SET revoked = true WHERE id = $1`,
        [storedToken.id],
      );

      // Fetch latest user data for the new tokens
      const userResult = await pool.query(
        `SELECT id, name, email, role FROM users WHERE id = $1`,
        [decoded.id],
      );

      if (userResult.rows.length === 0) {
        res.status(401).json({
          error: {
            code: 'USER_NOT_FOUND',
            message: 'User no longer exists',
          },
        });
        return;
      }

      const user = userResult.rows[0];
      const payload: JwtPayload = {
        id: user.id,
        email: user.email,
        role: user.role,
        name: user.name,
      };

      const newAccessToken = generateAccessToken(payload);
      const newRefreshToken = generateRefreshToken(payload);
      const newRefreshTokenHash = hashToken(newRefreshToken);

      await pool.query(
        `INSERT INTO refresh_tokens (id, user_id, token_hash, expires_at, revoked, created_at)
         VALUES ($1, $2, $3, NOW() + INTERVAL '7 days', false, NOW())`,
        [uuidv4(), user.id, newRefreshTokenHash],
      );

      res.json({
        data: {
          accessToken: newAccessToken,
          refreshToken: newRefreshToken,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /logout
// ---------------------------------------------------------------------------

router.post(
  '/logout',
  validate(refreshSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const { refreshToken } = req.body;
      const tokenHash = hashToken(refreshToken);

      const result = await pool.query(
        `UPDATE refresh_tokens SET revoked = true WHERE token_hash = $1 RETURNING user_id`,
        [tokenHash],
      );

      const userId = result.rows[0]?.user_id ?? null;
      await insertAuditLog(userId, 'LOGOUT', req.ip);

      res.json({ data: { message: 'Logged out successfully' } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// GET /me
// ---------------------------------------------------------------------------

router.get(
  '/me',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;

      const result = await pool.query(
        `SELECT id, name, email, phone, role, kyc_status, created_at, updated_at
         FROM users WHERE id = $1`,
        [userId],
      );

      if (result.rows.length === 0) {
        res.status(404).json({
          error: {
            code: 'USER_NOT_FOUND',
            message: 'User not found',
          },
        });
        return;
      }

      const user = result.rows[0];

      res.json({
        data: {
          id: user.id,
          name: user.name,
          email: user.email,
          phone: user.phone,
          role: user.role,
          kycStatus: user.kyc_status,
          createdAt: user.created_at,
          updatedAt: user.updated_at,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// GET /totp-secret
// ---------------------------------------------------------------------------

router.get(
  '/totp-secret',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;

      const result = await pool.query(
        `SELECT totp_secret FROM users WHERE id = $1`,
        [userId],
      );

      if (result.rows.length === 0) {
        res.status(404).json({
          error: {
            code: 'USER_NOT_FOUND',
            message: 'User not found',
          },
        });
        return;
      }

      const secret = result.rows[0].totp_secret;
      const currentCode = authenticator.generate(secret);

      res.json({
        data: {
          secret,
          code: currentCode,
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /verify-totp
// ---------------------------------------------------------------------------

router.post(
  '/verify-totp',
  authenticate,
  validate(verifyTotpSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;
      const { code } = req.body;

      const result = await pool.query(
        `SELECT totp_secret FROM users WHERE id = $1`,
        [userId],
      );

      if (result.rows.length === 0) {
        res.status(404).json({
          error: {
            code: 'USER_NOT_FOUND',
            message: 'User not found',
          },
        });
        return;
      }

      const secret = result.rows[0].totp_secret;
      const isValid = authenticator.verify({ token: code, secret });

      if (!isValid) {
        res.status(401).json({
          error: {
            code: 'INVALID_TOTP',
            message: 'Invalid TOTP code',
          },
        });
        return;
      }

      res.json({
        data: {
          verified: true,
          message: 'TOTP code verified successfully',
        },
      });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// POST /change-password
// ---------------------------------------------------------------------------

router.post(
  '/change-password',
  authenticate,
  validate(changePasswordSchema),
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;
      const { currentPassword, newPassword } = req.body;

      const result = await pool.query(
        'SELECT password_hash FROM users WHERE id = $1',
        [userId],
      );
      if (result.rows.length === 0) {
        res.status(404).json({ error: { code: 'USER_NOT_FOUND', message: 'User not found' } });
        return;
      }

      const valid = await argon2.verify(result.rows[0].password_hash, currentPassword);
      if (!valid) {
        res.status(401).json({
          error: { code: 'INVALID_PASSWORD', message: 'Current password is incorrect' },
        });
        return;
      }

      const newHash = await argon2.hash(newPassword);
      await pool.query(
        'UPDATE users SET password_hash = $1, updated_at = NOW() WHERE id = $2',
        [newHash, userId],
      );

      await insertAuditLog(userId, 'PASSWORD_CHANGED', req.ip);

      res.json({ data: { message: 'Password updated successfully' } });
    } catch (err) {
      next(err);
    }
  },
);

// ---------------------------------------------------------------------------
// GET /sessions & DELETE /sessions/:id
// ---------------------------------------------------------------------------

router.get(
  '/sessions',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;
      const result = await pool.query(
        `SELECT id, expires_at, revoked, created_at
           FROM refresh_tokens
          WHERE user_id = $1 AND revoked = false AND expires_at > NOW()
          ORDER BY created_at DESC`,
        [userId],
      );
      res.json({ data: result.rows });
    } catch (err) {
      next(err);
    }
  },
);

router.delete(
  '/sessions/:id',
  authenticate,
  async (req: Request, res: Response, next: NextFunction) => {
    try {
      const userId = (req as any).user.id;
      const { id } = req.params;
      await pool.query(
        `UPDATE refresh_tokens SET revoked = true WHERE id = $1 AND user_id = $2`,
        [id, userId],
      );
      await insertAuditLog(userId, 'SESSION_REVOKED', req.ip, { sessionId: id });
      res.json({ data: { message: 'Session revoked' } });
    } catch (err) {
      next(err);
    }
  },
);

export const authRouter = router;
