import { pool } from './pool';
import fs from 'fs';
import path from 'path';

const MIGRATIONS_DIR = fs.existsSync(path.resolve(__dirname, 'migrations'))
  ? path.resolve(__dirname, 'migrations')
  : path.resolve(__dirname, '../../src/db/migrations');

export async function migrate(): Promise<void> {
  console.log('🔄 Running migrations...');

  // Create migrations tracking table
  await pool.query(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id SERIAL PRIMARY KEY,
      filename VARCHAR(500) NOT NULL UNIQUE,
      applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
    )
  `);

  // Get already applied migrations
  const { rows: applied } = await pool.query('SELECT filename FROM _migrations ORDER BY id');
  const appliedSet = new Set(applied.map((r: any) => r.filename));

  // Get migration files
  const files = fs.readdirSync(MIGRATIONS_DIR)
    .filter(f => f.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (appliedSet.has(file)) {
      console.log(`  ✓ ${file} (already applied)`);
      continue;
    }

    const sql = fs.readFileSync(path.join(MIGRATIONS_DIR, file), 'utf8');
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(sql);
      await client.query('INSERT INTO _migrations (filename) VALUES ($1)', [file]);
      await client.query('COMMIT');
      console.log(`  ✅ ${file} applied`);
    } catch (err) {
      await client.query('ROLLBACK');
      console.error(`  ❌ ${file} failed:`, err);
      throw err;
    } finally {
      client.release();
    }
  }

  console.log('✅ Migrations complete');
}

// Run directly
if (require.main === module) {
  migrate()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
