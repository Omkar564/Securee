import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';

// Handle BigInt serialization in JSON.stringify automatically
(BigInt.prototype as any).toJSON = function () {
  return this.toString();
};
import helmet from 'helmet';
import morgan from 'morgan';
import { config } from './config';
import { pool, testConnection } from './db/pool';
import { migrate } from './db/migrate';

// Route imports
import { authRouter } from './modules/auth/routes';
import { accountsRouter } from './modules/accounts/routes';
import { transfersRouter } from './modules/transfers/routes';
import { ledgerRouter } from './modules/ledger/routes';
import { reversalRouter } from './modules/reversal/routes';
import { bankSimRouter } from './modules/bank-sim/routes';
import { reconciliationRouter } from './modules/reconciliation/routes';
import { adminRouter } from './modules/admin/routes';
import { demoRouter } from './modules/demo/routes';
import { eventsRouter } from './modules/events/routes';

// Workers
import { startOutboxRelay } from './workers/outbox-relay';
import { startRecoveryJob } from './workers/recovery-job';
import { startNeftBatch } from './workers/neft-batch';

// Error handler
import { errorHandler } from './middleware/error';
import { rateLimiter } from './middleware/rateLimit';

const app = express();
app.set('trust proxy', 1);

// ── Global middleware ──
app.use(helmet({ contentSecurityPolicy: false, crossOriginOpenerPolicy: false, originAgentCluster: false }));
app.use(cors({ origin: true, credentials: true }));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(morgan('short'));

// Rate limiting
app.use('/api/', rateLimiter);

// ── Health check ──
app.get('/api/health', async (_req, res) => {
  const dbConnected = await testConnection();
  res.json({
    status: dbConnected ? 'healthy' : 'degraded',
    timestamp: new Date().toISOString(),
    database: dbConnected ? 'connected' : 'disconnected',
    environment: config.nodeEnv,
    demoMode: config.demoMode,
  });
});

// ── API routes ──
app.use('/api/auth', authRouter);
app.use('/api/accounts', accountsRouter);
app.use('/api/transfers', transfersRouter);
app.use('/api/ledger', ledgerRouter);
app.use('/api/reversals', reversalRouter);
app.use('/api/reconciliation', reconciliationRouter);
app.use('/api/admin', adminRouter);
app.use('/api/demo', demoRouter);
app.use('/api/events', eventsRouter);

// ── Bank simulator (separate "service" at /bank) ──
app.use('/bank', bankSimRouter);

// ── Serve built web frontend in production (or when web/dist exists and NODE_ENV=production) ──
const webDistDir = path.resolve(__dirname, '../../web/dist');
const webDistFromDist = path.resolve(__dirname, '../../../web/dist');
const resolvedWebDist = fs.existsSync(webDistDir)
  ? webDistDir
  : fs.existsSync(webDistFromDist)
  ? webDistFromDist
  : null;

if (resolvedWebDist && config.nodeEnv === 'production') {
  app.use(express.static(resolvedWebDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/bank')) {
      return next();
    }
    res.sendFile(path.join(resolvedWebDist, 'index.html'));
  });
}

// ── Error handler ──
app.use(errorHandler);

// ── Start server (only if not in test environment) ──
async function start() {
  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║          🏦 Secure Banking System — Starting...            ║');
  console.log('╚══════════════════════════════════════════════════════════════╝\n');

  // Test DB
  let dbOk = await testConnection();
  if (!dbOk) {
    console.log('🔄 PostgreSQL not detected on port 5432. Launching embedded PostgreSQL...');
    try {
      const { startEmbeddedPostgres } = await import('./db/start-pg');
      await startEmbeddedPostgres(5432);
      dbOk = await testConnection();
    } catch (err: any) {
      console.warn('Auto-start embedded PostgreSQL notice:', err.message);
    }
  }

  if (!dbOk) {
    console.error('❌ Cannot connect to PostgreSQL. Check DATABASE_URL in .env');
    process.exit(1);
  }
  console.log('✅ Database connected');

  // Run migrations
  await migrate();
  console.log('✅ Migrations applied');

  // Start background workers
  startOutboxRelay();
  startRecoveryJob();
  startNeftBatch();
  console.log('✅ Background workers started');

  app.listen(config.port, () => {
    console.log(`\n╔══════════════════════════════════════════════════════════════╗`);
    console.log(`║  🏦 Secure Banking API    → http://localhost:${config.port}          ║`);
    console.log(`║  🌐 Web Frontend          → http://localhost:5173          ║`);
    console.log(`║  🏧 Simulated Bank        → http://localhost:${config.port}/bank     ║`);
    console.log(`║  📊 Environment           → ${config.nodeEnv.padEnd(26)}║`);
    console.log(`║  🧪 Demo Mode             → ${String(config.demoMode).padEnd(26)}║`);
    console.log(`╚══════════════════════════════════════════════════════════════╝\n`);
  });
}

if (process.env.NODE_ENV !== 'test') {
  start().catch((err) => {
    console.error('Fatal startup error:', err);
    process.exit(1);
  });
}

// Graceful shutdown
process.on('SIGINT', async () => {
  console.log('\n🛑 Shutting down...');
  await pool.end();
  process.exit(0);
});

process.on('SIGTERM', async () => {
  await pool.end();
  process.exit(0);
});

export { app };
