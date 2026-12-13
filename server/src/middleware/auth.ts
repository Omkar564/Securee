import { Request, Response, NextFunction } from 'express';
import jwt from 'jsonwebtoken';
import { config } from '../config';

declare global {
  namespace Express {
    interface Request {
      user?: {
        id: string;
        email: string;
        role: string;
        name: string;
      };
    }
  }
}

interface JwtPayload {
  sub: string;
  email: string;
  role: string;
  name: string;
  iat?: number;
  exp?: number;
}

/**
 * Extracts the Bearer token from the Authorization header.
 * Returns null if the header is missing or malformed.
 */
function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader) return null;

  const parts = authHeader.split(' ');
  if (parts.length !== 2 || parts[0] !== 'Bearer') return null;

  return parts[1];
}

/**
 * Verifies the JWT and returns the decoded payload.
 * Throws on invalid / expired tokens.
 */
function verifyToken(token: string): JwtPayload {
  return jwt.verify(token, config.jwt.secret) as JwtPayload;
}

/**
 * Required authentication middleware.
 * Rejects the request with 401 if no valid token is present.
 */
export function authenticate(req: Request, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);

  if (!token) {
    res.status(401).json({
      error: {
        code: 'UNAUTHORIZED',
        message: 'Authentication required. Provide a valid Bearer token in the Authorization header.',
      },
    });
    return;
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      id: (payload as any).id || payload.sub,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    };
    next();
  } catch (err) {
    // Let the global error handler deal with JWT-specific errors
    next(err);
  }
}

/**
 * Optional authentication middleware.
 * Sets req.user if a valid token is present but does NOT reject the request otherwise.
 */
export function optionalAuth(req: Request, _res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);

  if (!token) {
    next();
    return;
  }

  try {
    const payload = verifyToken(token);
    req.user = {
      id: (payload as any).id || payload.sub,
      email: payload.email,
      role: payload.role,
      name: payload.name,
    };
  } catch {
    // Token is invalid but auth is optional — just ignore it
  }

  next();
}
