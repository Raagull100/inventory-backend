import dns from 'node:dns/promises';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { sql } from 'drizzle-orm';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { db, pool } from '../../src/db';
import { categories, users } from '../../src/db/schema';

let migrationsApplied = false;

async function assertConnectedToTestDatabase(): Promise<void> {
  const expectedUrl = process.env.TEST_DATABASE_URL;
  if (!expectedUrl) {
    throw new Error('TEST_DATABASE_URL is not set');
  }
  const parsedUrl = new URL(expectedUrl);
  const expectedDbName = parsedUrl.pathname.replace(/^\//, '');
  const expectedPort = parsedUrl.port || '5432';
  const expectedHost = parsedUrl.hostname;

  if (!expectedDbName.toLowerCase().includes('test')) {
    throw new Error(
      `Refusing destructive reset: TEST_DATABASE_URL database name "${expectedDbName}" must contain "test"`
    );
  }

  const localHosts = new Set(['localhost', '127.0.0.1', '::1', 'postgres']);
  if (!localHosts.has(expectedHost) && process.env.ALLOW_REMOTE_TEST_DB !== 'true') {
    throw new Error(
      `Refusing destructive reset: host "${expectedHost}" is not a local test host`
    );
  }

  const dbResult = await db.execute(
    sql`SELECT current_database() AS db_name, current_setting('port') AS db_port, host(inet_server_addr()) AS server_addr`
  );
  const row = dbResult.rows[0] as
    | { db_name?: string; db_port?: string; server_addr?: string | null }
    | undefined;

  if (!row?.db_name || row.db_name !== expectedDbName || row.db_port !== expectedPort) {
    throw new Error(
      `Refusing destructive reset: connected to "${row?.db_name}:${row?.db_port}", expected "${expectedDbName}:${expectedPort}"`
    );
  }

  const loopbackAddrs = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);
  if (localHosts.has(expectedHost)) {
    if (row.server_addr !== null && row.server_addr !== undefined && !loopbackAddrs.has(row.server_addr)) {
      throw new Error(
        `Refusing destructive reset: connected server address "${row.server_addr}" is not local loopback for host "${expectedHost}"`
      );
    }
  } else {
    const resolved = await dns.lookup(expectedHost, { all: true });
    const allowedAddrs = new Set(resolved.map((r) => r.address));
    if (!row.server_addr || !allowedAddrs.has(row.server_addr)) {
      throw new Error(
        `Refusing destructive reset: connected server address "${row.server_addr}" does not match expected host "${expectedHost}"`
      );
    }
  }

  // Require an explicit test-only marker (or an empty database on first initialization)
  const markerTableRes = await db.execute(
    sql`SELECT to_regclass('public._test_db_marker') AS marker_table`
  );
  const hasMarkerTable = Boolean(
    (markerTableRes.rows[0] as { marker_table?: string | null } | undefined)?.marker_table
  );

  if (!hasMarkerTable) {
    const existingTablesRes = await db.execute(
      sql`SELECT count(*)::int AS cnt FROM information_schema.tables WHERE table_schema = 'public'`
    );
    const tableCount = Number(
      (existingTablesRes.rows[0] as { cnt?: number } | undefined)?.cnt ?? 0
    );

    if (tableCount > 0) {
      throw new Error(
        `Refusing destructive reset: database "${expectedDbName}" has existing tables without "_test_db_marker".`
      );
    }

    await db.execute(
      sql`CREATE TABLE IF NOT EXISTS _test_db_marker (marker TEXT PRIMARY KEY, created_at TIMESTAMPTZ NOT NULL DEFAULT now())`
    );
    await db.execute(
      sql`INSERT INTO _test_db_marker (marker) VALUES ('disposable-test-db') ON CONFLICT DO NOTHING`
    );
  } else {
    const markerValueRes = await db.execute(
      sql`SELECT marker FROM _test_db_marker WHERE marker = 'disposable-test-db' LIMIT 1`
    );
    const markerRow = markerValueRes.rows[0] as { marker?: string } | undefined;
    if (markerRow?.marker !== 'disposable-test-db') {
      throw new Error(
        `Refusing destructive reset: "_test_db_marker" in "${expectedDbName}" does not contain "disposable-test-db".`
      );
    }
  }
}

export async function ensureTestMigrations(): Promise<void> {
  await assertConnectedToTestDatabase();
  if (migrationsApplied) return;

  // Clean any leftover rows from older test runs before applying new schema constraints
  const existingTablesRes = await db.execute(
    sql`SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename IN ('sale_items', 'sales', 'inventory_movements', 'products', 'categories', 'users')`
  );
  const existingTables = existingTablesRes.rows.map((r) => (r as { tablename: string }).tablename);
  if (existingTables.length > 0) {
    await db.execute(
      sql.raw(`TRUNCATE TABLE ${existingTables.map((t) => `"${t}"`).join(', ')} RESTART IDENTITY CASCADE`)
    );
  }

  await migrate(db, {
    migrationsFolder: path.resolve(__dirname, '../../drizzle'),
  });
  migrationsApplied = true;
}

export async function resetAndSeedAuthUsers() {
  await ensureTestMigrations();

  await db.execute(
    sql`TRUNCATE TABLE sale_items, sales, inventory_movements, products, categories, users RESTART IDENTITY CASCADE`
  );

  const adminHash = await bcrypt.hash('Admin@123', 4);
  const staffHash = await bcrypt.hash('Staff@123', 4);

  const inserted = await db
    .insert(users)
    .values([
      {
        name: 'Test Admin',
        email: 'admin@inventory.local',
        passwordHash: adminHash,
        role: 'ADMIN',
      },
      {
        name: 'Test Staff',
        email: 'staff@inventory.local',
        passwordHash: staffHash,
        role: 'STAFF',
      },
    ])
    .returning({
      id: users.id,
      name: users.name,
      email: users.email,
      role: users.role,
    });

  return {
    admin: inserted.find((u) => u.role === 'ADMIN')!,
    staff: inserted.find((u) => u.role === 'STAFF')!,
  };
}

export async function seedTestCategories() {
  return db
    .insert(categories)
    .values([
      { name: 'Electronics', description: 'Devices' },
      { name: 'Peripherals', description: 'Desk accessories' },
    ])
    .returning({ id: categories.id, name: categories.name });
}

export async function closeTestDb(): Promise<void> {
  await pool.end();
}
