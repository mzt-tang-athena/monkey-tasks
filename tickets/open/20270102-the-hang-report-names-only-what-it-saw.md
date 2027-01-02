---
title: The hang report names only what it saw
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

Two readings of the compositor in `app/e2e/hang-report.ts` claim more
than the trace holds. Ticket `20261126-pager-setup-hang` reads them to
judge its fix.

- A page that closed reads `compositor silent`. The trace holds no event,
  and `compositorIn` answers `silent` for none. It should read `unread`.
- One pending sample is enough to read `waits for tiles`. `compositorIn`
  asks that every sample of a process waits, and one sample passes that.

Reproduction: call `compositorIn` with one scheduler event that has a
pending tree. It answers `waits for tiles`. Close a page and read its
report for the first.

## Acceptance

- [ ] A closed page reads `compositor unread`
- [ ] A page with a busy main thread still reads `compositor silent`
- [ ] One pending sample does not read `waits for tiles`
- [ ] `hang-report.spec.ts` holds both cases

## Outcome

(filled in before moving to done/)
