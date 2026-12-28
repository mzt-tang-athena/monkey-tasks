---
title: A first open on a full disk recovers
created: 2026-12-29
priority: low
assignee: work-laptop
pr: 405
depends: [20261228-sync-recovers-from-a-full-disk]
---

## Spec

Only the web build has this, and `main` has it too. The review of PR 405
found it.

Open the app for the first time with 2048 or 3500 bytes of storage left.
The start fails, as it should. Then free some space and reload. Each
later start still fails with "Error code 14: unable to open database
file". Only clearing the site's data helps. With 1 or 6000 bytes left the
next start works.

The cause: the storage layer in `expo-sqlite` keeps a set of six files.
It makes them only when it finds none. A start that stops after the first
file leaves a set of one. SQLite needs two.

Reproduce it in Playwright with CDP's `Storage.overrideQuotaForOrigin`,
before the first open.

## Acceptance

- [x] A first open that fails at any file change opens after a reload
- [x] It also opens in the same page

## Outcome

Each start now fills the set up to six files. One line in
`app/src/lib/task-db/browser-files.ts` does it. A unit test refuses each
file change of a first start in turn. It then opens the database in the
same page and after a reload.
