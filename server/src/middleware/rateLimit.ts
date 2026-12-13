import rateLimit from 'express-rate-limit';
import { config } from '../config';

const isDev = config.nodeEnv !== 'production';

/**
 * General rate limiter
 */
export const rateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isDev ? 10000 : 100,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many requests. Please try again later.',
    },
  },
});

/**
 * Authentication rate limiter
 */
export const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000, // 15 minutes
  max: isDev ? 1000 : 10,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many authentication attempts. Please try again later.',
    },
  },
});

/**
 * Transfer rate limiter
 */
export const transferLimiter = rateLimit({
  windowMs: 1 * 60 * 1000, // 1 minute
  max: isDev ? 5000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Too many transfer requests. Please slow down.',
    },
  },
});


// NOTE: If REDIS_URL is set in config, a Redis-backed store
// (e.g. rate-limit-redis) can be wired in here for multi-instance
// deployments. The current implementation uses the default in-memory store.
