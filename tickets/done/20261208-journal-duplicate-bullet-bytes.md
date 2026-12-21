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

- [x] A save that deletes one of two bullets that read alike keeps the
      other bullet's bytes.
- [x] A typed `- ` marker on a new line still drops, so no bullet
      doubles.

## Outcome

The repro was present at base: the note read `9:00\n- x\n`. It now
reads `9:00\n- - x\n`. `format.test.ts` pins both deletes, the case
with another app's line, and a typed `- y` beside `- - x`.

The cause ran past `planEdit`. After a save, the session's base held
the field's lines with the `- ` dropped. A second save in one session
then lost which bullet was which, and could keep a deleted bullet.

- The session and the edit now carry the field's line for each base
  bullet. A save diffs field lines against field lines, so a typed
  `- x` never takes the note's `- - x`.
- The plan holds kept bullets by place plus new lines. The write
  never matches by text a second time.
- The rows beside the field count each line as its own bullet. Another
  app's look-alike line still shows.
- An exhaustive test runs two deletes or typed inserts over every
  block of up to three bullets from `x`, `- x`, `- - x` and `y`. It
  fails at base and at the first fix, and passes now.

One case stays open by design: two field lines with the same text. A
delete of either leaves the same text, so the save cannot tell them
apart. The ADR amendment records it.
