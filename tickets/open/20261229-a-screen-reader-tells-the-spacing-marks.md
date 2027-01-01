---
title: A screen reader tells the spacing marks of a clash apart
created: 2026-12-29
priority: normal
assignee:
pr:
depends: [20261228-retry-shows-the-other-value]
---

## Spec

Two devices change one task, and the banner shows `Mine:` and `Theirs:`.
When the two texts differ only in spacing, the banner draws marks. A
space is `·`, a tab is `→` and a line break is `¶`. A carriage return is
`␍`. A hidden character shows as its code point, such as `[U+200B]`.

Nobody has listened to these marks. A screen reader can skip punctuation
at its lower levels. The two lines would then sound the same, and the
user would pick blind.

Listen first. Change the banner only if two lines sound the same. One
way is an accessible name for each value that spells the marks, such as
"space" and "line break". `withSpaces` in `lib/differences.ts` holds the
list of marks.

## Acceptance

- [ ] The Outcome says how TalkBack reads each mark, at its default
      punctuation level and at the lowest one.
- [ ] The Outcome says the same for one desktop screen reader on the web
      app.
- [ ] Two values that differ only in a space, a tab or a line break
      sound different.
- [ ] A test holds any name that the banner gives a value.

## Outcome

(filled in before moving to done/)
