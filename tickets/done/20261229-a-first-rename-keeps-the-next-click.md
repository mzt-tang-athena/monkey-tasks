---
title: A first rename on the web keeps the next click
created: 2026-12-29
priority: high
assignee: work-laptop
pr: 430
depends: []
---

## Spec

On the web, the first rename of a session opens a browser alert. It opens
on mouse down, when the name field loses focus. The browser then drops
the click that caused it. A user who types a name and clicks Close sees
the alert, and the sheet stays open.

`drafts.spec.ts` closes the sheet with Escape to avoid this.

The tick goes the same way. The name saves and the task stays open. CI
run 53179985600 went red on it, in `drafts.spec.ts` "a tick saves the
name typed before it".

## Acceptance

- [x] One click on Close after a first rename closes the sheet.
- [x] One click on the tick after a first rename ticks the task.
- [x] The notice about renames still shows once.
- [x] `drafts.spec.ts` clicks Close.

## Outcome

The web shows the notice as a toast once the sheet has closed. No browser
alert opens, so nothing stands between mouse down and mouse up. The toast
waits for the close because over the open sheet it could take a click
too. It shows only when the rename landed. Android keeps its dialog.
`android-typed-drafts.sh` ticks a renamed task there.

The sheet of PR 155 first opened the alert on mouse down. Every release
up to 1.5.3 has the fault. The name saved, but the click did nothing. A
tick did not tick, and Close did not close.

In the browser tests the mouse goes down and up in one burst. The test
fails only when the alert opens before the mouse up arrives. Under load
it failed 33 of 360 runs on `main`. The heads of PR 416 and PR 420 failed
31 and 28 of 360, so neither PR is the cause. The new tests hold the
alert open while the mouse goes up, as a hand does. They failed 10 of 10
runs on `main`.
