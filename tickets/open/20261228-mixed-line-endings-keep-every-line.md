---
title: A note with mixed or CR line endings keeps every line
created: 2026-12-28
priority: low
assignee:
pr:
depends: [20261228-an-inbox-edit-survives-a-new-activity]
---

## Spec

An Inbox save keeps the endings of the lines that the user left alone.
Two rare kinds of note break that. Notes with only LF or only CRLF
endings are fine. `typedBody` in `app/src/lib/inbox-notes/body-text.ts`
has both causes.

**A blank line vanishes in a note with only CR endings.** Open a note
that holds `a\rb\rc`, and type a blank line after `a`. The save writes
`a\r\nb\rc`. The new line gets `\n`, because `eol` knows only LF and
CRLF. The kept `\r` and the new `\n` then join into one break.

**Other lines change their endings in a mixed note edited in two
places.** Open a note that holds `a\r\nb\nc\r\nd\n`. Add a line `x` on
top, and change `d` to `d2`. The save writes
`x\r\na\nb\r\nc\nd2\r\n`. The words are right, but `a`, `b` and `c` take
the ending of the old line with the same number. The code compares the
text only for the lines after the last change.

One way: give a new line the note's own ending, CR included. Then match
the old and new lines with a line diff.

## Acceptance

- [ ] The field shows the typed text again after a save, for any endings
- [ ] Each line that keeps its text keeps its ending, after two edits
- [ ] A property test covers LF, CRLF, CR and mixed notes

## Outcome

(filled in before moving to done/)
