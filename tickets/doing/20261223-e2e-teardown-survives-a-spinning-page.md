---
title: E2E teardown survives a spinning page
created: 2026-12-23
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

PR #337 made the `page` fixture in `app/e2e/fixtures.ts` attach a CDP
debugger session to every page and `await debug.detach()` at teardown.
The page's renderer answers `Debugger.detach`. On a renderer
stuck in a script that never yields, the detach never returns, so the
test fails with `Tearing down "page" exceeded the test timeout of
30000ms`. Main stays green only because its one spinning spec,
`stall-stack.spec.ts`, closes its own page. PR #338's
`hang-report.spec.ts` ("a script that never yields") fails against
main for this reason.

What the fixture owns, and the order teardown releases it:

| Owned | Made by | Released by |
| --- | --- | --- |
| the page | Playwright's `page` fixture | the base fixture, after ours |
| the CDP session | `attachStallDebugger` | a bounded detach, else the page or context close |
| the attachment | `testInfo.attach` | read before the session goes |

Teardown order: read the stalled stack, attach it, try to detach with a
time limit, return. The base fixture then closes the page and the
context, which ends any session the detach did not.

- Bound `debug.detach()` with a time limit. Never await it past teardown.
- Add a spec that spins the renderer and does not close its own page.
- Prove the spec fails on main without the fix and passes with it.

## Acceptance

- [ ] The new spec fails on main with the teardown timeout.
- [ ] The same spec passes with the fix.
- [ ] The full e2e-web suite passes locally and in CI, both shards.
- [ ] `scripts/gate.sh full` passes, with `test-heavy` left to athena.

## Outcome

(filled in before moving to done/)
