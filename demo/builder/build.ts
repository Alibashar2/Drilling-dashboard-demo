// Builds the Demo Edition dataset from the supplied well reports with the ORIGINAL import pipeline.
//
// importReport() performs, in the same order and with the same functions, what the original "Add New Well" page
// does when an engineer selects a report file, keeps the automatic reader's result and presses Save
// (upstream/src/pages/AddWell.tsx: onFile + submit, automatic mode). The well fields are filled the way that page
// fills them from the report; where the report has no value the page's default is kept and recorded in the manifest.
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { basename } from 'node:path';
import * as repo from '../../upstream/src/db/repo';
import { readWorkbookFile } from '../../upstream/src/import/connectors';
import { extractWorkbook, type Extraction } from '../../upstream/src/import/smart/engine';
import { extractionToUtc } from '../../upstream/src/import/reportTime';
import { paramSnapshot } from '../../upstream/src/lib/kpi';
import { localDay, mToFt } from '../../upstream/src/lib/units';
import { WELL_TYPES, type User, type Well, type WellStatus } from '../../upstream/src/lib/types';
import { builderDb } from './builderAdapter';
import { DATASET_FORMAT, PRIVATE_TABLES, checkDataset, type DemoDataset, type SourceFile } from '../src/dataset';

const BUILDER: User = { id: '00000000-0000-4000-8000-0000000000b1', email: 'dataset-builder@demo', full_name: 'Demo dataset builder', role: 'engineer' };

export interface ImportLog { file: string; well: Well; defaults: string[]; extraction: { records: number; operations: number; problems: number; issues: { severity: string; message: string }[]; wellInfo: Record<string, unknown> } }

