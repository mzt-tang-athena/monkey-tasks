---
title: Adopt the docs convention
created: 2026-12-22
priority: normal
assignee: work-laptop
pr: 348
depends: []
---

## Spec

project-template `cf4c698` sets one docs convention for every home
repo. `docs/reference/docs.md` there holds the rules, and
`scripts/check-doc-layout.sh` checks them. The README holds at most
150 lines, in four sections: Status, Quick start, Develop and Docs.
Guides, reference pages, the roadmap and retired docs live under
`docs/`, and `docs/README.md` indexes them.

This README has 845 lines. It mixes how-to steps, feature maps, a
done list and the work queue. Follow the template's
`docs/guides/adopt-the-template.md`:

1. Move this repo's own rules out of `tickets/README.md` and
   `docs/adr/adr-template.md` into `AGENTS.md`. The phone-line bullet
   rule is one. The sync replaces both files.
2. Sync twice from the template. The template's checker is
   `check-doc-layout`. This repo's `check-docs` (a Vale lint of
   changed markdown) stays beside it.
3. Cut the README to Title, Status, Quick start, Develop and Docs.
   Move the how-to sections into `docs/guides/`, the feature maps
   into `docs/reference/`, and Plan and Next into `docs/roadmap.md`
   as themes. Shipped history stays in `tickets/done/` and
   `CHANGELOG.md`.
4. Index every doc in `docs/README.md`. Fix the broken link in
   `docs/epic-0047-handover.md`.

Keep every fact that is still true. The public README still tells a
newcomer what the app is and how to run it.

## Acceptance
- [x] `scripts/check-doc-layout.sh` prints `docs: ok`
- [x] `make lint` passes, with check-docs and the changelog check
- [x] README has at most 150 lines and the four sections
- [x] Every relative link in every markdown file resolves
- [x] The repo's own ticket and ADR rules live in `AGENTS.md`
- [ ] `scripts/gate.sh full` passes, and CI is green

## Outcome

PR 348. The README has 70 lines and the four sections.

- Six guides and seven reference pages hold the old sections.
- `docs/roadmap.md` holds the themes. `docs/README.md` indexes all.
- The handover and the SQLite spike moved to `docs/history/`.
- The phone-line bullet rule moved to `AGENTS.md`.
- CI's docs job runs the layout check and its test.
- Stale facts fixed: Dock reads, seeds, features, planner hooks.

The full gate passed every step up to `test-heavy` on macOS.
`test-heavy` needs Linux, so athena runs it. The last box waits
on that run.
