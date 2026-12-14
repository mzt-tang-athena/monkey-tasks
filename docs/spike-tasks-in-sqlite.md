# Spike: tasks and lists in SQLite, synced to athena

Ticket `20261214-tasks-in-sqlite-spike`. Proposed ADR
`20261214-tasks-live-in-sqlite`. The prototypes are throwaway and live
in `spike/`. Evidence logs sit in
`~/code/monkey-tasks/worktrees/evidence-tasks-in-sqlite/`.

## Result

- **Recommendation: go, with our own small sync (variant A).**
- Tasks and lists move to SQLite on the phone, synced to athena.
  Journal and Inbox stay markdown.
- Obsidian gets a read-only copy that athena writes. It covers tasks
  and lists first. Deeds join with the deeds ticket.
- The web build is the desktop editor. No Obsidian plugin.
- The way back stays open. The export reads back as the same fields.
- The build is 13 small tickets, contracts first.

Labels on every number below: **measured** (ran here), **inferred**
(follows from a measured fact), **guess** (no evidence).

## What we built

| Piece | Where | Size |
| --- | --- | --- |
| Read the vault and parse with the real schemas | `spike/common/notes.mjs` | 120 lines |
| Variant A: clock, log, merge, client, server | `spike/a-own-sync/` | about 250 lines |
| Variant A: proofs and benchmarks | `spike/a-own-sync/*.mjs` | 7 scripts |
| Variant B: Evolu with a self-hosted relay | `spike/b-evolu/` | 10 scripts, 3 vendored files |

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
- **Next repeat.** The next row's id comes from the task's id and the
  next due. Two devices that tick one task for one due day make the
  same row. Two different due days make two rows.
- **Server.** Node and `node:sqlite`. 51 lines. It keeps the feed and
  the merged tables, so an agent reads plain rows at `/tasks`.

### Merge proof (measured)

Two clients and a server, each with its own SQLite file. The clients
edit offline, then sync. All three end equal in every case below.
Full output: `spike/a-own-sync/merge-proof.txt`.

| # | Case | End state | Result |
| --- | --- | --- | --- |
| 1 | Phone sets `due`, desktop sets `title` | both edits kept | pass |
| 2 | Both set `title` | the later stamp wins on all three | pass |
| 3 | Phone deletes, desktop edits `due` | row deleted, edit kept, restore works | pass |
| 4 | Desktop clock 10 min behind, edits last | the earlier real edit wins | known limit |
| 5 | Both tick one repeating task | one next row per due day, not two | pass |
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

No note outside `Tasks/` and `Deeds/` links to a task. Deeds are
different. Outside `Deeds/`, 41 links from 20 notes point at deeds:

| Folder | Links | Notes |
| --- | --- | --- |
| Journal | 15 | 1 |
| Notes | 22 | 17 |
| References | 3 | 1 |
| Agents | 1 | 1 |

That decides the deed question below.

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

Versions: `@evolu/common` 8.30, `@evolu/nodejs` 4.6.1,
`@evolu/relay` 4.3.7. Evolu keeps per-column last write wins, end to
end encrypted. A relay stores ciphertext. Full output:
`evidence-tasks-in-sqlite/b-evolu/`.

What ran (measured, Node on this PC, no Hermes, no phone):

| Check | Result |
| --- | --- |
| Import of the live vault | 107 tasks, 1 list, 0 parse failures, 2.8 s |
| Export and re-parse | 107 of 107 fields equal. 9 byte-identical |
| Headless reader on an empty db | all 107 tasks and the list in 0.8 s |
| Different columns edited offline | both edits kept |
| Same column edited offline | the later stamp wins on both |
| Delete against an edit | row stays deleted and keeps the edit |
| Clock 4 min behind, edits later | the earlier real edit wins |
| Clock 4 min behind, edits after seeing the other | the skewed client wins |
| Clock 10 min behind | the client sees 0 rows. 21 changes sit in quarantine |

Tick and press cost, 30 fresh processes each (measured):

| Operation | Open | Read | Write | Total (p50 / p95) |
| --- | --- | --- | --- | --- |
| Press: set `due`, `reminders` | 64.5 | 6.1 | 35.6 | 106.8 / 119.7 |
| Tick on a repeat | 61.8 | 6.0 | 47.4 | 115.4 / 152.3 |
| Tick, no repeat | 65.3 | 6.0 | 34.1 | 106.3 / 118.5 |

- The same row for variant A is 5.6 to 7.7 ms total. Evolu's write
  runs encrypted, through a worker, with a re-query. Its open creates
  the database object and takes about 60 ms.
- Node needs about 430 ms to load Evolu's modules before the clock
  starts. Hermes loads bytecode, so it may be faster (guess).
- Child process memory is about 99 MB.
- **Durability.** A `SIGKILL` right after `update()` returned kept
  the change 0 times in 10. After `onSuccess` it kept it 10 of 10.
  A press must wait for `onSuccess` before it ends the task. Variant
  A commits before it returns.

Relay and growth (measured):

- Idle memory 98 MB. The file is 245 KB after the import.
- One edit adds 113 bytes of ciphertext, about 330 bytes on disk.
- The client keeps one history row per changed column forever. 201
  edits to one task left 621 rows. Nothing compacts.
