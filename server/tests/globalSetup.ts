import { Client } from 'pg';
import { config } from '../src/config';
import { resetDatabase } from '../src/db/reset';

export default async function globalSetup() {
  // Ensure test database exists and is freshly migrated + seeded
  const testUrl = config.database.testUrl;
  const adminUrl = testUrl.replace(/\/[^/]+$/, '/postgres');

  const client = new Client({ connectionString: adminUrl });
  try {
    await client.connect();
    const res = await client.query("SELECT 1 FROM pg_database WHERE datname = 'secure_banking_test'");
    if (res.rows.length === 0) {
      await client.query('CREATE DATABASE secure_banking_test');
    }
  } catch (err: any) {
    console.warn('[Jest globalSetup] Could not auto-create DB (assuming it exists):', err.message);
  } finally {
    await client.end().catch(() => {});
  }

  await resetDatabase();
}
