# Spike: tasks and lists in SQLite, synced to athena

Ticket `20261214-tasks-in-sqlite-spike`. Proposed ADR
`20261214-tasks-live-in-sqlite`. The prototypes are throwaway and live
in `spike/`. Evidence logs sit in
`~/code/monkey-tasks/worktrees/evidence-tasks-in-sqlite/`.

## Result

- **Recommendation: go, with our own small sync (variant A).**
- Tasks and lists move to SQLite on the phone, synced to athena.
  Journal and Inbox stay markdown.
- Obsidian gets a read-only copy that athena writes.
- The web build is the desktop editor. No Obsidian plugin.
- The way back stays open. The export reads back as the same fields.
- The build is 13 small tickets, contracts first.

Labels on every number below: **measured** (ran here), **inferred**
(follows from a measured fact), **guess** (no evidence).

## What we built

| Piece | Where | Size |
| --- | --- | --- |
| Read the vault and parse with the real schemas | `spike/common/notes.mjs` | 120 lines |
| Variant A: clock, log, merge, client, server | `spike/a-own-sync/` | 277 lines |
| Variant A: proofs and benchmarks | `spike/a-own-sync/*.mjs` | 7 scripts |
| Variant B: Evolu with a self-hosted relay | `spike/b-evolu/` | see below |

Nothing under `app/src` changed. Nothing wrote to `~/vault`.

## Variant A: our own sync

```mermaid
flowchart LR
  subgraph phone[Phone]
    db[(SQLite)]
    log[Change log]
  end
  subgraph desk[Web build on desktop]
    db2[(SQLite)]
  end
  subgraph athena[athena]
    feed[Change feed]
    tables[(Merged tables)]
    copy[Markdown copy]
  end
  db --- log
  log -->|push| feed
  feed -->|pull| db2
  feed --> tables
  tables --> copy
  copy -->|LiveSync| obs[Obsidian]
```

- **Rows.** One `tasks` table, one `lists` table. A column per
  frontmatter field. Unknown keys live in `extra`, so no key drops out.
- **Cell.** The unit of merge is one column of one row.
- **Stamp.** 13-digit ms, 4-digit hex counter, node id. It sorts as
  text. The clock never goes back, and it moves past any stamp it
  sees.
- **Write.** One transaction. Each cell gets a stamp, goes into the
  tables and goes into the log.
- **Merge.** A change wins when its stamp is later than the cell's.
  The same changes in any order give the same rows.
- **Delete.** A `deleted` cell. A later `deleted: 0` restores.
- **Sync.** `POST /push` sends unpushed log rows. `GET /pull?since=n`
  returns the feed after `n`. Both are safe to repeat.
- **Next repeat.** The next row's id comes from the task's id. Two
  devices that tick one task make the same row.
- **Server.** Node and `node:sqlite`. 61 lines. It keeps the feed and
  the merged tables, so an agent reads plain rows at `/tasks`.

### Merge proof (measured)

Two clients and a server, each with its own SQLite file. The clients
edit offline, then sync. All three end equal in every case below.
Full output: `a-own-sync/merge-proof.txt`.

| # | Case | End state | Result |
| --- | --- | --- | --- |
| 1 | Phone sets `due`, desktop sets `title` | both edits kept | pass |
| 2 | Both set `title` | the later stamp wins on all three | pass |
| 3 | Phone deletes, desktop edits `due` | row deleted, edit kept, restore works | pass |
| 4 | Desktop clock 10 min behind, edits last | the earlier real edit wins | known limit |
| 5 | Both tick one repeating task | one next row, not two | pass |
| 6 | 100 edits, then compaction | feed 106 rows to 6, same state | pass |
| 7 | Replay of push and pull | nothing changes | pass |

Case 4 is the cost of last write wins by wall clock. A hybrid clock
fixes order once a device has seen the other's stamp. It cannot fix a
clock that is wrong before the first sync. The ADR lists it.

### Tick and press cost (measured, node, this PC)

Each row is 30 fresh `node` processes on a copy of the 107-note
database or vault. Times are milliseconds, medians. `total` runs from
the first line of the script to the end of the write. It leaves out
Node's own boot.

