---
title: A note round trip keeps every untouched byte
created: 2026-12-21
priority: normal
assignee: work-laptop
pr: 363
depends: []
---

## Spec

Nine past bugs were saves that changed bytes the user never touched.
Examples: a quote that gained a backslash, `- - x` saved as `- x`, a
lost indent. LiveSync's own merge works only when untouched bytes stay the
same.

Known risks in the Journal and Inbox paths today:

- An edited bullet loses a nested indent and trailing spaces.
- `updateProperty` rewrites frontmatter as LF in a CRLF note.
- A BOM defeats `frontmatterSpan`.
- NFC and NFD forms of one line never match in the merge.
- `* x` and `+ x` end a block.

- Add property tests. For any note and any edit, each line the edit
  skips keeps its bytes and its line ending.
- Generate notes with CRLF, mixed endings, a BOM, NFD text, nested
  bullets, other markers and no final newline.
- Fix what the tests find in the paths that stay on markdown.

## Acceptance

- [x] Property tests cover the Journal and the Inbox serializers.
- [x] Each case above has a fixed seed that passes.
- [x] The tests run in `make ci`.

## Outcome

PR 363 adds the repo's first property tests, with fast-check, and fixes
the seven bugs they found.

- `src/testing/note-arbitraries.ts` builds notes from a typed shape.
  It covers frontmatter, a BOM, time blocks, and nested and dash
  bullets. It adds tasks, `* x` lines after a block, NFC and NFD text,
  mixed endings, and no final newline.
- `round-trip.test.ts` in `lib/journal`, `lib/inbox-notes` and
  `lib/vault` drive the real read and write paths on a memory vault.
  The Journal checks cover the read, an unchanged save and a block
  edit. They also cover a second save, an append, and a merge into a
  note another app renormalized.
- Each property runs 1000 times on seed 20261221 in `make ci`.
  `npm run test:property` takes `PROPERTY_RUNS` and `PROPERTY_SEED`.
- Found and fixed, each with a named case:
  - A line added under a last line with no break joined it.
  - A kept line took the ending of the line after it.
  - A changed bullet lost its indent and trailing spaces.
  - A BOM hid the frontmatter from the Journal and the Inbox.
  - An Inbox body typed under a fence at the end of the file joined
    the fence.
  - A merge missed a line another app saved in the other Unicode form.
  - `updateProperty` wrote LF into a CRLF note's frontmatter.
- `* x` and `+ x` still end a block. That is the grammar, and the
  tests show the lines after it keep their bytes.
