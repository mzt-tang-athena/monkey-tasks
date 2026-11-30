---
title: The Journal's @ finds a reference, and food comes from it
created: 2026-11-27
priority: normal
assignee:
pr:
depends: [20261127-journal-writes-on-the-page]
---

## Spec

Build the reference half of ADR `20261127-journal-tap-to-write`.

- `@` plus letters lists matching `References/` notes, five at most.
  Reuse `lib/references/search.ts`, so ingredients match too.
- A bare `@` lists references in name order. Today the search returns
  nothing for an empty query, so that case is new.
- A pick writes `[[name]]` in place of the typed text.
- No match keeps the text. The list never creates a note.
- A line that links a food reference gets `#food` on save.
- Add on this tab starts a session with `@` typed. That `@` counts
  as no typing: the time waits for the next letter, and a session
  holding only it writes nothing.
- New lines get no `Ate:`. Old `Ate` lines still show and count.

Ask the operator first which property marks a food reference. The
vault has no `[[foods]]` type. Its 13 recipes carry `types` holding
`[[recipes]]` and a `food types` field. Amend the ADR with the answer,
and fix the sample vault's `kind: "[[foods]]"` to match.

## Acceptance

- [ ] `@oat` lists `oatmeal`; a pick writes `[[oatmeal]]`.
- [ ] A line linking a food reference saves with `#food`.
- [ ] A line with no food link saves with no tag.
- [ ] Add opens a session with the list showing.
- [ ] Add, then keyboard down with nothing typed, writes nothing.
- [ ] Emulator frames of the list above the keyboard.

## Outcome

(filled in before moving to done/)
