// Validates public/data/demo-dataset.json against the ORIGINAL report files, cell by cell, without using the
// application's reader: the worksheets are read here directly with SheetJS and compared with the stored rows.
// The report files are not part of this project; point DEMO_SOURCE_DIR at the folder holding them
// (e.g. DEMO_SOURCE_DIR="C:/path/to/data" npm test). Without it these checks are skipped.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as XLSX from 'xlsx';
import { describe, expect, it } from 'vitest';
import type { DemoDataset } from '../demo/src/dataset';

const DIR = process.env.DEMO_SOURCE_DIR ?? '';
const DATA = 'public/data/demo-dataset.json';
const ds: DemoDataset | null = existsSync(DATA) ? JSON.parse(readFileSync(DATA, 'utf8')) : null;
const ready = !!ds && !!DIR && ds.manifest.wells.every(w => existsSync(join(DIR, w.source.file)));

const FT = 3.280839895;
const BAGHDAD_OFFSET_H = 3;   // Asia/Baghdad has no daylight saving time: UTC+3 all year
/** "8/9/2025 6:00:00 PM" (rig local time, month-first as the whole column is) -> UTC ISO string */
function cellTimeToUtc(s: string): string {
  const m = /^(\d{1,2})\/(\d{1,2})\/(\d{4}) (\d{1,2}):(\d{2}):(\d{2}) (AM|PM)$/.exec(s.trim());
  if (!m) throw new Error(`Unexpected date cell: ${s}`);
  const h = (Number(m[4]) % 12) + (m[7] === 'PM' ? 12 : 0);
  return new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], h - BAGHDAD_OFFSET_H, +m[5], +m[6])).toISOString();
}

describe.skipIf(!ready)('demo dataset matches the supplied report files', () => {
  const d = ds!;
  const rowsOf = (table: string, wellId: string) => d.tables[table].filter(r => r.well_id === wellId) as any[];

  it('contains exactly the two supplied wells and nothing else', () => {
    expect(d.tables.wells.map(w => w.name).sort()).toEqual(d.manifest.wells.map(w => w.name).sort());
    expect(d.tables.wells).toHaveLength(2);
    const ids = new Set(d.tables.wells.map(w => w.id));
    for (const [t, rows] of Object.entries(d.tables)) for (const r of rows) if ('well_id' in r) expect(ids.has(r.well_id), t).toBe(true);
  });

  for (const w of ds?.manifest.wells ?? []) describe(w.name, () => {
    const path = join(DIR, w.source.file);
    const book = ready ? XLSX.read(readFileSync(path)) : null;
    const sheet = book?.SheetNames[0] ?? '';
    const rows = book ? XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[sheet], { header: 1, raw: true, defval: null, blankrows: false }) : [];
    const head = (rows[0] ?? []) as string[];
    const col = (name: string) => head.indexOf(name);
    const data = rows.slice(1) as any[][];
    const ops = rowsOf('operations', w.id).sort((a, b) => a.seq - b.seq);

    it('is built from this exact file (SHA-256) and the well name written in it', () => {
      expect(createHash('sha256').update(readFileSync(path)).digest('hex')).toBe(w.source.sha256);
      expect(new Set(data.map(r => r[col('Well')]))).toEqual(new Set([w.name]));
    });
    it('has one operation per report row, with the row\'s times converted from Baghdad time to UTC', () => {
      expect(ops).toHaveLength(data.length);
      data.forEach((r, i) => {
        expect(ops[i].start_at, `row ${i + 2} start`).toBe(cellTimeToUtc(r[col('Start_Date')]));
        expect(ops[i].end_at, `row ${i + 2} end`).toBe(cellTimeToUtc(r[col('End_Date')]));
        expect(ops[i].duration_h, `row ${i + 2} duration`).toBeCloseTo(r[col('Duration (h)')], 6);
      });
    });
    it('keeps every row\'s depth interval (ft, from the metre columns) and hole size', () => {
      data.forEach((r, i) => {
        expect(ops[i].start_md_ft, `row ${i + 2} top`).toBeCloseTo(r[col('Top Depth (m)')] * FT, 0);
        expect(ops[i].end_md_ft, `row ${i + 2} bottom`).toBeCloseTo(r[col('Bottom Depth (m)')] * FT, 0);
        expect(ops[i].hole_size_in, `row ${i + 2} section`).toBe(Number(r[col('Borehole Section')]));
      });
    });
    it('marks exactly the "Non Productive" rows as NPT', () => {
      data.forEach((r, i) => expect(ops[i].is_npt, `row ${i + 2}`).toBe(r[col('Time_Classification')] !== 'Productive'));
    });
    it('has hole sections only for the borehole sections written in the report', () => {
      const report = [...new Set(data.map(r => Number(r[col('Borehole Section')])))].sort();
      expect([...new Set(rowsOf('hole_sections', w.id).map(s => s.hole_size_in))].sort()).toEqual(report);
      expect([...new Set(rowsOf('drilling_records', w.id).map(r => r.hole_size_in).filter(x => x != null))].sort()).toEqual(report);
    });
    it('reaches the deepest depth of the report and no deeper', () => {
      const deepest = Math.max(...data.map(r => r[col('Bottom Depth (m)')])) * FT;
      const recs = rowsOf('drilling_records', w.id);
      expect(Math.max(...recs.map(r => r.hole_depth_ft ?? r.md_ft ?? 0))).toBeCloseTo(deepest, 0);
      const first = cellTimeToUtc(data[0][col('Start_Date')]), last = cellTimeToUtc(data[data.length - 1][col('End_Date')]);
      for (const r of recs) { expect(r.ts >= first && r.ts <= last).toBe(true); }
    });
    it('links every problem and every value read inside a cell to a report cell that contains its text', () => {
      // a reference is one cell ("…!Q12") or a run of rows ("…!Q65:Q77", an event spanning several report entries)
      const cellText = (ref: string) => {
        const a = /!([A-Z]+)(\d+)(?::[A-Z]+(\d+))?$/.exec(ref.trim());
        if (!a) return '';
        const out: string[] = [];
        for (let r = Number(a[2]); r <= Number(a[3] ?? a[2]); r++) { const c = book!.Sheets[sheet][`${a[1]}${r}`]; if (c) out.push(String(c.v)); }
        return out.join('\n');
      };
      // the reader writes typographic quote marks (´ ’ ‘ ′ ″ “ ”) as plain ASCII quotes
      const norm = (s: string) => s.replace(/[´’‘′`]/g, "'").replace(/[″“”]/g, '"').replace(/\s+/g, ' ').trim();
      for (const p of rowsOf('drilling_problems', w.id)) {
        const refs = String(p.source_ref).split(';').map(s => s.trim()).filter(Boolean);
        expect(refs.length, p.problem_code).toBeGreaterThan(0);
        // an event spanning several entries stores each entry's text, separated by "---" (a run of rows) or " | "
        // (separate cells): every part must be the text of a cited cell
        const cited = refs.map(cellText).map(norm).join(' ');
        for (const part of String(p.source_text).split(/\n---\n| \| /).map(norm).filter(Boolean))
          expect(cited.includes(part), `${p.problem_code} ${p.source_ref}: "${part.slice(0, 60)}"`).toBe(true);
      }
      for (const x of rowsOf('extracted_parameters', w.id)) expect(norm(cellText(x.source_ref)).includes(norm(x.original_text)), x.source_ref).toBe(true);
    });
    it('every problem is "suspected" (as imported; no engineer has confirmed anything in the demo)', () => {
      expect(new Set(rowsOf('drilling_problems', w.id).map(p => p.status))).toEqual(new Set(['suspected']));
    });
  });
});
