import { pool } from './db/pool';

async function main() {
  try {
    const res = await pool.query('SELECT id FROM ledger_entries LIMIT 1');
    const id = res.rows[0].id;
    console.log('Testing UPDATE on ledger_entries with id:', id);
    await pool.query('UPDATE ledger_entries SET amount_paise = 99999 WHERE id = $1', [id]);
    console.log('ERROR: UPDATE unexpectedly succeeded!');
  } catch (err: any) {
    console.log('EXPECTED ERROR RAISED:', err.message);
  }

  try {
    const res = await pool.query('SELECT id FROM audit_log LIMIT 1');
    const id = res.rows[0].id;
    console.log('Testing DELETE on audit_log with id:', id);
    await pool.query('DELETE FROM audit_log WHERE id = $1', [id]);
    console.log('ERROR: DELETE unexpectedly succeeded!');
  } catch (err: any) {
    console.log('EXPECTED ERROR RAISED:', err.message);
  }

  await pool.end();
}

main();
