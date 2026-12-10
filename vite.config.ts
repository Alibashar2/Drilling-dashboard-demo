import { defineConfig } from 'vitest/config';
import type { Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { DEMO_PATCHES, applyPatches } from './demo/patches';

const ROOT = fileURLToPath(new URL('.', import.meta.url));
const at = (p: string) => resolve(ROOT, p);
const key = (p: string) => resolve(p.split('?')[0]).replace(/\\/g, '/').toLowerCase();

// The ONLY original modules the Demo Edition replaces. Every page, chart, calculation and import module is used unchanged.
//   adapter: database access → in-memory, read-only demo dataset (the builder uses a writable in-memory database instead)
//   auth:    accounts / login → one public read-only Viewer
export function demoOverrides(target: 'runtime' | 'builder' = 'runtime'): Record<string, string> {
  return {
    [at('upstream/src/db/adapter.ts')]: at(target === 'builder' ? 'demo/builder/builderAdapter.ts' : 'demo/src/db/readOnlyAdapter.ts'),
    [at('upstream/src/db/auth.ts')]: at('demo/src/db/publicAuth.ts'),
  };
}

export function overridePlugin(map: Record<string, string>): Plugin {
  const table = new Map(Object.entries(map).map(([from, to]) => [key(from), to]));
  return {
    name: 'demo-edition-overrides',
    enforce: 'pre',
    async resolveId(source, importer, options) {
      if (!importer) return null;
      const r = await this.resolve(source, importer, { ...options, skipSelf: true });
      const to = r && !r.external ? table.get(key(r.id)) : undefined;
      // an override importing the original module's types (type-only, erased) must not resolve to itself
      return to && key(importer) !== key(to) ? to : null;
    },
    // build-time removals of features the demo does not offer (demo/patches.ts); upstream files stay untouched on disk
    transform(code, id) {
      const p = DEMO_PATCHES.find(x => key(at(x.file)) === key(id));
      if (!p) return null;
      try { return { code: applyPatches(p.file, code), map: null }; } catch (e) { this.error((e as Error).message); }
    },
  };
}

export default defineConfig({
  // GitHub Pages serves the site under /<repository>/; the deploy workflow sets BASE_PATH. Local dev uses '/'.
  base: process.env.BASE_PATH || '/',
  // Only VITE_DEMO_* variables are exposed to the client; the original application's .env is never read (separate folder).
  envPrefix: 'VITE_DEMO_',
  plugins: [overridePlugin(demoOverrides(process.env.DEMO_TARGET === 'builder' ? 'builder' : 'runtime')), react(), tailwindcss()],
  optimizeDeps: { exclude: ['@electric-sql/pglite'] },
  server: { port: 5180, strictPort: true },
  preview: { port: 5181 },
  build: { chunkSizeWarningLimit: 2500 },
  test: {
    environment: 'node', testTimeout: 60000,
    projects: [
      // the original application's own test suite, run unchanged against the copied code (it reads files relative to its project folder)
      { extends: true, test: { name: 'original', include: ['upstream/src/**/*.test.ts'], pool: 'forks', setupFiles: ['test/setup/inUpstreamFolder.ts'] } },
      // Demo Edition tests: wiring, read-only enforcement, dataset validation
      { extends: true, test: { name: 'demo', include: ['test/**/*.test.ts'] } },
    ],
  },
});
