// Builds public/data/demo-dataset.json from exactly two well report files, using the original import pipeline.
//
//   npm run build-dataset -- <report-1.xlsx> <report-2.xlsx>
//
// The report files are only read. The database used here is in memory and is discarded when the script ends.
// A human-readable import log is written to build-output/import-log.json (git-ignored).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const files = process.argv.slice(2).map(f => resolve(f));
if (files.length !== 2) { console.error('Give exactly two report files: npm run build-dataset -- <well-1.xlsx> <well-2.xlsx>'); process.exit(1); }

process.env.DEMO_TARGET = 'builder';   // vite.config.ts → the writable in-memory builder database instead of the read-only one
const { createServer } = await import('vite');
const server = await createServer({ root: ROOT, configFile: resolve(ROOT, 'vite.config.ts'), logLevel: 'error', server: { middlewareMode: true, hmr: false }, appType: 'custom' });
try {
  const { buildDataset } = await server.ssrLoadModule('/demo/builder/build.ts');
  const upstream = JSON.parse(readFileSync(resolve(ROOT, 'upstream/UPSTREAM.json'), 'utf8'));
  const { dataset, logs } = await buildDataset(files, `${upstream.source.commit}${upstream.source.dirty ? '+uncommitted' : ''}`);
  mkdirSync(resolve(ROOT, 'public/data'), { recursive: true });
  writeFileSync(resolve(ROOT, 'public/data/demo-dataset.json'), JSON.stringify(dataset));
  mkdirSync(resolve(ROOT, 'build-output'), { recursive: true });
  writeFileSync(resolve(ROOT, 'build-output/import-log.json'), JSON.stringify(logs, null, 2));
  for (const l of logs) console.log(`${l.file}: well "${l.well.name}" - ${l.extraction.records} records, ${l.extraction.operations} operations, ${l.extraction.problems} problems, ${l.extraction.issues.length} reader notes`);
  console.log('Rows per table:', JSON.stringify(dataset.manifest.counts));
  console.log('Written public/data/demo-dataset.json');
} finally {
  await server.close();
}
