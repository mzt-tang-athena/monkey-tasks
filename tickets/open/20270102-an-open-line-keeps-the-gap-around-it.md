---
title: An open Journal line keeps the gap around it
created: 2027-01-02
priority: normal
assignee:
pr:
depends: []
---

## Spec

A tap on a Journal entry moves the rows below it up by one rule, 28 dp.
An emulator run on 2027-01-02 found it on 1.5.3.

To see it on an emulator, give the day this note and a done task below
it:

```
9:00
- Woke up early

12:40
- Lunch with others
```

Tap "Lunch with others". The top of the done row below it went from
986 px to 912 px. On a Pixel 7 that is 28 dp.

The likely cause is in `journal-paper.tsx`. This comes from the code, and
no test proves it yet. The rows above the open line sit in one slot, and
the rows below it in another. A `gap` puts one blank rule between the
rows inside a slot. Between a slot and the line, a blank rule shows only
beside a done task (`logAbove`, `logBelow`). Beside an entry, the blank
rule goes as the line opens. The user loses no text.

## Acceptance

- [ ] No row moves when an entry opens or closes, apart from the scroll
- [ ] It holds with an entry above, an entry below, and a done task
- [ ] A browser test reads the rows' places before and after the tap

## Outcome

(filled in before moving to done/)
