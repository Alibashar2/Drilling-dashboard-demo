// The Demo Edition must stay read-only even when the user interface is bypassed.
// These tests drive the ORIGINAL repository (upstream/src/db/repo.ts) with the demo adapter swapped in by
// vite.config.ts, exactly as the website runs, and then attack the database session directly.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { PGlite } from '@electric-sql/pglite';
import * as repo from '../upstream/src/db/repo';
import * as auth from '../upstream/src/db/auth';
import { canonResolver } from '../upstream/src/db/repo';
import { openDemoDatabase, ReadOnlyAdapter } from '../demo/src/db/readOnlyAdapter';
import { PUBLIC_VISITOR } from '../demo/src/db/publicAuth';
import { checkDataset, type DemoDataset } from '../demo/src/dataset';
import { READ_ONLY_MESSAGE } from '../demo/src/readOnly';
import { applyPatches } from '../demo/patches';
import type { User } from '../upstream/src/lib/types';

const FILE = 'public/data/demo-dataset.json';
const has = existsSync(FILE);
const load = (): DemoDataset => JSON.parse(readFileSync(FILE, 'utf8'));

describe('Demo Edition build wiring', () => {
  it('the original auth module is replaced by public access (one read-only Viewer, no sign-up)', async () => {
    expect(await auth.currentSession()).toEqual(PUBLIC_VISITOR);
    expect(PUBLIC_VISITOR.role).toBe('viewer');
    expect(await auth.needsSetup()).toBe(false);
    await expect(auth.signUp('a@b.c', '12345678', 'x')).rejects.toThrow(READ_ONLY_MESSAGE);
    await expect(auth.adminCreateUser({ ...PUBLIC_VISITOR, role: 'admin' }, 'a@b.c', '12345678', 'x', 'admin')).rejects.toThrow(READ_ONLY_MESSAGE);
  });
  it('the SQL of the read path is the original LocalAdapter code, unchanged', () => {
    const body = (src: string, from: RegExp, to: RegExp) => { const s = src.slice(src.search(from)); return s.slice(0, s.search(to)).replace(/\s+/g, ' ').trim(); };
    const original = body(readFileSync('upstream/src/db/adapter.ts', 'utf8'), /  private norm<T>/, /\n}\n/);
    const demo = body(readFileSync('demo/src/db/pgliteSql.ts', 'utf8'), /  private norm<T>/, /  \/\/ --- end: identical/);
    expect(demo).toBe(original);
  });
  it('the Home page is built without the Platform catalog card (and nothing else of the page is removed)', () => {
    const original = readFileSync('upstream/src/pages/Home.tsx', 'utf8');
    const built = applyPatches('upstream/src/pages/Home.tsx', original);
    expect(original).toContain('Download catalog');
    expect(built).not.toContain('Download catalog');
    expect(built).not.toContain('Platform catalog (PDF)');
    expect(built).toContain('Open drilling simulation');
    expect(original.split('\n').length - built.split('\n').length).toBe(13);
  });
  it('upstream/ is still a byte-for-byte copy of the original application (no hand edits)', () => {
    expect(() => execFileSync('node', ['scripts/sync-upstream.mjs', '--check'], { encoding: 'utf8' })).not.toThrow();
  });
});

describe('dataset guard', () => {
  const base = (): DemoDataset => ({ format: 'drilling-dashboard-demo-dataset', version: 1,
    manifest: { builtAt: '', upstreamCommit: '', counts: {}, wells: [{ id: 'a', name: 'A', source: { file: '', sha256: '', bytes: 0, sheets: [] } }, { id: 'b', name: 'B', source: { file: '', sha256: '', bytes: 0, sheets: [] } }] },
    tables: { wells: [{ id: 'a' }, { id: 'b' }] } });
  it('accepts exactly two wells', () => expect(() => checkDataset(base())).not.toThrow());
  it('refuses a third well', () => { const d = base(); d.tables.wells.push({ id: 'c' }); expect(() => checkDataset(d)).toThrow(/exactly 2 wells/); });
  it('refuses rows of a well outside the dataset', () => { const d = base(); d.tables.drilling_records = [{ well_id: 'zzz' }]; expect(() => checkDataset(d)).toThrow(/outside/); });
  it('refuses accounts or credentials', () => { const d = base(); d.tables.users = [{ id: 'u' }]; expect(() => checkDataset(d)).toThrow(/users/); });
});

