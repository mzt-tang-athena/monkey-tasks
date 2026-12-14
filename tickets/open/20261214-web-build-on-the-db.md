---
title: The web build runs on the database
created: 2026-12-14
priority: normal
assignee:
pr:
depends: [20261214-tasks-read-from-the-db]
---

## Spec
The web build is the preview and a candidate desktop client.

- Run `expo-sqlite` on web. Metro needs wasm and the COOP and COEP
  headers. `serve.py` and the e2e server need them too.
- Keep a memory driver for the e2e sample set.
- Sync from the browser to athena, behind the tailnet.
- Decide with the operator: ship it as the desktop client.

## Acceptance
- [ ] `npm run e2e` passes on the new driver
- [ ] The browser syncs two edits with a phone
- [ ] Dev and the export server both send the headers

## Outcome
(filled in before moving to done/)
