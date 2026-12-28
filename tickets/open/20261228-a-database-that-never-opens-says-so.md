---
title: A database that never opens says so
created: 2026-12-28
priority: low
assignee:
pr:
depends: []
---

## Spec

The PR 398 review led to this. Only the web build has it, and only an
injected hang has reached it.

The page opens the task database with one asynchronous call. The worker
loads its script and the WebAssembly before it answers. If it hangs
there, nothing times out. The sync card keeps "Unknown" with the error
"None". The page stays usable, and `main` did the same before PR 398.

PR 398 covers the synchronous calls that follow, with a 15 second limit.
That limit does not fit here. On a slow network the script and the
WebAssembly can take longer than 15 seconds. That is not a fault.

One way: have the worker say when it has loaded, then limit only the
time after that. From 58.0.18, `expo-sqlite` posts a `workerReady`
message that does this. Check it after the SDK moves, in PR 335.

## Acceptance

- [ ] A worker that hangs in its first call shows an error on the card
- [ ] A slow load of the script or the WebAssembly still opens
- [ ] A spec injects each one

## Outcome

(filled in before moving to done/)
