import { pool } from '../src/db/pool';

beforeAll(async () => {
  // Ensure DB connection is alive and users are unlocked
  await pool.query('SELECT 1');
  await pool.query('UPDATE users SET failed_attempts = 0, locked_until = NULL');
});
