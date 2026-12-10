// Fails the build if the published website could reach anything but its own read-only dataset:
// the original writable database, Supabase, credentials, or a dataset that is not exactly the two demo wells.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const DIST = join(ROOT, 'dist');
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const js = walk(DIST).filter(f => /\.(js|html|css)$/.test(f)).map(f => [f, readFileSync(f, 'utf8')]);

const forbidden = [
  ['idb://drilling-dashboard', 'the original application\'s browser database'],
  ['supabase.co', 'a Supabase URL'],
  ['@supabase/', 'the Supabase client'],
  ['VITE_SUPABASE', 'Supabase environment variables'],
  ['sk-ant-', 'an API key'],
  ['ANTHROPIC_API_KEY', 'an API key name'],
  ['service_role', 'a Supabase service key'],
];
const problems = [];
for (const [needle, what] of forbidden) for (const [f, text] of js) if (text.includes(needle)) problems.push(`${what} ("${needle}") in ${f.slice(ROOT.length + 1)}`);
if (!js.some(([, t]) => t.includes('Read-Only Demo'))) problems.push('the read-only demo adapter is not in the bundle');

const data = JSON.parse(readFileSync(join(DIST, 'data', 'demo-dataset.json'), 'utf8'));
if (data.tables.wells.length !== 2) problems.push(`the dataset holds ${data.tables.wells.length} wells, not 2`);
for (const t of ['users', 'local_credentials', 'activity_log']) if (data.tables[t]?.length) problems.push(`the dataset contains ${t}`);

if (problems.length) { console.error('Bundle check FAILED:\n  ' + problems.join('\n  ')); process.exit(1); }
console.log(`Bundle check passed: ${js.length} files, read-only adapter present, no original database / Supabase / credentials, dataset = ${data.tables.wells.map(w => w.name).join(' + ')}.`);
