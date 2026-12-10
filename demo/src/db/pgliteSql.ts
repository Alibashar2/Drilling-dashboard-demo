// The SQL used against PGlite - the same statements as the original application's LocalAdapter
// (upstream/src/db/adapter.ts), applied to a PGlite instance handed in by the caller. The original class is not
// exported, so its body is reproduced here unchanged; test/upstreamSql.test.ts checks that both stay identical.
import type { PGlite } from '@electric-sql/pglite';
import type { SelectOpts } from '../../../upstream/src/db/adapter';

type Scalar = string | number | boolean;

export const ident = (s: string) => {
  if (!/^[a-z_][a-z0-9_]*$/.test(s)) throw new Error(`Invalid identifier: ${s}`);
  return `"${s}"`;
};
const keysOf = (rows: object[]) => [...new Set(rows.flatMap(r => Object.keys(r)))];

export class PgliteSql {
  protected db: any;
  constructor(db: PGlite) { this.db = db; }
  // --- begin: identical to upstream LocalAdapter ---
  private norm<T>(rows: any[]): T[] {
    for (const r of rows) for (const k in r) {
      const v = r[k];
      if (v instanceof Date) r[k] = v.toISOString();
      else if (typeof v === 'bigint') r[k] = Number(v);
    }
    return rows as T[];
  }
  private where(match: Record<string, Scalar>, params: unknown[], prefix = '') {
    const parts = Object.entries(match).map(([k, v]) => { params.push(v); return `${prefix}${ident(k)} = $${params.length}`; });
    return parts.length ? ` where ${parts.join(' and ')}` : '';
  }
  async select<T>(table: string, o: SelectOpts = {}): Promise<T[]> {
    const params: unknown[] = [];
    let sql = `select ${o.columns ?? '*'} from ${ident(table)}` + this.where(o.eq ?? {}, params);
    if (o.in) {
      if (!o.in[1].length) return [];
      const ph = o.in[1].map(v => { params.push(v); return `$${params.length}`; });
      sql += `${params.length > ph.length ? ' and' : ' where'} ${ident(o.in[0])} in (${ph.join(',')})`;
    }
    if (o.order?.length) sql += ' order by ' + o.order.map(([c, asc]) => `${ident(c)} ${asc === false ? 'desc' : 'asc'}`).join(', ');
    if (o.limit) sql += ` limit ${Math.floor(o.limit)}`;
    const res = await this.db.query(sql, params);
    return this.norm<T>(res.rows);
  }
  async insert(table: string, rows: object[]) {
    for (let i = 0; i < rows.length; i += 2000) {
      const chunk = rows.slice(i, i + 2000), cols = keysOf(chunk).map(ident).join(', ');
      // json_populate_recordset lets PostgreSQL do all type conversion (dates, jsonb, numbers) server-side
      await this.db.query(
        `insert into ${ident(table)} (${cols}) select ${cols} from json_populate_recordset(null::${ident(table)}, $1::text::json)`,
        [JSON.stringify(chunk)]);
    }
  }
  async upsert(table: string, rows: object[], conflict: string[]) {
    if (!rows.length) return;
    const keys = keysOf(rows), cols = keys.map(ident).join(', ');
    const set = keys.filter(k => !conflict.includes(k)).map(k => `${ident(k)} = excluded.${ident(k)}`).join(', ');
    await this.db.query(
      `insert into ${ident(table)} (${cols}) select ${cols} from json_populate_recordset(null::${ident(table)}, $1::text::json)
       on conflict (${conflict.map(ident).join(', ')}) do ${set ? `update set ${set}` : 'nothing'}`,
      [JSON.stringify(rows)]);
  }
  async update(table: string, match: Record<string, Scalar>, patch: object) {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const params: unknown[] = [JSON.stringify(patch)];
    const set = keys.map(k => `${ident(k)} = j.${ident(k)}`).join(', ');
    const where = this.where(match, params, 't.');
    if (!where) throw new Error('update requires a match');
    await this.db.query(`update ${ident(table)} as t set ${set} from json_populate_record(null::${ident(table)}, $1::text::json) as j${where}`, params);
  }
  async remove(table: string, match: Record<string, Scalar>) {
    const params: unknown[] = [];
    const where = this.where(match, params);
    if (!where) throw new Error('remove requires a match');
    await this.db.query(`delete from ${ident(table)}${where}`, params);
  }
  // --- end: identical to upstream LocalAdapter ---
}
