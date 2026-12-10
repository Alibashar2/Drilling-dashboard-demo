# Drilling Intelligence – Conference Demo Edition

Read-only, no-login demonstration edition of the *Digital Dashboard for Drilling Operations Performance Insights &
Wells Time Estimation*, with exactly two wells (XX-1, XX-2) built from their daily reports by the original import
pipeline.

* Same pages, charts and engineering calculations as the original: they are the original source files, copied
  verbatim into `upstream/` and hash-checked.
* No login: every visitor is a read-only Viewer.
* Read-only at the interface, repository, adapter and database level; the data lives in memory in each visitor's tab.
* Completely separate from the original application: own folder, configuration, database, build and deployment.

```
npm install
npm run dev        # http://localhost:5180
npm test
npm run build && npm run preview   # http://localhost:5181
```

Architecture, read-only design, data validation, limitations and deployment: **[docs/DEMO_EDITION.md](docs/DEMO_EDITION.md)**.
