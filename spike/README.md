# Spike code: tasks in SQLite

Throwaway. Ticket `20261214-tasks-in-sqlite-spike`, report
`docs/history/spike-tasks-in-sqlite.md`. Nothing here ships. The app does not
import it, and the real build starts over in TypeScript, in the
contracts repo first.

Node 24 or newer. `node:sqlite` gives the SQLite. The code reads
`~/vault/main` and never writes there.

## Shared

- `common/notes.mjs` reads the vault with the contracts parser.
  It turns a note into a row and a row back into a note.

## Variant A: our own sync (`a-own-sync/`)

| File | What it does |
| --- | --- |
| `core.mjs` | tables, hybrid clock, `applyCell` |
| `client.mjs` | a device: write, tick, push, pull |
| `server.mjs` | the athena side: feed, tables, compaction |
| `import.mjs` | vault to rows, with a stable id per note |
| `export.mjs` | rows to markdown, and a round-trip check |
| `merge-proof.mjs` | seven merge cases |
| `bench.mjs` | tick and press cost, 30 fresh processes each |
| `kill-test.mjs` | a `SIGKILL` at three points of a tick |
| `sync-cost.mjs` | push and pull timings, store size |
| `warm-vs-cold.mjs` | first write against later writes |

`OUT` names a folder for scratch files and the output:

```bash
cd spike/a-own-sync
OUT=/some/disk/folder node merge-proof.mjs
OUT=/some/disk/folder N=30 node bench.mjs
OUT=/some/disk/folder node kill-test.mjs
OUT=/some/disk/folder node export.mjs
node import.mjs /some/disk/folder/import.db [vault-folder]
```

`import.mjs` takes a db path, not `OUT`. It deletes that file first.
The vault folder defaults to `~/vault/main`. It reads there and never
writes.

Use a real disk for `OUT`. `/tmp` is RAM here, so it hides fsync.

## Variant B: Evolu (`b-evolu/`)

Run `npm install --legacy-peer-deps` inside that folder first.
Then run `import.mjs`, `export.mjs`, `athena-reader.mjs`, `bench.mjs`,
`merge-proof.mjs` and `relay-growth.mjs`. The harness vendors three
files from `@evolu/react-native`, because `@evolu/nodejs` has no client.
Treat that as a test harness. Results are in the spike report.
