# The web build is the desktop client, served over https by athena

- **Status:** accepted
- **Date:** 2026-12-15
- **Amends:** 20261214-tasks-live-in-sqlite

## Context

The operator chose the web build as the first desktop client. An
Obsidian plugin follows later. The build keeps its own SQLite file in
the browser and syncs to athena, as the phone does.

The browser runs SQLite as WebAssembly in a worker. The page talks to
the worker through shared memory. A browser gives a page shared
memory and a file store only for a secure page. The page must also be
cross-origin isolated. Isolation needs two response headers, COOP and
COEP.

We tested the plain plan first: serve the page over http on the
tailnet address. Chromium said the page was not secure. It had no
shared memory and no file store. Headers alone cannot fix that.

## Decision

Athena serves the page and the sync calls from one origin, over https.

- **Server.** The tasks server serves the exported build. It sends
  COOP and COEP with every file. The athena ADR
  `20261215-tasks-sync-server` records the change.
- **Https.** A `tailscale serve` entry on port 8792 fronts the server.
  The operator runs it once. Phones keep the plain tailnet address.
- **Dev and e2e.** Metro and `serve.py` send the same two headers.
  `localhost` counts as secure, so both work over http.
- **Open order.** The page opens the database with the async call
  first. The sync calls then run on a warm worker. A first sync call
  times out while the worker loads the WebAssembly.
- **Token.** The browser keeps the server and token in local storage.
  The browser has no keystore. Only this app's pages can read it.
- **Scheme.** A bare address takes the page's scheme. An https page
  blocks calls to http.
- **Memory driver.** The e2e suite keeps its memory vault. Screens
  still read from it. The database persists in the browser's file
  store, and each Playwright context starts empty.

We rejected four options.

- Plain http with headers. The browser still refuses the page.
- Page and server on two origins. The server would need CORS, and the
  sync calls would need https too.
- A memory database in the e2e build. It would leave the persistent
  path, the one users run, untested.
- A Web Locks guard for one tab. The browser's own lock already stops a
  second tab. We show its error in plain words.

## Consequences

- The browser sync needs the tailnet, like the phone.
- A second tab shows "open in another tab" and stays read-only.
- The file store keeps a rollback journal, not WAL. A page killed
  mid-write rolls back at the next open.
- A write costs about 15 ms outside a transaction. A transaction
  batches them. Screens must group writes.
- A sync call returns at most one megabyte. A backlog larger than
  that fails with a clear error. The browser starts empty and pulls,
  so it does not meet this now. The contracts push should page by
  size if it ever does.
- The token sits in local storage. A script on this origin could read
  it. The origin serves only this build.
- The read cutover ticket runs e2e on this driver. It needs a screen
  to wait for the open before it reads.
