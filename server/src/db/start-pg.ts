// @ts-ignore
import EmbeddedPostgres from 'embedded-postgres';
import path from 'path';
import fs from 'fs';
import { Client } from 'pg';

export async function startEmbeddedPostgres(port = 5432) {
  const dataDir = path.resolve(__dirname, '../../../.pgdata');
  const isInitialised = fs.existsSync(path.join(dataDir, 'PG_VERSION'));

  const pg = new EmbeddedPostgres({
    databaseDir: dataDir,
    port,
    user: 'postgres',
    password: 'password',
    authMethod: 'trust',
    persistent: true,
  });

  if (!isInitialised) {
    console.log('Initializing embedded PostgreSQL cluster in', dataDir);
    await pg.initialise();
  }

  console.log(`Starting embedded PostgreSQL on port ${port}...`);
  await pg.start();
  console.log(`✅ Embedded PostgreSQL running on port ${port}!`);

  // Ensure 'banking' role and 'secure_banking' database exist
  const client = new Client({
    host: 'localhost',
    port,
    user: 'postgres',
    database: 'postgres',
  });

  await client.connect();
  try {
    // Check if role 'banking' exists
    const roleCheck = await client.query("SELECT 1 FROM pg_roles WHERE rolname = 'banking'");
    if (roleCheck.rows.length === 0) {
      await client.query("CREATE ROLE banking WITH LOGIN PASSWORD 'banking_secret' SUPERUSER CREATEDB");
      console.log("✅ Created 'banking' superuser");
    }

    // Check if database 'secure_banking' exists
    const dbCheck = await client.query("SELECT 1 FROM pg_database WHERE datname = 'secure_banking'");
    if (dbCheck.rows.length === 0) {
      await client.query("CREATE DATABASE secure_banking OWNER banking");
      console.log("✅ Created 'secure_banking' database");
    }

    // Check if test database 'secure_banking_test' exists
    const testDbCheck = await client.query("SELECT 1 FROM pg_database WHERE datname = 'secure_banking_test'");
    if (testDbCheck.rows.length === 0) {
      await client.query("CREATE DATABASE secure_banking_test OWNER banking");
      console.log("✅ Created 'secure_banking_test' database");
    }
  } finally {
    await client.end();
  }

  return pg;
}

if (require.main === module) {
  startEmbeddedPostgres()
    .then(() => {
      console.log('PostgreSQL ready. Press Ctrl+C to stop.');
      setInterval(() => {}, 60000);
    })
    .catch((err) => {
      console.error('Failed to start embedded Postgres:', err);
      process.exit(1);
    });
}
