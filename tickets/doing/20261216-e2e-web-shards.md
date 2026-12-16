---
title: Split CI e2e-web into two shards
created: 2026-12-16
priority: high
assignee: omp
pr:
depends: []
---

## Spec

The e2e-web job runs about 19 to 20 minutes against its 20 minute
limit. The limit cancelled 4 of 5 recent runs on one branch
with no failed test. Raising the limit only hides the growth.

Run the job as a matrix of Playwright shards. Keep the job id
`e2e-web`, so the check names stay recognizable. Each shard exports
the web build itself. That is the simplest path, and the export is a
small share of the run. Two shards to start: the suite is one long
serial cost, so halving it leaves each shard near 10 minutes.

"CI's e2e-web green" means every shard is green.

## Acceptance
- [ ] ci.yml e2e-web is a 2 shard matrix, limit stays 20 minutes
- [ ] Docs and skills name the shards where they name e2e-web
- [ ] Both shards green on the PR's CI, each well under 20 minutes

## Outcome
(filled in before moving to done/)
