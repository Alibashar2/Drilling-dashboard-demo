# Conference Demo Edition – architecture, read-only design and validation

A separate, read-only, no-login edition of the *Digital Dashboard for Drilling Operations Performance Insights & Wells
Time Estimation*, containing exactly two wells: **XX-1** and **XX-2**.

## 1. What the original application is (inspection summary)

| Area | Original application (`../app project`) |
|---|---|
| Stack | React 19 + TypeScript, Vite 8, Tailwind 4, ECharts 6, jsPDF / SheetJS exports, HashRouter |
| Database | PostgreSQL schema (`supabase/migrations/0001_schema.sql`) on **PGlite** in the browser (IndexedDB `idb://drilling-dashboard`), or **Supabase** when `VITE_SUPABASE_*` are set. All access goes through one interface, `DbAdapter` (`src/db/adapter.ts`), used only by `src/db/repo.ts`. |
| Authentication | `src/db/auth.ts`: local accounts (PBKDF2) or Supabase Auth; first account = Administrator. |
| Authorization | Roles Administrator / Engineer / Viewer. `repo.guard()` refuses every write for a Viewer; pages hide write actions when `canWrite` is false. |
| Modules | Home, Add New Well, Drilling Simulation, Historical Wells (+ well detail), Problems & Lessons Learned, Well Comparison, KPI Dashboard, Drilling Time Estimation, Settings & Data Management. |
| Calculations | `src/lib/*` (kpi, kpiDashboard, matching, simContext, estimate, pointAnalysis, operations, survey, time, units, anomaly) and the report reader `src/import/*`. |
| Deployment | GitHub Pages workflow `.github/workflows/deploy-pages.yml` (static site). |

## 2. How the Demo Edition is built

```
drilling-dashboard-demo/            ← its own folder, package.json, node_modules, config and deployment
  upstream/                         ← VERBATIM copy of the original src/ and supabase/migrations/ (never edited)
    UPSTREAM.json                   ← SHA-256 of every copied file + the original commit it came from
  demo/src/                         ← the only demo-specific code
    db/readOnlyAdapter.ts           ← replaces upstream src/db/adapter.ts
    db/publicAuth.ts                ← replaces upstream src/db/auth.ts
    db/pgliteSql.ts                 ← the original LocalAdapter SQL, unchanged (test-checked)
    App.tsx, Layout.tsx, main.tsx   ← shell: no login, no Add New Well / Settings, "DEMO EDITION – READ ONLY" label
    dataset.ts, readOnly.ts         ← dataset format / guard, read-only messages
  demo/builder/                     ← dataset builder (Node only, never in the website)
  public/data/demo-dataset.json     ← the two wells (built from the report files, see §4)
  scripts/                          ← sync-upstream, build-dataset, check-bundle
  test/                             ← read-only, wiring and source-file validation tests
```

* **Same algorithms, not re-implementations.** Every page, chart, calculation, matching rule, KPI, estimate, time-zone
  conversion and the report reader are the original files in `upstream/`, imported unchanged. `vite.config.ts`
  replaces exactly **two** modules (database adapter and authentication); nothing that computes a figure is replaced.
  Features the demo does not offer are cut out of original pages at build time (`demo/patches.ts`, currently: the
  Platform catalog card on Home); the files in `upstream/` stay untouched, and the build stops if a cut no longer matches.
  The same file holds one correction: a BOP task coded under a "Wireline run" activity counts as a BOP operation, so
  XX-2's nipple-down (`Daily Time Breakdown.xlsx!Q442`, 1.5 h) appears under BOP N/D instead of wireline logging.
* **No drift.** `npm run check-upstream` (also run by `npm run build` and the tests) fails if any file in `upstream/`
  differs from its recorded hash. To bring in later changes of the original: `npm run sync-upstream`, then
  `npm run build-dataset -- <XX-1.xlsx> <XX-2.xlsx>` and `npm test`.
* **The original's test suite runs here too** (`npm test`, project "original"): 183 tests pass on the copied code. The 16
  real-report accuracy tests need the report folder: `REPORT_DIR=<folder> npx vitest run upstream/src/import/smart/realReport.test.ts` (15 pass, 1 export-only test skipped – as in the original).

## 3. Public access and read-only enforcement

**No login.** `publicAuth.ts` makes every visitor the same anonymous **Viewer** (no account, password, sign-up or
sign-in screen). The original authorization then applies as designed for a Viewer: write actions are hidden and
`repo.guard()` refuses them. The original application's authentication is not touched.

**Read-only at every layer** (each layer is independent of the others):

| Layer | Enforcement |
|---|---|
| Interface | Viewer role → no Add/Edit/Delete/Record/Confirm/Upload/Save buttons; Add New Well and Settings are not routed; the header and sidebar say *Read-Only Demo – Editing is disabled.* |
| Repository | the original `repo.guard()` refuses every write for a Viewer. |
| Adapter | `ReadOnlyAdapter` implements only `select`; `insert / update / upsert / remove` always throw *Read-Only Demo – Editing is disabled.* – even with an Administrator session forced in (tested). Column lists are validated so no SQL can be smuggled through a read. |
| Database | after loading, the session runs as role `demo_reader` (`GRANT SELECT` only) with `transaction read only`; INSERT, UPDATE, DELETE, CREATE, DROP and TRUNCATE are refused (tested). |
| Storage | the database is **in memory**, created per browser tab from the published dataset: no IndexedDB, no server, nothing shared between visitors; a reload restores the original data. |
| Build | `scripts/check-bundle.mjs` fails the build if the bundle contains the original database name, a Supabase client/URL, credential names, or a dataset that is not exactly two wells / contains accounts. Only `VITE_DEMO_*` variables can reach the client; none are used. |

