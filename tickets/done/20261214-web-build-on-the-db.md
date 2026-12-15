---
title: The web build runs on the database
created: 2026-12-14
priority: normal
assignee: omp
pr: 312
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
- [x] `npm run e2e` passes on the new driver, reading the database
- [x] The browser syncs two edits with a phone
- [x] Dev and the export server both send the headers

## Outcome
The web build opens the task database and syncs to athena. That build is
the desktop client, web first, an Obsidian plugin later. The operator
made that call on 2026-12-14. ADR
`20261215-web-build-is-the-desktop-client` has the trade-offs.

The plan to serve over plain http failed a test. Chromium gave an
http tailnet page no shared memory and no file store. Athena now
serves the build over https instead. Its PR is athena-infra 102.

- `open.web.ts` runs `expo-sqlite` in a worker. The page opens it
  with the async call first, because a first sync call times out.
- The file lives in the browser's file store. A reload keeps it.
- A second tab says the database is open elsewhere.
- Metro and `serve.py` send COOP and COEP. We proved both.
- The token sits in local storage, behind `saved-config.web.ts`.
- A bare address takes the page's scheme. The page's origin is
  the suggested server.
- Settings shows the Sync section on web. `startTaskSync` runs there.
- The e2e suite keeps its memory vault. Screens still read it.
  The new `web-db.spec.ts` reads the database through the sync
  card, across a reload and a second tab.

Folded in from the last review:

- A headless push has one 10 s deadline across every batch.
- A throwing listener no longer sticks the sync flight.
- The timeout now covers the response body read.
- The Android journey bounds each press match and uses a push once.
  The 60 s bound is the ticket's own limit.

Proof, on a scratch container (port 8793, own db and token). Athena's
live server and data were never touched.

- `npm run e2e` passed on this head: 790 passed, 28 skipped.
- The scratch container is the real image with the real compose
  file. It served the build with both headers on every file.
- Browser and node peer: two edits crossed both ways, and the
  browser kept its data over a reload.
- Browser and emulator (release APK, port 5584): the phone's edit
  reached the browser. The browser's edit reached the phone.
- The emulator journey ran in full. Setup, both converge rounds and
  three killed-app presses passed. The slowest press took 219 ms.
- `web-db.spec.ts` also passes against the Expo dev server.
- Evidence: `~/code/monkey-tasks/worktrees/evidence-web-build-on-the-db/`.

For `tasks-read-from-the-db`:

- Await `prepareTaskDb()` before the first read. The browser opens
  its database asynchronously, and `openTaskDb()` throws until then.
- e2e needs a way to seed and read the browser database. Add a hook
  beside `globalThis.__vault`. Each Playwright context starts empty.
- A sync call returns one megabyte at most. `repo.tasks()` reads
  all rows in one call. Page that read, or use the async API.
- A write outside a transaction costs about 15 ms. Group writes.
- The page needs a secure, isolated origin. A test on any other
  host than localhost gets no database.
- Athena needs the tailscale serve entry and a published build
  before the browser can sync there. See the athena-infra PR.
