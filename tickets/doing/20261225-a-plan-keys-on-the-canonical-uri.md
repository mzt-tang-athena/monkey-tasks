---
title: A plan keys on the canonical uri
created: 2026-12-25
priority: low
assignee: work-laptop
pr: 380
depends: []
---

## Spec

`plannedFile` in `app/src/lib/vault/planned-writes.ts` names a plan
file after `fingerprint(uri)`, with the uri as the caller spelled it.
Two spellings of one note then keep two plans. A save under one
spelling leaves the plan kept under the other. The heal can then
write that older plan over a newer whole note.

Key the plan file on `canonicalDocumentUri(uri)` from
`app/src/lib/vault/document-uri.ts`. `keepPlannedWrite` and
`dropPlannedWrite` both go through `plannedFile`, so both follow.
A plan left under the old key still heals at the next start. The
heal reads the uri stored inside the plan.

Found in the review of PR #377.

## Acceptance

- [ ] A save under a second spelling of a note replaces the plan
  kept under the first. A test on the fake SAF provider fails
  before the change.
- [ ] A plan file left under the old key still heals its note.

## Outcome
