// Copies the ORIGINAL application's source code into ./upstream, byte for byte, and records a SHA-256 manifest.
// The original project is only READ here - nothing in it is created, changed or deleted.
//
//   node scripts/sync-upstream.mjs [path-to-original]      copy + write upstream/UPSTREAM.json
//   node scripts/sync-upstream.mjs --check                 verify ./upstream still matches its manifest (no hand edits)
//
// The Demo Edition never edits files under ./upstream. Demo-specific behaviour lives in ./demo and replaces a small,
// listed set of upstream modules at build time (see vite.config.ts → DEMO_OVERRIDES).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(import.meta.url), '../..');
const UP = join(ROOT, 'upstream');
const MANIFEST = join(UP, 'UPSTREAM.json');
// what is taken from the original: the application source and the database schema migrations it embeds
const PARTS = ['src', 'supabase/migrations'];

const sha = f => createHash('sha256').update(readFileSync(f)).digest('hex');
const walk = d => readdirSync(d).flatMap(n => { const p = join(d, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
const hashTree = base => Object.fromEntries(PARTS.flatMap(p => (existsSync(join(base, p)) ? walk(join(base, p)) : []))
  .map(f => [relative(base, f).split(sep).join('/'), sha(f)]).sort(([a], [b]) => (a < b ? -1 : 1)));

if (process.argv.includes('--check')) {
  const m = JSON.parse(readFileSync(MANIFEST, 'utf8'));
  const now = hashTree(UP);
  const bad = [...new Set([...Object.keys(m.files), ...Object.keys(now)])].filter(k => m.files[k] !== now[k]);
  if (bad.length) { console.error(`upstream/ differs from its manifest in ${bad.length} file(s):\n  ${bad.join('\n  ')}`); process.exit(1); }
  console.log(`upstream/ matches its manifest: ${Object.keys(now).length} files from ${m.source.commit.slice(0, 7)}${m.source.dirty ? ' + uncommitted changes' : ''}.`);
  process.exit(0);
}

const SRC = resolve(process.argv[2] ?? join(ROOT, '..', 'app project'));
if (!existsSync(join(SRC, 'src', 'main.tsx'))) { console.error(`Not the original application: ${SRC}`); process.exit(1); }
const git = (...a) => { try { return execFileSync('git', ['-C', SRC, ...a], { encoding: 'utf8' }).trim(); } catch { return null; } };

rmSync(UP, { recursive: true, force: true });
for (const p of PARTS) { mkdirSync(join(UP, p, '..'), { recursive: true }); cpSync(join(SRC, p), join(UP, p), { recursive: true }); }
const files = hashTree(UP);
const original = hashTree(SRC);
const diff = Object.keys(original).filter(k => original[k] !== files[k]);
if (diff.length) { console.error(`Copy mismatch: ${diff.join(', ')}`); process.exit(1); }
writeFileSync(MANIFEST, JSON.stringify({
  note: 'Verbatim copy of the original application. Do not edit: re-run `npm run sync-upstream` to update it.',
  source: { commit: git('rev-parse', 'HEAD') ?? 'unknown', dirty: !!git('status', '--porcelain', '--', ...PARTS), syncedAt: new Date().toISOString() },
  files,
}, null, 2) + '\n');
console.log(`Copied ${Object.keys(files).length} files from the original application (read-only) into upstream/.`);