- The relay admits anyone who names the owner id. The write key
  cannot rotate, and the docs offer no access control. athena would
  bind it to the tailnet.

What a real Expo build would need (from docs and package source, not
built):

- **Expo web breaks.** `@evolu/react-native` throws on import under
  Metro web. The web preview and the Playwright suite need a second
  storage path. This is the largest cost.
- **TypeScript 7.** The docs ask for it, and for
  `exactOptionalPropertyTypes`, which the app does not set. The app
  pins 6.0. The prototype never type checked, so we cannot say 6.0
  fails.
- **Native rebuild.** Expo Go and OTA cannot load the module.
- **Headless press.** The database path comes from the React
  application context, so a no-screen task should open it. Not
  proven. One connection per file per process, so a screen and a
  headless runtime can collide for up to 10 s.
- **No Node client.** `@evolu/nodejs` ships the relay and a driver.
  Our harness copies three files out of the React Native package.
  athena's reader and exporter would rest on that.
- **The key is the data.** The mnemonic reads and writes everything.
  athena must hold it to write the copy or serve an agent.
  A read-only owner exists in the API. We did not try it.
- **No clock slack.** Drift above 5 minutes is not configurable.
  Variant A accepts any clock and carries the limit as a risk.
- **Append-only schema.** A released column cannot rename or change.
  The five dangling links stay as names.

Verdict: Evolu merges as well as variant A and encrypts. We would not
maintain it. It costs the web build and the clock rule. It also needs
a relay we cannot read and a client on athena that holds the key.

## What athena runs and its upkeep

| | Variant A | Variant B |
| --- | --- | --- |
| Process | one Node container, our code | the `evoluhq/relay` container |
| Plus | an export timer | an Evolu client for the copy and agents |
| Data | readable rows in SQLite, 0.75 MB | ciphertext, 245 KB, history forever |
| Memory | under the spike's 113 MiB for two clients and a server (guess: 50 MiB) | 98 MB idle, measured |
| Network | tailnet IP only, bearer token | tailnet IP only. No auth of its own |
| Secret | a token in a 0600 `.env` | the mnemonic, which can also write |
| Backup | nightly `sqlite3 .backup` | the same, of ciphertext |
| Upkeep | weekly compaction, our code, our bugs | relay upgrades, a client harness that breaks on upgrade |
| Health | healthchecks ping, as LiveSync | the same, plus a restarter on crash |

athena already runs LiveSync, ntfy and healthchecks as compose services
on the tailnet. Either variant follows that pattern
(`athena-infra/compose/livesync`). The phone then needs the tailnet to
sync, as LiveSync needs it now.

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
| Deeds | 61 notes. 41 links from 20 notes | move later. The copy adds them with the deeds ticket |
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
| Atomic tick and next row | no | yes | yes, after `onSuccess` | yes | yes |
| Central data readable by agents | markdown | rows over HTTP | needs an Evolu client holding the key | rows in Postgres | SQLite file |
| Moving parts on athena | CouchDB, as now | 1 process | 1 relay and 1 client | 3 or more | cloud, or a dev server |
| Code we own | little | about 250 lines in the spike | schema glue and an athena client | backend and rules | little |
| Web build and e2e | works | works, needs wasm headers | breaks, needs a second path | works | unknown |
| Clock rule | n/a | any clock, skew risk | 5 min cap, fixed | ours | n/a |
| Maturity | known | ours, young | young on React Native | mature | beta |

## Recommendation

Go with variant A. The order:

1. Contracts first: row and change schemas, then the sync core. Two
   tickets, in the contracts repo.
2. The database in the app, import and export. Measure on the emulator.
3. The athena server and the markdown copy. Then the sync client.
4. The web build on the database, so e2e can run there.
5. Cut reads over. Then writes. Then presses, alarms and repeats.
6. Deeds, and the cleanup that deletes the old paths.

Why this, and not the options:

- The shared-file bug class does not go away on markdown. The lane
  closes most of it. LiveSync's late pickup and the SAF cost stay.
- Variant B merges the same way. Its gain is code we do not own.
  Its costs are real. It has no Expo web and wants TypeScript 7.
  A write is durable only after a callback. The clock cap stays
  at 5 minutes. The relay cannot read the data, so athena needs a
  client that holds the key.
- The sync we own is about 250 lines. One user has about 100 rows.

Risks to watch:

- Clock skew (case 4). The guard in the sync core ticket covers a
  clock far ahead. The clock offset to athena covers a clock behind.
  The spike did not build the offset, so case 4 stays a known limit.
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

- Do deeds move with tasks? 20 notes link to deeds by name, 41 links
  in all. The export keeps the names, so links hold. The read-only
  copy covers tasks and lists first. Deeds stay markdown until the
  deeds ticket, so no note has two writers. That ticket waits for a yes.
- Is a lagging clock acceptable? Decided: no. Each sync learns the
  offset to athena's clock and stamps with the corrected time.
- Which devices write at launch? The phone, and the desktop web build.
  Athena agents write later, over the same HTTP.
- The phone needs the tailnet to sync, as LiveSync does today. Decided:
  sync rides the tailnet.
- Should the first import run on the phone or on athena? Decided:
  athena, so the ids come from one place.
