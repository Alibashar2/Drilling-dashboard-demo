// The published demo dataset: the rows of the demo database, produced by scripts/build-dataset.mjs from the two
// supplied well reports with the original application's import pipeline. Nothing in it is typed in by hand.
export const DATASET_FORMAT = 'drilling-dashboard-demo-dataset';
export const DEMO_WELL_COUNT = 2;

export interface SourceFile { file: string; sha256: string; bytes: number; sheets: string[] }
export interface DemoDataset {
  format: typeof DATASET_FORMAT;
  version: 1;
  manifest: {
    builtAt: string;
    upstreamCommit: string;
    wells: { id: string; name: string; source: SourceFile }[];
    counts: Record<string, number>;
  };
  tables: Record<string, Record<string, unknown>[]>;
}

/** Tables never published: accounts, credentials, per-user state and the activity log. */
export const PRIVATE_TABLES = ['users', 'local_credentials', 'activity_log', 'simulation_sessions', 'historical_alerts', 'simulation_events', 'offset_comparisons', 'term_dictionary', 'app_settings'];

/** Structural checks run before anything is loaded: exactly the two demo wells, nothing outside them, no private tables. */
export function checkDataset(d: DemoDataset) {
  if (d?.format !== DATASET_FORMAT || d.version !== 1) throw new Error('Not a Demo Edition dataset.');
  const wells = d.tables.wells ?? [];
  if (wells.length !== DEMO_WELL_COUNT || d.manifest.wells.length !== DEMO_WELL_COUNT)
    throw new Error(`The demo dataset must contain exactly ${DEMO_WELL_COUNT} wells (found ${wells.length}).`);
  const ids = new Set(wells.map(w => String(w.id)));
  if (!d.manifest.wells.every(w => ids.has(w.id))) throw new Error('Demo dataset manifest and wells do not match.');
  for (const t of PRIVATE_TABLES) if (d.tables[t]?.length) throw new Error(`The demo dataset must not contain ${t}.`);
  for (const [t, rows] of Object.entries(d.tables)) for (const r of rows)
    if ('well_id' in r && r.well_id != null && !ids.has(String(r.well_id))) throw new Error(`Table ${t} references a well outside the demo dataset.`);
}
