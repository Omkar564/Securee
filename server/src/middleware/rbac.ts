import { Request, Response, NextFunction } from 'express';

/** HTTP methods considered as write operations. */
const WRITE_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Role-based access control middleware factory.
 *
 * Returns middleware that checks whether `req.user.role` is included in the
 * provided list of allowed roles.
 *
 * Special rule: AUDITOR users are always forbidden from performing write
 * operations (POST, PUT, PATCH, DELETE), regardless of the role list.
 *
 * Must be used after the `authenticate` middleware so that `req.user` is set.
 */
export function authorize(...roles: string[]) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const user = req.user;

    if (!user) {
      res.status(401).json({
        error: {
          code: 'UNAUTHORIZED',
          message: 'Authentication required before authorization check.',
        },
      });
      return;
    }

    // AUDITOR can never perform write operations
    if (user.role === 'AUDITOR' && WRITE_METHODS.has(req.method.toUpperCase())) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: 'Auditors are not permitted to perform write operations.',
        },
      });
      return;
    }

    // Check whether the user's role is in the allowed list
    if (roles.length > 0 && !roles.includes(user.role)) {
      res.status(403).json({
        error: {
          code: 'FORBIDDEN',
          message: `Access denied. Required role(s): ${roles.join(', ')}. Your role: ${user.role}.`,
        },
      });
      return;
    }

    next();
  };
}
