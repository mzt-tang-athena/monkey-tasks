---
title: The rename notice shows once, after the rename
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

The first rename of a session shows a warning about links. Three paths get
it wrong.

- **Web, it comes back.** Open another task within 5 s of the close. The
  toast hides, and shows again for 5 s after that sheet closes.
- **Web, no notice.** Reload the page while the sheet stays open. The
  notice for that rename never shows.
- **Android, too early.** The dialog opens before the write. It also shows
  for a rename that fails, and does not show again.

The code for all three is in `attempt` and `shownNotice` in
`app/src/features/task-editor/task-editor-provider.tsx`.

## Acceptance

- [ ] A notice that was on screen does not come back
- [ ] A rename that landed tells of it, also after a reload
- [ ] On Android, a rename that fails shows no warning
- [ ] The next rename that lands shows it

## Outcome

(filled in before moving to done/)