| Operation | Store | Open | Read | Write | Total (p50 / p95) |
| --- | --- | --- | --- | --- | --- |
| Press: set `due`, `reminders` | SQLite, sync NORMAL | 1.0 | 0.5 | 4.1 | 5.6 / 16.0 |
| Press | SQLite, sync FULL | 1.0 | 0.4 | 6.0 | 7.5 / 8.5 |
| Press | markdown, `fs` | 0 | 7.4 | 0.4 | 7.8 / 10.7 |
| Tick on a repeat | SQLite, sync NORMAL | 1.1 | 0.5 | 6.2 | 7.7 / 13.9 |
| Tick on a repeat | SQLite, sync FULL | 1.2 | 0.6 | 10.0 | 11.5 / 25.3 |
| Tick on a repeat | markdown, `fs` | 0 | 7.7 | 0.6 | 8.4 / 13.3 |
| Read all 107 rows | SQLite | 1.0 | 9.0 | 0 | 10.2 / 15.2 |
| Read all 107 notes | markdown, `fs` | 0 | 24.7 | 0 | 24.7 / 34.4 |

What the numbers explain:

- The first write in a process costs 3.1 ms. The same write costs
  0.2 ms from the second on (measured, `warm-vs-cold.txt`). The cold
  cost is statement setup and the WAL files. A running app pays 0.2 ms.
- FULL adds about 2 ms over NORMAL. That is the fsync on this PC's
  disk. A phone's flash is different (guess: 5 to 20 ms).
- The markdown read column holds the first schema parse of the process.
  That parse runs cold here. On Hermes the parse costs 2 to 6 ms a note (measured
  by the cold-start lane, `evidence-cold-start/RESULTS.md`).

What the numbers do not cover:

- The run is Node on a PC with a warm file cache. It does not model
  Hermes on a phone or `expo-sqlite`.
- It leaves out SAF. The cold-start lane measured a 40-note vault read
  on the emulator. It took 2568 ms, then 724 ms after the IO-pool fix.
  Each SAF call costs tens to hundreds of ms.
- A markdown press on a phone makes four such calls: list, read,
  read again and write. The SQLite press makes none. Label: **inferred**.
- It leaves out the alarm reconcile and the start of a headless
  Android task.
- Verdict: the SQLite path is not slower in Node, and the gain on a
  phone comes from dropping SAF. A real phone number needs ticket
  `20261214-task-db-in-the-app`.

### A kill mid-write (measured)

A tick is one transaction: the next row and the completion. A child
process kills itself with `SIGKILL` at three points, then the parent
reopens the file.

| Killed at | Task done | Next rows | Integrity | Result |
| --- | --- | --- | --- | --- |
| after the next row, before the completion | no | 0 | ok | neither written |
| after both, before commit | no | 0 | ok | neither written |
| after commit | yes | 1 | ok | both written |

Markdown writes the next note first, then completes the old one, so a
kill between them leaves a duplicate risk. ADR
`20261210-how-the-app-writes-the-vault` spends a section on it. A
process kill is the case tested. A power cut with sync NORMAL can drop
the last commit. FULL does not (SQLite's documented behavior, not
tested here).

### Import of the live vault (measured)

Read only, from `~/vault/main`, with the contracts parser.

| Count | Value |
| --- | --- |
| Markdown files read in `Tasks/` and `Deeds/` | 108 |
| Work notes imported | 107 (46 tasks, 61 deeds) |
| List notes imported | 1 (`Focus`) |
| Notes that failed to parse | 0 |
| Notes with no list | 95 of 107 |
| Change log rows written | 2038 |
| Import time | 120 ms |

Five notes carry a `recurrence previous` link to a note that no
longer exists. The import keeps the name in `extra` and the export puts
it back:

- `Change bedsheets 2026-12-28` to `Change bedsheets`
- `Medication taken 2026-11-24`, `2026-11-30`
- `Take supplements 2026-11-23`, `2026-11-29 2`

No note outside `Tasks/` and `Deeds/` links to a task. Forty-one links
from `Journal/` and `Agents/` point at deeds. That decides the deed
question below.

### Export to markdown (measured)

| Count | Value |
| --- | --- |
| Notes written | 108 |
| Time | 20 ms |
| Fields equal after a re-parse | 107 of 107 |
| Bodies equal | 107 of 107 |
| Byte for byte equal | 9 of 107 |

