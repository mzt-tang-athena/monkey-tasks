---
title: A note round trip keeps every untouched byte
created: 2026-12-21
priority: normal
assignee: work-laptop
pr:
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

- [ ] Property tests cover the Journal and the Inbox serializers.
- [ ] Each case above has a fixed seed that passes.
- [ ] The tests run in `make ci`.

## Outcome
