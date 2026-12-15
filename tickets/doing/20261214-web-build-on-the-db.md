---
title: The web build runs on the database
created: 2026-12-14
priority: normal
assignee: omp
pr:
depends: [20261214-task-db-in-the-app, 20261214-app-sync-client]
---

## Spec
The web build is the preview and a candidate desktop client. The reads
ticket needs this path first, because the e2e suite runs on web.

- Run `expo-sqlite` on web. Metro needs wasm and the COOP and COEP
  headers. `serve.py` and the e2e server need them too.
- Keep a memory driver for the e2e sample set.
- Sync from the browser to athena, behind the tailnet.
- Decide with the operator: ship it as the desktop client.

## Acceptance
- [ ] `npm run e2e` passes on the new driver, reading the database
- [ ] The browser syncs two edits with a phone
- [ ] Dev and the export server both send the headers

## Outcome
(filled in before moving to done/)
