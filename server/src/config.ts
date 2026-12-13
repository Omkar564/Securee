import dotenv from 'dotenv';
import path from 'path';

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: parseInt(process.env.PORT || '4000', 10),
  nodeEnv: process.env.NODE_ENV || 'development',
  demoMode: process.env.DEMO_MODE === 'true',

  database: {
    url:
      process.env.NODE_ENV === 'test'
        ? process.env.DATABASE_URL_TEST || 'postgresql://banking:banking_secret@localhost:5432/secure_banking_test'
        : process.env.DATABASE_URL || 'postgresql://banking:banking_secret@localhost:5432/secure_banking',
    testUrl: process.env.DATABASE_URL_TEST || 'postgresql://banking:banking_secret@localhost:5432/secure_banking_test',
  },

  jwt: {
    secret: process.env.JWT_SECRET || 'dev-jwt-secret-change-me',
    refreshSecret: process.env.JWT_REFRESH_SECRET || 'dev-refresh-secret-change-me',
    accessExpiry: process.env.JWT_ACCESS_EXPIRY || '15m',
    refreshExpiry: process.env.JWT_REFRESH_EXPIRY || '7d',
  },

  redis: {
    url: process.env.REDIS_URL,
  },

  rabbitmq: {
    url: process.env.RABBITMQ_URL,
  },

  // Demo-friendly defaults
  beneficiaryCooldownSeconds: parseInt(process.env.BENEFICIARY_COOLDOWN_SECONDS || '60', 10),
  pendingMaxAgeSeconds: parseInt(process.env.PENDING_MAX_AGE_SECONDS || '30', 10),
  neftBatchIntervalSeconds: parseInt(process.env.NEFT_BATCH_INTERVAL_SECONDS || '60', 10),
};
