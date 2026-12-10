// Dataset BUILDER replacement for upstream/src/db/adapter.ts - used only by scripts/build-dataset.mjs (Node), never
// bundled into the website. A writable, in-memory PGlite initialised exactly like the original LocalAdapter
// (schema, local-only tables, report-time migration). It exists for the duration of one build and is then discarded.
import { PGlite } from '@electric-sql/pglite';
import schemaSql from '../../upstream/supabase/migrations/0001_schema.sql?raw';
import reportTimesUtcSql from '../../upstream/supabase/migrations/0003_report_times_utc.sql?raw';
import type { DbAdapter, SelectOpts } from '../../upstream/src/db/adapter';
import { PgliteSql } from '../src/db/pgliteSql';

export type { DbAdapter, SelectOpts };
export const SUPABASE_URL = '';
export const SUPABASE_KEY = '';
export const DB_MODE = 'local' as 'local' | 'supabase';
export async function getSupabase(): Promise<never> { throw new Error('Supabase is not used by the dataset builder.'); }

const LOCAL_ONLY_SQL = `
create table if not exists local_credentials (
  user_id uuid primary key references users(id) on delete cascade,
  salt text not null,
  hash text not null
);`;

export class BuilderAdapter extends PgliteSql implements DbAdapter {
  mode = 'local' as const;
  constructor() { super(new PGlite()); }
  get pg(): PGlite { return this.db; }
  async init() {
    await this.db.waitReady;
    await this.db.exec(schemaSql);
    await this.db.exec(LOCAL_ONLY_SQL);
    await this.db.exec(reportTimesUtcSql);
  }
}

let last: BuilderAdapter | null = null;
export function createAdapter(): DbAdapter { last = new BuilderAdapter(); return last; }
export const builderDb = () => last;