The export writes keys in one order and drops a stray blank line. Bases
and links read properties, so that is harmless. File names stay the
same, so wikilinks resolve.

### Sync cost (measured, loopback)

| Step | Changes | ms |
| --- | --- | --- |
| First push of the whole import | 2038 | 110 |
| A new device pulls everything | 2038 | 86 |
| One edit, push | 1 | 8 |
| One edit, pull | 1 | 2.4 |
| Pull with nothing new | 0 | 2.3 |

Central file: 758 KB with full history, 721 KB after compaction.
Loopback hides network time.

## Variant B: Evolu with a self-hosted relay

VARIANT_B_PLACEHOLDER

## PowerSync and Turso Sync (research only)

**PowerSync.** Not for one user with about 50 tasks on one box.
The self-hosted service replicates from a source database
(Postgres, MongoDB, MySQL or SQL Server). It keeps its own bucket
storage in MongoDB or Postgres. Athena would run the service and one
or two databases. Variant A is one process. Writes go back through a backend we write, so we write the
merge rule anyway. The client SDK and `op-sqlite` fit React Native
well. The docs size a dev setup at 1 vCPU and 512 MiB for the service
alone. It earns its keep with many users and a Postgres we already
have. Neither holds here.

**Turso Sync.** Not yet. The feature page, updated 2026-11-29, lists
Turso Sync as beta. Its conflict rule is last push wins. The
client replays unpushed statements on top of the pulled state. Two
edits to different columns both survive. The same column goes to
whoever pushes last. A phone that edits and
stays offline loses to a desktop that edits later and pushes first.
HLC per field avoids that. The sync server runs locally with
`tursodb --sync-server`, which the docs frame as a dev tool. Production
is Turso Cloud. We found no React Native binding for sync. We did not
test it. Revisit when it leaves beta and documents a self-hosted server.

Both claims come from vendor docs fetched 2026-12-14. We did not run
either product.

## The driver on the phone

Pick `expo-sqlite`.

- It ships with the app's Expo SDK 58. The config plugin and the
  development client already cover it.
- Its sync API (`openDatabaseSync`, `runSync`, `withTransactionSync`)
  suits a headless press, which has no screen and wants one short
  transaction.
- It supports WAL and a change listener.
- It runs on web too, which the desktop client needs.

`op-sqlite` is faster per call. Evolu's benchmark on an Android
emulator puts an insert at 0.97 us for `op-sqlite` and 4.30 us for
`expo-sqlite`. The benchmark belongs to the vendor. A task write is
a few dozen calls on about 100 rows. The gap is microseconds. We pick the
first-party module and revisit only if ticket
`20261214-task-db-in-the-app` measures a problem.

## The desktop client: copy, plugin, or web build

| | Read-only copy | Obsidian plugin that edits | App web build |
| --- | --- | --- | --- |
| Edit tasks on the desktop | no | yes, inside Obsidian | yes |
| Bases, dashboards, backlinks | work unchanged | work only on notes that still exist | not in Obsidian |
| What we build | an exporter on athena, spiked | a sync client in TypeScript, auth, a task UI | wasm SQLite, headers, the sync client |
| Reuses the app's UI | n/a | no, a second UI | yes, every screen |
| Offline | the files are local | needs a local store of its own | needs a browser store |
| Main risk | a person edits a copy and loses it | two UIs to keep alike | web SQLite is the younger path |

- The vault holds `lists.base`, `deeds.base` and a dashboard. Bases
  render property queries over notes. A plugin's own Bases view can
  draw other data, but our views are already written against notes.
- A plugin that edits the store is a third sync client with its own
  UI. It copies the planner and tick logic that the app already has.
- The copy keeps everything working and costs a small exporter. Its one
  trap is a person editing a copy. The exporter marks each note read
  only and logs a copy that changed.

Recommendation: the copy for Obsidian, and the web build for desktop
edits. Skip the plugin. Revisit it if the operator wants to edit
tasks without leaving Obsidian. Obsidian's `BasesView` API (1.10 and up)
is the hook for that case.

## What moves or breaks in the app

