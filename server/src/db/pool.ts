import { Pool, PoolConfig } from 'pg';
import { config } from '../config';

const poolConfig: PoolConfig = {
  connectionString: config.database.url,
  max: 20,
  idleTimeoutMillis: 30000,
  connectionTimeoutMillis: 5000,
};

export const pool = new Pool(poolConfig);

// Handle idle client errors gracefully to prevent unhandled error crashes
pool.on('error', (err) => {
  console.warn('⚠️ PostgreSQL pool idle client notice:', err.message);
});

// Test database connectivity
export async function testConnection(): Promise<boolean> {
  try {
    const client = await pool.connect();
    await client.query('SELECT 1');
    client.release();
    return true;
  } catch (err) {
    console.error('❌ Database connection failed:', err);
    return false;
  }
}

// Create a separate pool for testing
export function createTestPool(): Pool {
  return new Pool({
    connectionString: config.database.testUrl,
    max: 10,
  });
}

// Graceful shutdown
export async function closePool(): Promise<void> {
  await pool.end();
}
