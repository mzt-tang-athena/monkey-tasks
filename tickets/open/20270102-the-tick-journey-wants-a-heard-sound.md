---
title: The tick journey wants an audible sound
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-a-tick-sounds-and-buzzes]
---

## Spec

This code is in PR 420, which is not merged.

`mixed_since` in
`.claude/skills/verify-monkey-tasks/journeys/android-tick-feedback.sh`
counts each track that reached the mixer, at any gain. A sound played at
volume 0 passes every step.

Reproduction: set the volume of the tick to 0 in
`app/modules/tick-feedback`, build, and run the journey.

## Acceptance

- [ ] A step that expects an unmuted sound requires a finite mixer gain
- [ ] A muted step still accepts `-inf`
- [ ] The journey fails on a build that plays at volume 0

## Outcome

(filled in before moving to done/)
