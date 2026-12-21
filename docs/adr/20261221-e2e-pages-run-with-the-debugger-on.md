# E2E pages run with the debugger on

- **Status:** accepted
- **Date:** 2026-12-21

## Context

Since 2026-11-26, CI's web suite stalls about once in 100 runs. A
press waits 30 s and the test times out. Four runs show it: three at
the sort button and one at a row. Each call log stops at a step that
needs the page's main thread, such as "scrolling into view if
needed". The page stopped answering.

A trace shows the last frame and the stuck action. It does not show
what the page's script was doing. No lane reproduced the stall on its
own machine. Ticket 20261210-reorder-sort-press-flake ran about 4,000
setups here and 3,440 on CI with no stall.

A spinning main thread also ignores a new CDP domain. Turning the
debugger on after the stall hangs too. Only a debugger that was on
before can pause the script.

## Decision

Every page in the suite turns on the debugger at the start. A test
that times out pauses the page's script and attaches the stack, with
the source around each frame. We rejected a probe run on demand: the
stall is too rare to catch on request.

## Consequences

The next stall on CI names the function that held the page. The
report prints with the failure, so a lane needs no trace to read it.

The debugger adds one CDP session per page. The full suite ran with it
in the same time as before. A `debugger` statement in the bundle would
now pause a page, and the bundle holds none today.

The export minifies the bundle, so a frame names a short function. Its source
excerpt and position point into that commit's export.
