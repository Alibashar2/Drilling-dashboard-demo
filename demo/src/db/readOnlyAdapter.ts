// Demo Edition replacement for upstream/src/db/adapter.ts (swapped in at build time by vite.config.ts).
//
// Read-only by construction:
//   1. The database is an in-memory PGlite created for this browser tab from the published demo dataset
//      (public/data/demo-dataset.json). Nothing is persisted: no IndexedDB, no server, no shared database.
//   2. This adapter implements only `select`. insert / update / upsert / remove always throw READ_ONLY_MESSAGE,
//      so every write path of the original repository fails before any SQL is produced.
//   3. Inside PostgreSQL the session runs as role `demo_reader` (SELECT only) in read-only transactions.
//   4. No Supabase client and no credentials exist in this build (scripts/check-bundle.mjs fails the build otherwise).
import { PGlite } from '@electric-sql/pglite';
import schemaSql from '../../../upstream/supabase/migrations/0001_schema.sql?raw';
import type { DbAdapter, SelectOpts } from '../../../upstream/src/db/adapter';
import { PgliteSql, ident } from './pgliteSql';
import { checkDataset, type DemoDataset } from '../dataset';
import { READ_ONLY_MESSAGE } from '../readOnly';

export type { DbAdapter, SelectOpts };

// the original exports these; in the Demo Edition there is never a hosted database
export const SUPABASE_URL = '';
export const SUPABASE_KEY = '';
export const DB_MODE = 'local' as 'local' | 'supabase';
export async function getSupabase(): Promise<never> { throw new Error(READ_ONLY_MESSAGE); }

export class ReadOnlyError extends Error {
  constructor() { super(READ_ONLY_MESSAGE); this.name = 'ReadOnlyError'; }
}

/** Grants used once the dataset is loaded: the session continues as a SELECT-only role in read-only transactions. */
export const LOCK_SQL = `
create role demo_reader nologin;
grant usage on schema public to demo_reader;
grant select on all tables in schema public to demo_reader;
set role demo_reader;
set session characteristics as transaction read only;`;

/** Fills a fresh in-memory database from the dataset (as the owner), then locks it. Exported for the tests. */
export async function openDemoDatabase(data: DemoDataset): Promise<PGlite> {
  checkDataset(data);
  const db = new PGlite();   // in memory: discarded when the tab is closed or reloaded
  await db.waitReady;
  await db.exec(schemaSql);
  const sql = new PgliteSql(db);
  await db.exec('set session_replication_role = replica');   // rows arrive in any table order; relations are checked below
  for (const [table, rows] of Object.entries(data.tables)) {
    await db.exec(`delete from ${ident(table)}`);   // the dataset defines the full content, seed tables included
    if (rows.length) await sql.insert(table, rows);
  }
  await db.exec('set session_replication_role = origin');
  const wells = (await db.query<{ n: number }>('select count(*)::int as n from wells')).rows[0].n;
  if (wells !== data.manifest.wells.length) throw new Error(`Demo dataset: ${wells} wells loaded, ${data.manifest.wells.length} expected.`);
  await db.exec(LOCK_SQL);
  return db;
}

const COLUMNS = /^\s*(\*|[a-z_][a-z0-9_]*(\s*,\s*[a-z_][a-z0-9_]*)*)\s*$/;

export class ReadOnlyAdapter implements DbAdapter {
  mode = 'local' as const;
  private sql: PgliteSql | null = null;
  constructor(private source: () => Promise<DemoDataset> = fetchDataset) {}
  async init() { this.sql = new PgliteSql(await openDemoDatabase(await this.source())); }
  select<T>(table: string, o: SelectOpts = {}): Promise<T[]> {
    if (o.columns != null && !COLUMNS.test(o.columns)) return Promise.reject(new Error(`Invalid column list: ${o.columns}`));
    return this.sql!.select<T>(table, o);
  }
  async insert(): Promise<void> { throw new ReadOnlyError(); }
  async update(): Promise<void> { throw new ReadOnlyError(); }
  async upsert(): Promise<void> { throw new ReadOnlyError(); }
  async remove(): Promise<void> { throw new ReadOnlyError(); }
}

export async function fetchDataset(): Promise<DemoDataset> {
  const url = `${import.meta.env.BASE_URL}data/demo-dataset.json`;
  const res = await fetch(url, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`The demo dataset could not be loaded (${res.status} ${url}). Build it with "npm run build-dataset".`);
  return res.json();
}

export function createAdapter(): DbAdapter { return new ReadOnlyAdapter(); }