async function importReport(path: string): Promise<{ log: ImportLog; source: SourceFile }> {
  const buf = await readFile(path);
  const file = new File([buf], basename(path));
  // ---- AddWell.onFile
  const wb = await readWorkbookFile(file);
  const known = { learned: await repo.getLearnedTerms(), formations: (await repo.listFormations()).map(f => f.name) };
  const smartOpts = (unit: 'ft' | 'm') => ({ depthUnit: unit, dateOrder: 'auto' as const, learned: known.learned ?? {}, overrides: {}, acceptNpt: [], fallbackDate: null, knownFormations: known.formations ?? [], corrections: {} });
  const first = extractWorkbook(wb.smart, smartOpts('ft'));
  const info = first.wellInfo;
  const metric = first.sheets.some(s => s.tables.some(t => t.columns.some(c => c.unit === 'm' && /depth/i.test(c.concept ?? ''))));
  const unit: 'ft' | 'm' = metric ? 'm' : 'ft';
  const s = (k: string) => (info[k] ? String(info[k].value) : '');
  const w = {
    name: s('well_name'), well_code: s('well_id') || s('well_name').replace(/\s*\(.*\)\s*/g, '').trim(), field: s('field'), location: s('location'),
    spud_date: s('spud_date'), planned_completion_date: '', hole_size: s('hole_size'),
    target: typeof info.target_depth?.value === 'number' ? String(Math.round(unit === 'm' ? (info.target_depth.value as number) / 3.280839895 : (info.target_depth.value as number))) : '',
    well_type: WELL_TYPES[0], status: 'completed' as WellStatus, unit, notes: '',
  };
  const defaults = [`Well type: "${w.well_type}" (Add New Well default - the report does not state it)`, `Status: "${w.status}" (Add New Well default)`];
  // the report's clock times (rig local time, Asia/Baghdad) become UTC instants here, once
  const smart: Extraction = extractionToUtc(extractWorkbook(wb.smart, smartOpts(unit)));
  const allRecords = smart.records, stations = smart.stations;
  const errors = smart.issues.filter(i => i.severity === 'error');

  // ---- AddWell.submit (automatic mode)
  if (!w.name.trim() || !w.well_code.trim()) throw new Error(`${file.name}: the report does not give a well name.`);
  if (errors.length) throw new Error(`${file.name}: ${errors[0].message}`);
  if (wb.hash && (await repo.findBatchByHash(wb.hash))) throw new Error(`${file.name}: this file was already imported.`);
  const num = (x: string) => (x.trim() === '' || isNaN(Number(x)) ? null : Number(x));
  const target = num(w.target);
  const well = await repo.createWell({
    well_code: w.well_code, name: w.name.trim(), field: w.field || null, location: w.location || null, well_type: w.well_type, status: w.status,
    spud_date: w.spud_date || null, planned_completion_date: w.planned_completion_date || null,
    completion_date: w.status === 'completed' && allRecords.length ? localDay(allRecords[allRecords.length - 1].ts) : null,
    target_depth_ft: target == null ? null : w.unit === 'm' ? mToFt(target) : target, hole_size_in: num(w.hole_size),
    source_depth_unit: w.unit, is_demo: false, notes: w.notes || null,
  });
  if (allRecords.length) {
    const batch = await repo.createImportBatch(well.id, wb.kind, wb.fileName, allRecords.length,
      { engine: 'intelligent-reader', recordMode: smart.recordMode, overrides: {}, acceptNpt: [], sheets: smart.sheets },
      { parameters: smart.params, issues: smart.issues, unresolved: smart.unresolved, unclassified: smart.unclassified.slice(0, 500), wellInfo: smart.wellInfo, days: smart.days.map(d => ({ date: d.date, fields: d.fields })) });
    await repo.insertRecords(well.id, allRecords, batch);
    if (wb.hash) await repo.setBatchHash(batch, wb.hash);
    if (smart.operations.length) await repo.insertEquipment(well.id, batch, smart);
    if (smart.cellParams.length) await repo.insertExtractedParameters(well.id, batch, smart.cellParams);
  }
  if (stations.length) await repo.insertSurvey(well.id, stations);
  if (allRecords.length) await repo.rebuildDerived(well);
  // problems found by the intelligent reader: always "suspected", each linked to its worksheet cell and original text
  const cats = await repo.listCategories();
  const depthAt = (ts: string | null) => { if (!ts) return null; let d: number | null = null; for (const r of allRecords) { if (r.ts > ts) break; d = r.hole_depth_ft ?? r.md_ft ?? d; } return d; };
  const saved = allRecords.length ? await repo.getRecords(well.id) : [];
  const paramsAt = (ts: string | null) => { if (!ts || !saved.length) return null; const t0 = Date.parse(ts); let i = -1; for (let k = 0; k < saved.length && saved[k].t <= t0; k++) i = k; return i < 0 ? null : paramSnapshot(saved, i); };
  for (const p of smart.problems) {
    const md = p.md ?? depthAt(p.ts);
    const obs = paramsAt(p.ts);
    const sp = await repo.saveProblem({
      well_id: well.id, category_id: (cats.find(c => c.code === p.category) ?? cats.find(c => c.code === 'OTHER')!).id, occurred_at: p.ts, md_top_ft: md ?? 0, md_bottom_ft: p.mdBottom,
      formation_name: p.formation, hole_size_in: p.holeSize ?? well.hole_size_in, description: `${p.label}: ${p.description}`, npt_hours: p.nptHours, severity: p.severity, status: 'suspected', source: 'import',
      observed_params: obs && Object.keys(obs).length ? obs : null,
      notes: `Extracted automatically (confidence ${Math.round(p.confidence * 100)}%). NPT basis: ${p.nptBasis}.${p.md == null ? (md == null ? ' Depth is not reported in the source (stored as 0).' : ' Depth taken from the hole depth at the time of the event (inferred).') : ''}`,
      source_ref: p.src, source_text: p.sourceText, extraction: { confidence: p.confidence, reportedHours: p.reportedHours, nptBasis: p.nptBasis, depthReported: p.md != null },
    }, well);
    for (const a of p.actions) await repo.addAction(sp.id, a, 'Extracted from the report');
  }
  return {
    source: { file: file.name, sha256: createHash('sha256').update(buf).digest('hex'), bytes: buf.length, sheets: wb.sheets.map(x => x.name) },
    log: { file: file.name, well, defaults, extraction: { records: allRecords.length, operations: smart.operations.length, problems: smart.problems.length, issues: smart.issues.map(i => ({ severity: i.severity, message: i.message })), wellInfo: Object.fromEntries(Object.entries(smart.wellInfo).map(([k, v]) => [k, (v as { value: unknown }).value])) } },
  };
}

/** Imports the reports into a fresh in-memory database and returns the publishable dataset (no accounts, no per-user state). */
export async function buildDataset(paths: string[], upstreamCommit: string): Promise<{ dataset: DemoDataset; logs: ImportLog[] }> {
  await repo.initDb();
  const db = builderDb()!;
  await db.insert('users', [BUILDER]);
  repo.setCurrentUser(BUILDER);
  const done: { log: ImportLog; source: SourceFile }[] = [];
  for (const p of paths) done.push(await importReport(p));

  const tables = (await db.pg.query<{ t: string }>(`select table_name as t from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE' order by table_name`)).rows.map(r => r.t);
  const out: DemoDataset['tables'] = {};
  for (const t of tables) {
    if (PRIVATE_TABLES.includes(t)) continue;
    const rows = await db.select<Record<string, unknown>>(t);
    // who ran the import is not published
    for (const r of rows) for (const k of ['created_by', 'confirmed_by', 'reviewed_by']) if (k in r) r[k] = null;
    out[t] = rows;
  }
  const dataset: DemoDataset = {
    format: DATASET_FORMAT, version: 1,
    manifest: {
      builtAt: new Date().toISOString(), upstreamCommit,
      wells: done.map(d => ({ id: d.log.well.id, name: d.log.well.name, source: d.source })),
      counts: Object.fromEntries(Object.entries(out).map(([t, r]) => [t, r.length])),
    },
    tables: out,
  };
  checkDataset(dataset);
  return { dataset, logs: done.map(d => d.log) };
}
