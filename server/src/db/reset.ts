import { pool } from './pool';
import { migrate } from './migrate';

export async function resetDatabase(): Promise<void> {
  console.log('🗑️  Dropping all tables...');

  // Drop all tables in the public schema
  await pool.query(`
    DO $$ DECLARE
      r RECORD;
    BEGIN
      FOR r IN (SELECT tablename FROM pg_tables WHERE schemaname = 'public') LOOP
        EXECUTE 'DROP TABLE IF EXISTS ' || quote_ident(r.tablename) || ' CASCADE';
      END LOOP;
    END $$;
  `);

  console.log('✅ All tables dropped');

  // Re-run migrations
  await migrate();

  // Re-run seed
  const { seed } = require('./seed');
  await seed();

  console.log('✅ Database reset complete');
}

if (require.main === module) {
  resetDatabase()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error(err);
      process.exit(1);
    });
}
