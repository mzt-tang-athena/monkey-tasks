---
title: A disabled press refuses Expand
created: 2027-01-02
priority: low
assignee:
pr:
depends: [20270101-quick-ticks-fold-in-the-journal]
---

## Spec

This code is in PR 419, which is not merged.

`expandAction` in `app/src/components/ui/pressable.tsx` adds the Expand or
Collapse action to any press that has `aria-expanded` and `onPress`. It
does not read `disabled`. A screen reader's Expand would then press a
control that a finger cannot. No caller passes both today.

Reproduction: in `pressable.native.test.tsx`, render a press with
`aria-expanded={false}` and `disabled`, then send the `expand` action.
`onPress` runs.

## Acceptance

- [ ] A disabled press offers no Expand or Collapse action
- [ ] A test fails when a disabled press runs `onPress` from the action

## Outcome

(filled in before moving to done/)
