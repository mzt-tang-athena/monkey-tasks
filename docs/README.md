# Docs

The index of every doc in this repo. The layout is in
[the docs reference](reference/docs.md).

## Guides

- [Run the app and its tests](guides/run-the-app.md): install, start
  the app, and run the unit and end-to-end tests
- [Run the commit checks and the gate](guides/commit-checks-and-the-gate.md):
  the hooks, the prose lint, and the local gate
- [Install the app on a phone](guides/install-on-a-phone.md): the APK
  from a runner or this machine, and the dev client
- [Cut a release](guides/cut-a-release.md): the release script and its
  checks
- [Make and keep the release key](guides/keep-the-release-key.md): the
  owner's steps for the key, its backups, its loss and the one reinstall
- [Check the vault](guides/check-the-vault.md): what the app reads, and
  the vault check
- [Seed and drive the preview's vault](guides/preview-vault.md): the
  sample seeds and the test hooks
- [Simulate the vault](guides/simulate-the-vault.md): outside writers,
  a seeded scheduler and the invariants
- [Use the shared toolchain](guides/toolchain.md): the package token,
  prose lint, the gate, template sync, hooks, and the docs check

## Reference

- [Architecture](reference/architecture.md): the stack, the vault
  folders, writes, reminders, the task database and sync
- [Code layout](reference/layout.md): the folders in `app/src` and the
  import zones
- [Shared UI](reference/shared-ui.md): the primitives, hooks, theme,
  gallery and icons
- [Tabs and screens](reference/screens.md): the tab bar, Lists, the task
  editor, the command pane and Settings
- [Planner](reference/planner.md): the pieces of the planner
- [Journal](reference/journal.md): how the Journal reads and writes the
  daily note
- [Inbox Notes](reference/inbox-notes.md): how the Inbox tab reads and
  saves its notes
- [Write paths](reference/write-paths.md): every path that writes a note
- [LiveSync notes](reference/livesync.md): how LiveSync treats a file the
  app wrote
- [Agent rules](reference/agent-rules.md): the rules every home repo
  shares
- [Docs convention](reference/docs.md): the README sections and the
  `docs/` layout
- [Shared files](reference/shared-files.md): what each synced file does

## Direction

- [Roadmap](roadmap.md): the themes this app works toward

## History

Retired docs, kept for the record.

- [Epic 0047 handover](history/epic-0047-handover.md): how the
  refactor and motion epic moved between machines
- [Tasks in SQLite spike](history/spike-tasks-in-sqlite.md): the spike
  report behind ADR `20261214-tasks-live-in-sqlite`

## Elsewhere

- [Changelog](../CHANGELOG.md): what each release changed
- [Verify skill features](../.claude/skills/verify-monkey-tasks/features/README.md):
  the feature notes the verify skill reads

## Decisions

- [Decision record](adr/): one ADR per decision
