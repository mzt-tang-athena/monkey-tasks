---
title: The Journal toast goes only when the note agrees
created: 2026-12-27
priority: high
assignee: work-laptop
pr:
depends: []
---

## Spec

After any save, the toast may go only when the note holds what the
operator last asked for. The last review of PR #386 found three paths
that break this rule.

1. **A refused deletion counts as saved.** Delete a block that another
   app changed twice, for example reworded beside a new block. The save
   refuses to write, because the note moved. The read after it cannot
   find the block, so the app takes the deletion for done. The toast
   goes, and the block stays in the note.
2. **Text typed over a deletion goes.** Delete `milk`. The write lands,
   reports an error, and the read after it fails. Type `milk` again. The
   app compares that text with the block it opened, sees no change and
   saves nothing. The note holds no `milk`, and no toast says so. The
   same happens with a kill instead of Return.
3. **The question does not fit.** The toast cuts its text at three
   lines, and the question counts characters. On a 360 px screen, 40
   emoji, wide capitals or Japanese push its end out of sight.

The review also broke the code in five ways that no test noticed. Each
one needs a test, or a reason why it cannot happen.

Two sentences in the ADRs claim more than the code does. One is "Text
typed after an erase makes a new file" in
`20261227-a-journal-line-is-kept-until-it-lands`. The other is "A
deletion that read finds done counts as saved" in
`20261127-journal-tap-to-write`.

## Acceptance

- [ ] A deletion the save refused keeps its toast, whatever another app
      did to the block. A test fails before the change.
- [ ] Text typed over a deletion lands or waits, with Return and with a
      kill. A test fails before the change.
- [ ] The question shows in full at 360 px with emoji, wide capitals and
      Japanese. It still ends with the day and the count.
- [ ] A test fails for each of the five mutations of the review. Or the
      Outcome says why the case cannot happen.
- [ ] The two ADR sentences say what the code does.

## Outcome