describe.skipIf(!has)('read-only at every layer', () => {
  let pg: PGlite;
  beforeAll(async () => {
    // the website fetches the dataset; here the same file is served from disk
    vi.stubGlobal('fetch', async () => new Response(readFileSync(FILE)));
    await repo.initDb();
    repo.setCurrentUser(PUBLIC_VISITOR);
    pg = await openDemoDatabase(load());
  });
  afterAll(() => vi.unstubAllGlobals());

  it('reads work: exactly the two demonstration wells', async () => {
    expect((await repo.listWells()).map(w => w.name).sort()).toEqual(load().manifest.wells.map(w => w.name).sort());
    expect((await repo.listProblems()).length).toBe(load().tables.drilling_problems.length);
    expect(typeof canonResolver([])).toBe('function');
  });

  it('every write of the original repository is refused for the visitor (role check)', async () => {
    const w = (await repo.listWells())[0];
    const attempts: [string, () => Promise<unknown>][] = [
      ['createWell', () => repo.createWell({ ...w, well_code: 'NEW', name: 'NEW' } as any)],
      ['updateWell', () => repo.updateWell(w.id, { name: 'changed' } as any)],
      ['deleteWell', () => repo.deleteWell(w)],
      ['saveProblem', () => repo.saveProblem({ well_id: w.id, description: 'x' } as any, w)],
      ['setSetting', () => repo.setSetting('well_order', { ranks: {} })],
    ];
    for (const [name, f] of attempts) await expect(f(), name).rejects.toThrow();
  });

  it('even an administrator session (UI bypassed) cannot write: the adapter refuses every write', async () => {
    const admin: User = { ...PUBLIC_VISITOR, role: 'admin' };
    repo.setCurrentUser(admin);
    try {
      const w = (await repo.listWells())[0];
      const cat = (await repo.listCategories())[0];
      const p = (await repo.listProblems())[0];
      const attempts: [string, () => Promise<unknown>][] = [
        ['createWell', () => repo.createWell({ ...w, well_code: 'NEW-1', name: 'NEW-1' } as any)],
        ['updateWell', () => repo.updateWell(w.id, { name: 'changed' } as any)],
        ['deleteWell', () => repo.deleteWell(w)],
        ['saveProblem', () => repo.saveProblem({ well_id: w.id, category_id: cat.id, occurred_at: new Date().toISOString(), md_top_ft: 1, description: 'x', status: 'confirmed' } as any, w)],
        ['deleteProblem', () => repo.deleteProblem(p)],
        ['addAction', () => repo.addAction(p.id, 'x', 'y')],
        ['setSetting', () => repo.setSetting('alert_config', {})],
        ['saveSimSession', () => repo.saveSimSession({ well_id: w.id, playhead_ts: null, speed: 1 })],
        ['setUserRole', () => repo.setUserRole(admin.id, 'admin')],
      ];
      for (const [name, f] of attempts) await expect(f(), name).rejects.toThrow(READ_ONLY_MESSAGE);
      expect((await repo.listWells()).map(x => x.name)).toEqual((await repo.listWells()).map(x => x.name));
      expect((await repo.getWell(w.id))?.name).toBe(w.name);
      expect((await repo.listProblems()).length).toBe(load().tables.drilling_problems.length);
    } finally { repo.setCurrentUser(PUBLIC_VISITOR); }
  });

  it('the adapter refuses raw writes and SQL in the column list', async () => {
    const a = new ReadOnlyAdapter(async () => load());
    await a.init();
    await expect(a.insert()).rejects.toThrow(READ_ONLY_MESSAGE);
    await expect(a.update()).rejects.toThrow(READ_ONLY_MESSAGE);
    await expect(a.upsert()).rejects.toThrow(READ_ONLY_MESSAGE);
    await expect(a.remove()).rejects.toThrow(READ_ONLY_MESSAGE);
    await expect(a.select('wells', { columns: 'id; delete from wells' })).rejects.toThrow(/Invalid column list/);
    await expect(a.select('wells', { columns: 'id, name' })).resolves.toHaveLength(2);
  });

  it('inside PostgreSQL the session is a SELECT-only role in read-only transactions', async () => {
    const who = (await pg.query<{ u: string; ro: string }>(`select current_user as u, current_setting('transaction_read_only') as ro`)).rows[0];
    expect(who).toEqual({ u: 'demo_reader', ro: 'on' });
    for (const sql of [`insert into wells (well_code, name) values ('X', 'X')`, `update wells set name = 'X'`, `delete from drilling_problems`, `create table hack (x int)`, `drop table wells`, `truncate drilling_records`])
      await expect(pg.exec(sql), sql).rejects.toThrow();
    expect((await pg.query('select count(*)::int as n from wells')).rows[0]).toEqual({ n: 2 });
  });
});
