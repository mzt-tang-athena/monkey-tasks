---
title: CI takes the cached Vale install
created: 2026-12-23
priority: low
assignee:
pr:
depends: []
---

## Spec

Depends on project-template ticket
`20261223-ci-installs-vale-from-the-cache`.

The docs job in `.github/workflows/ci.yml` downloads Vale from GitHub
releases on every run. On 2026-11-08 two runs failed in "Install
vale" when the download answered 502 and 503: 42472019440 and
42472044857. A rerun would pass, so the failure says nothing about
the change under test.

Take the template's install step once it ships, as the template's
`docs/guides/adopt-the-template.md` says.

## Acceptance

- [ ] The docs job installs Vale the template's way.
- [ ] A run with the cache warm makes no request to GitHub releases.
- [ ] The docs job still fails on a Vale finding.

## Outcome

(filled in before moving to done/)