| Area | Today | With SQLite |
| --- | --- | --- |
| Contracts | schemas read notes | add row and change schemas first |
| Row identity | `uri`, `fileName`, full `text`. 141 `.uri` reads | a row id. Routes and press payloads change |
| Task read | `load-vault.ts`, read gate, SAF | one repository call. First frame reads the file |
| Task writes | lane, `patchTaskNote`, checked write | one transaction. The lane keeps Journal and Inbox |
| Tick, untick | 357 lines in `use-toggle-task.ts`, give-way rule | one transaction. Give-way rule stays |
| Reminder press | press file, claim, lane | one transaction, then clear the ring |
| Alarm reconcile | `reminder-sync.ts` (499 lines) reads cached rows | stays, and runs after the commit |
| Recurrence, ADR 0027 | note chain, file names, successor look | a row chain, deterministic next id. Amend 0027 |
| Deeds | 61 notes. 41 links from Journal and agents | move later. Export keeps names |
| Planner | reads rows by selector | unchanged above the repository |
| Write lane, ADR 0037 | one writer for every note | stays for Journal and Inbox |
| Web build and e2e | memory vault adapter | `expo-sqlite` web needs COOP and COEP headers |
| Open tickets | `0065`, `20261130-app-repeats-on-series` | land after the cutover, on rows |
| Vault check | checks task notes | checks the generated copy, or skips it |

The `TaskItem` shape is the seam. The repository can return it from
rows, so screens change little. The cost is in identity and writes.

## Trade-offs

| | Stay on markdown, with the lane | A: own sync | B: Evolu | PowerSync | Turso Sync |
| --- | --- | --- | --- | --- | --- |
| Fixes the shared-file bug class | partly | yes | yes | yes | yes |
| Phone edit reaches others | at next Obsidian start | at write time | at write time | at write time | at write time |
| Merge | line merge, may ask | per field, by stamp | per field, by stamp | we write it | last push wins |
| Atomic tick and next row | no | yes | see variant B | yes | yes |
| Central data readable by agents | markdown | rows over HTTP | needs an Evolu client holding the key | rows in Postgres | SQLite file |
| Moving parts on athena | CouchDB, as now | 1 process | 1 relay and 1 client | 3 or more | cloud, or a dev server |
| Code we own | little | about 280 lines in the spike | schema glue | backend and rules | little |
| Maturity | known | ours, young | young on React Native | mature | beta |

## Recommendation

Go with variant A. The order:

1. Contracts first: row and change schemas, then the sync core. Two
   tickets, in the contracts repo.
2. The database in the app, import and export. Measure on the emulator.
3. The athena server and the markdown copy. Then the sync client.
4. Cut reads over. Then writes. Then presses and alarms. Then repeats.
5. The web build, deeds, and the cleanup that deletes the old paths.

Why this, and not the options:

- The shared-file bug class does not go away on markdown. The lane
  closes most of it. LiveSync's late pickup and the SAF cost stay.
- Variant B gives no better merge. Both use per-field last write wins
  by stamp. B's gain is code we do not own. Its cost is a young React
  Native module and a relay that cannot read the data. Athena also
  needs an Evolu client that holds the key.
- The sync we own is 277 lines. One user has about 100 rows.

Risks to watch:

- Clock skew (case 4). The guard in the sync core tickets covers a
  clock far ahead. It does not cover a clock behind.
- Body text merges as one field. Two offline edits to one body keep
  the later one.
- A person edits the copy in Obsidian. The exporter logs it.
- The cutover is large. The `uri` to row id change touches routes,
  payloads and 141 reads.
- We own the protocol. Keep push and pull behind a small port, so
  Evolu or another engine can replace it.

The exit: export to markdown, and point the app back at the vault.
The export reads back as the same fields in the spike (107 of 107).

## Open questions for the operator

- Do deeds move with tasks? 41 notes link to deeds by name. The export
  keeps the names, so links hold. The ticket waits for a yes.
- Is a lagging clock acceptable? Or should a device refuse to write
  when its clock is far from athena's?
- Which devices write at launch? The phone, and the desktop web build.
  Athena agents write later, over the same HTTP.
- The phone needs the tailnet to sync, as LiveSync does today. Is that
  fine, or should athena be reachable another way?
- Should the first import run on the phone or on athena? We lean to
  athena, so the ids come from one place.
