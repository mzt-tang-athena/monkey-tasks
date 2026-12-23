---
title: Pager origin layout flake
created: 2026-12-22
priority: normal
assignee: work-laptop
pr:
depends: []
---

## Spec

`pagers.spec.ts:1186` ("a page lays out at the pager's origin") read
x=10 where it expected 0 on #346's first CI run. A rerun of the same
head passed. The test reads the layout once without retrying.

Make the test wait for a settled layout before it reads the origin.

## Acceptance

- [ ] The test waits for a settled layout.
- [ ] 20 repeat runs of the test pass.

## Outcome

(filled in before moving to done/)
