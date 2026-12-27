---
title: A first pull of any size lands on the web
created: 2026-12-28
priority: high
assignee: work-laptop
pr:
depends: [20261223-sync-card-reads-under-load]
---

## Spec

The PR 398 review found this, and `main` has it too. A first pull of 250
made-up tasks fails in the web app with "Array buffer allocation
failed". 100 tasks work. The next try then says "cannot start a
transaction within a transaction". A reload fails the same way.

Each synchronous call to the database worker makes a new 1 MiB shared
buffer for its answer. One change takes about 23 calls, and one page of
500 changes runs without a pause.

Say what the limit is, who meets it and why a failed pull never
recovers. Then make a pull of any size land.

## Acceptance

- [ ] A test fails every time on PR 398's head
- [ ] 250, 1000 and 5000 tasks land in the real web app
- [ ] An answer longer than the buffer arrives whole or says so
- [ ] A pull that fails partway goes on from where it stopped
- [ ] No retry, raised timeout or fixed wait

## Outcome

(filled in before moving to done/)
