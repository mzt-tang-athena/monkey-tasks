---
title: Cut the live tasks over to the database
created: 2026-12-15
priority: high
assignee:
pr:
depends: [20261214-tasks-read-from-the-db, 20261214-task-writes-on-the-db, 20261214-presses-and-alarms-on-the-db, 20261214-repeats-on-the-db]
---

## Spec
The reads and writes tickets leave the app on the database. This
ticket moves the live system over and ships it.

- Run the live import in athena-infra:
  `scripts/tasks-server-import.sh ~/vault/main`.
- Run the first export with `--adopt`. `docs/tasks-server.md` there
  has the steps.
- First launch after the update pulls the rows athena imported.
- The markdown copy appears in Obsidian on the desktop.
- The first export logs no edited copy.
- Copy the web build to athena and add its tailscale serve entry.
  See `docs/tasks-server.md` in athena-infra.
- Cut the release, then pass the phone checks on a real device.
- Fix the tasks-server role health assert. It races a fresh container
  start and failed once at "health: starting" on 2026-12-15. Add a wait.
- Final merge of `epic/20261214-tasks-on-the-db` into `main` with a
  merge commit.

## Acceptance
- [ ] The live import reports 0 failed notes
- [ ] The first export with `--adopt` logs no edited copy
- [ ] Obsidian on the desktop shows the markdown copy
- [ ] A phone pulls the imported rows on first launch
- [ ] The web build loads over https on the tailnet
- [ ] The release passes the phone pass
- [ ] The health assert waits for a fresh container
- [ ] The epic merges into main with a merge commit

## Outcome
(filled in before moving to done/)
