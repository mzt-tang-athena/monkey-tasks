---
title: A full disk warns while you type
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261227-typed-text-survives-a-new-activity]
---

## Spec

`keepDraft` returns false when the phone cannot write the draft file.
Only a start reads that answer. While the user types, the file keeps an
older text and the app says nothing. A kill then brings back the older
text. The Journal's kept lines use the same store and have the same gap.

Say it once in the open sheet, and stop when a write works again. The
save itself still goes to the vault.

## Acceptance

- [ ] A failed draft write shows one message in the sheet.
- [ ] The message goes once a write works.
- [ ] The Journal does the same for a kept line.

## Outcome