**There is no backend.** The site is static (like the original). There is no write API or mutation endpoint that a
visitor could call: the only server requests are for static files. A visitor who opens the browser developer tools
can, by definition, alter the copy of the page running in *their own* tab (PGlite runs as its owner inside the
browser, so `SET ROLE` could be reversed there); such changes never leave that tab, reach no one else, and vanish on
reload. This is the honest limit of any browser-only application and is why the data is never written anywhere.

## 4. The two wells

Built with `npm run build-dataset -- XX-1.xlsx XX-2.xlsx`, which runs the **original "Add New Well" import** in Node
(`demo/builder/build.ts` mirrors `AddWell.onFile` + `submit` in automatic mode, calling the same functions in the same
order) against a temporary in-memory database, then publishes its rows without accounts or per-user state.

| | XX-1 | XX-2 |
|---|---|---|
| Source | `XX-1.xlsx`, sheet "Daily Time Breakdown.xlsx", 375 rows | `XX-2.xlsx`, same layout, 442 rows |
| SHA-256 | `f82709b9…4b004` | `9c2ca502…16dc8` |
| Records / operations | 1,389 / 375 | 1,587 / 442 |
| Problems (all *suspected*, as imported) | 41 | 65 |
| Hole sections | 23", 17.5", 12.25", 8.5" | 23", 17.5", 12.25", 8.5" |

**Validation against the files** (`test/dataset.validation.test.ts`, reads the worksheets directly with SheetJS,
independent of the application's reader; run with `DEMO_SOURCE_DIR=<folder> npm test`), all 17 checks pass:

* exactly these two wells; every row of every table belongs to one of them; file hashes and well names match;
* one operation per report row; every row's start / end time (Baghdad → UTC), duration, top / bottom depth and
  borehole section equal the cells;
* NPT operations are exactly the rows classified "Non Productive" (10 and 54);
* hole sections are exactly the report's borehole sections; the deepest depth equals the report's deepest depth;
* every problem and every value read inside a cell points to a report cell that contains its text.

**Not in the reports, therefore shown as unavailable:** field, location, spud date (as a field), target depth, well
hole size. **Add New Well defaults** that the report does not state (kept exactly as the original import would):
well type *Vertical* and status *Completed*. Reader notes (e.g. duplicate survey station, entries without depth
interval, two serial-number discrepancies) are kept and visible in each well's "Source values".

## 5. Modules and limitations

| Requested module | In the demo |
|---|---|
| Home / Overview | ✔ (without the Platform catalog PDF card) |
| Drilling Simulation | ✔ play / pause / timeline / day / depth / section filter; review and acknowledgement of alerts are write actions and are hidden |
| Historical Wells (+ detail) | ✔ custom well ordering is a write action and is hidden |
| Problems & Lessons Learned | ✔ classification cards, filters, problem reports; *Record a problem*, confirm / dismiss / edit / delete hidden |
| Well Comparison | ✔ all charts, point selection, sync modes; saving a comparison is hidden |
| KPI Dashboard | ✔ all KPIs with their source records |
| Drilling Time Estimation | ✔ (the planned-well form is temporary page state, never saved) |
| Analytics & Reports | ✘ **not available**: this module was removed from the original application before the demo was made. PDF / Excel exports remain on every page. |
| Add New Well, Settings & Data Management | ✘ not included (they only add, import or change data and settings) |

Other limitations:
* **Dark / Light mode:** the original application has a dark theme only; no light theme was invented for the demo.
* **Severity:** problems carry the severity the reader assigned; the original Problems page no longer shows a
  severity column or filter (removed earlier in the original), so the demo does not either.
* The *language* and *ft / m* choices are remembered in the visitor's own browser (as in the original); they change
  no data.
* All 106 problems are *suspected* (as imported); there are no engineer-confirmed or dismissed records because no
  engineer reviewed these wells in the demo, and anomalies are not created automatically by the original either.
* The Platform catalog PDF of the original Home page is not offered in the demo.

## 6. Commands

```
npm install
npm run dev                 # http://localhost:5180
npm test                    # original suite + demo tests (DEMO_SOURCE_DIR=<folder> adds the source-file validation)
npm run build               # upstream check, type check, build, bundle check → dist/
npm run preview             # serves dist/ on http://localhost:5181
npm run sync-upstream       # re-copy the original source (read-only) when the original changes
npm run build-dataset -- <well-1.xlsx> <well-2.xlsx>
```

## 7. Deployment

`.github/workflows/deploy-pages.yml` publishes `dist/` to GitHub Pages of **a new repository of its own** (it never
touches the original repository or its Pages site). Steps: create the repository, push this folder, enable Pages →
"GitHub Actions". Note: publishing makes `public/data/demo-dataset.json` – the real XX-1 / XX-2 report content –
publicly downloadable; that is the purpose of the demo, but decide it consciously.
