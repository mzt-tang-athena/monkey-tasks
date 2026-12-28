---
title: The sync card reads its status under load
created: 2026-12-23
priority: normal
assignee:
pr:
depends: []
---

## Spec

`app/e2e/specs/web-db.spec.ts` failed twice in a full local web suite
for #355. The sync card showed "Unknown" where the test expects
"Never". Both tests pass alone, 7 of 7. No CI run has it yet.

`sync-card.tsx:77` and `:84` show "Unknown" while `useSyncStatus`
has no status, so the card had not read the database yet.

Suspected cause, a guess: one of two, and the fix differs.

- Slow: under load, the database worker opens or answers after the
  5 s expect timeout. Then find what makes the first read slow.
- Stuck: the first read fails or never returns, and the card stays on
  "Unknown" for good. A user would see that too, so fix the app.

Evidence from 2026-12-28, on main at 38418050, with no busy loops. It
fails near the start of a run. 20 short runs of `web-db.spec.ts
--repeat-each=5` failed 4 times, and one run of 2100 tests passed. The
failure traces show the worker script and the wasm file, each a 200 in
under 12 ms. The worker loaded, then never answered. Nothing listens for
its `error` event in `SQLiteModule.ts`. That points to stuck, not slow.

Reproduce on demand: run `web-db.spec.ts` with `--repeat-each=20
--workers=6` while 8 busy loops load the CPU. Log the worker's open
and first read times, and whether the status ever arrives.

## Acceptance

- [ ] The reproduction fails before the fix, at a recorded rate.
- [ ] Runtime evidence says slow or stuck, and names the cause.
- [ ] The same reproduction passes with 0 failures after the fix.
- [ ] No retry, raised timeout, `toPass` or fixed wait.

## Outcome

(filled in before moving to done/)
