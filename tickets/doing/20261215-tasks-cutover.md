---
title: Cut the live tasks over to the database
created: 2026-12-15
priority: high
assignee: omp
pr:
depends: [20261214-tasks-read-from-the-db, 20261214-task-writes-on-the-db, 20261214-presses-and-alarms-on-the-db, 20261214-repeats-on-the-db, 20261214-deeds-into-the-db, 20261216-web-pull-runs-out-of-shared-memory]
---

## Spec
The reads and writes tickets leave the app on the database. This
ticket moves the live system over and ships it.

- Run the live import in athena-infra.
- The command is `scripts/tasks-server-import.sh ~/vault/main`.
- Run the first export with `--adopt`.
- `docs/tasks-server.md` there has the steps.
- First launch after the update pulls the rows athena imported.
- The markdown copy appears in Obsidian on the desktop.
- The first export logs no edited copy.
- Copy the web build to athena and add its tailscale serve entry.
- See `docs/tasks-server.md` in athena-infra.
- First launch after the cutover clears the old alarm state.
- It cancels every scheduled ring.
- It clears old press, ack and failure records.
- It plans the alarms again from the database.
- We migrate no id. Old records name notes by uri.
- Bump the vendored schema in athena's tasks-server to 0.11.0.
- `jobs.mjs:101` and its test read `report.skipped`. Drop that read.
- Do it before any phone pushes a quest or series change.
- A 0.10.0 server rejects those kinds, so athena upgrades first.
- Cut the release, then pass the phone checks on a real device.
- Fix the tasks-server role health assert.
- It races a fresh container start. It failed once at
  "health: starting" on 2026-12-15. Add a wait.
- Final merge of the epic into `main` with a merge commit.
- The epic branch is `epic/20261214-tasks-on-the-db`.

## Acceptance
- [ ] The live import reports 0 failed notes
- [ ] The first export with `--adopt` logs no edited copy
- [ ] Obsidian on the desktop shows the markdown copy
- [ ] A phone pulls the imported rows on first launch
- [ ] The first launch cancels every old ring and record
- [ ] Rings after the update carry database ids, and Done works
- [ ] The web build loads over https on the tailnet
- [ ] The release passes the phone pass
- [ ] Athena runs schemas 0.11.0 before the first phone push
- [ ] The health assert waits for a fresh container
- [ ] The epic merges into main with a merge commit

## Outcome
(filled in before moving to done/)
