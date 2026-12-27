---
title: The web suite waits for the app's test hooks
created: 2026-12-27
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

`page.goto` returns at the load event. React renders after it, and the
first render of `VaultProvider` puts `globalThis.__vault` on the page.
A helper in `app/e2e/vault.ts` that reads the vault before that render
throws `the web build has no vault test hooks`. `expect.poll` does not
help. It passes on an error its callback throws.

The web shards failed on it three times on 2026-12-27:

- Runs 52028093541 and 52068882270 on main, at `journal.spec.ts:1035`.
- Run 52075555537 on #389, at `journal.spec.ts:984`.

Both tests read the note right after a second `page.goto("/")`.

Six reads in the specs use `globalThis.__vault?.` instead. With no hook
they do nothing, and the test goes on as if the vault had changed.

- Wait for the hook in one helper. Wait on the hook, not on time.
- Send every read of `__vault`, `__crash` and `__setTheme` through it.
- Add a lint rule that refuses a direct read in `app/e2e`.
- Raise no timeout, and add no sleep and no retry.

## Acceptance

- [ ] With the app's install of `__vault` delayed, both tests fail on main every time.
- [ ] With the same delay, both tests pass at the fix.
- [ ] No file in `app/e2e` reads a test hook past the helper, and lint refuses a new read.
- [ ] `journal.spec.ts` passes 10 times in both motion modes on a busy host.
- [ ] The Outcome says if a person can use the screen before the vault is ready.

## Outcome
