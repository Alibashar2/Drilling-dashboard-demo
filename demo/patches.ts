// Build-time removals from original pages, for features the Demo Edition does not offer. The files in upstream/
// stay byte-for-byte copies; the change is made only while compiling. If the original page changes so that a
// removal no longer matches exactly once, the build stops with an error instead of silently shipping the feature.
export interface DemoPatch { file: string; why: string; find: RegExp; replace: string }

export const DEMO_PATCHES: DemoPatch[] = [
  {
    file: 'upstream/src/pages/Home.tsx',
    why: 'the Platform catalog (PDF) card is not part of the Demo Edition',
    find: /\r?\n {6}<Card>\r?\n {8}<div className="flex flex-wrap items-center gap-3 pt-3">\r?\n {10}<BookOpen [\s\S]*?Download catalog[\s\S]*?<\/Card>\r?\n/g,
    replace: '\n',
  },
];

/** Applies the patches registered for `file` (a path relative to the project root); throws when one does not match exactly once. */
export function applyPatches(file: string, code: string): string {
  for (const p of DEMO_PATCHES.filter(x => x.file === file)) {
    const n = code.match(p.find)?.length ?? 0;
    if (n !== 1) throw new Error(`Demo patch for ${p.file} (${p.why}) matched ${n} times instead of once - the original page changed; update demo/patches.ts.`);
    code = code.replace(p.find, p.replace);
  }
  return code;
}
