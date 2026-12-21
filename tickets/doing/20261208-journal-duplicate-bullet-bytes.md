---
title: A save keeps a bullet's bytes when two bullets read alike
created: 2026-12-08
priority: low
assignee: work-laptop
pr: 340
depends: []
---

## Spec

A block can hold two bullets that read alike once the grammar drops a
marker. The note's `- x` reads as `x`, and its `- - x` reads as `- x`.
The field shows both. Deleting one line then writes the other's bytes.

Repro, at `planEdit`:

```ts
planEdit("9:00\n- x\n- - x\n", {
  kind: "block",
  ordinal: 0,
  time: "9:00",
  lines: ["- x"],
  from: ["x", "- x"],
});
```

The field held `x\n- x`, and the operator deleted the `x` line. The
note should read `9:00\n- - x\n`. It reads `9:00\n- x\n`: the surviving
line took the deleted bullet's bytes.

The merge cannot tell which bullet survived. `planEdit` strips the
field's lines to bullets (`bulletsOf`) before `mergeInto` and
`mergeBullets` run, so `- x` and `x` both arrive as `x`. Matching the
field's own lines first, then the stripped text, fixes it. That threads
a second list through both merge functions and changes the plan's
contract. The merge-while-typing ticket left it here for that reason.

No line goes missing today, and no bullet count changes. Only the
bytes of the surviving bullet.

## Acceptance

- [ ] A save that deletes one of two bullets that read alike keeps the
      other bullet's bytes.
- [ ] A typed `- ` marker on a new line still drops, so no bullet
      doubles.

## Outcome

(filled in before moving to done/)
