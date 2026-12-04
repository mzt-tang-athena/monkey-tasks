# CI installs the cached browser, not apt

- **Status:** accepted
- **Date:** 2026-12-04

## Context

The e2e-web job installs Chromium with `npx playwright install --with-deps
chromium`. The browser cache restores the browser, but `--with-deps` runs
apt on every job. On 2026-12-04 a slow Ubuntu mirror spent 9 minutes 56
seconds on that step. The job's 20 minute cap then cancelled the run with
41 of 681 tests left. The tests were on pace. The setup was the cause
(ticket 20261204-e2e-web-sheet-drag-and-a-hung-run).

The runner image already carries Chromium's system libraries, as it
carries Chrome's. The step upgraded a few of them and installed fonts.
The suite's sample notes use no non-Latin text.

On this PR, run 47291429814 passed 673 tests in 11.5 minutes on
`ubuntu-26.04`. It had no apt step and a browser cache hit.

## Decision

The job runs `npx playwright install chromium`. The browser cache still
follows `app/package-lock.json`. We do not run apt on every job.

## Consequences

Setup drops from up to 10 minutes to seconds on a cache hit. A slow apt
mirror can no longer eat the test job's cap.

A runner image that loses a library fails at browser launch, loudly, on
the first test. The fix is to add the library back or return to
`--with-deps`.

## Alternatives we rejected

Raise `timeout-minutes`. It hides the slow step and costs more minutes
when a test hangs.

Split install and test into two jobs. It pays a second checkout and
`npm ci`, and the install job can still stall.
