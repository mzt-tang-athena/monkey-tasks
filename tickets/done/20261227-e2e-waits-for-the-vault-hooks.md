---
title: The web suite waits for the app's test hooks
created: 2026-12-27
priority: high
assignee: work-laptop
pr: 393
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

- [x] With the app's install of `__vault` delayed, both tests fail on main every time.
- [x] With the same delay, both tests pass at the fix.
- [x] No file in `app/e2e` reads a test hook past the helper, and lint refuses a new read.
- [x] `journal.spec.ts` passes 10 times in both motion modes on a busy host.
- [x] The Outcome says if a person can use the screen before the vault is ready.

## Outcome

`testHook` in `app/e2e/test-hooks.ts` waits until the app installs a
hook, then hands it over. Every helper and spec reads through it, and
lint refuses a direct read.

Waiting alone was not enough. React drops its first root render, and
that render had already made a vault and put it on `globalThis.__vault`.
The app then made a second one. A note written in that window went to a
vault no screen reads. `defaultAdapter()` now returns one vault for the
page on the web, as it does on a phone. Nothing on screen changes. The
app always showed the second vault, and now that is the only one.

I made the install one second late and ran both tests 40 times. Main
failed all 40, and the fix passed all 40.

On the web, nobody can use a screen before the vault is ready. The page
is empty until about 300 ms after the install. A phone has a short
window before the app reads the granted folder. A capture sent then
fails, keeps its text and offers Retry. The open ticket
`20261227-a-capture-waits-for-the-saved-folder` has it.
