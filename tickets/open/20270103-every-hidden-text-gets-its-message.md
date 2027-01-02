---
title: Every hidden text gets its message
created: 2027-01-03
priority: normal
assignee:
pr:
depends: [20270102-a-start-from-a-reminder-shows-unsaved-text]
---

## Spec

ADR `20270102-text-a-start-hides-gets-a-message` gives hidden text a
message. Three cases still hide text without one. The text stays in its
file each time.

**A start that cannot write its draft file says nothing.** A full phone
can do that. `hideOpenDrafts` in `app/src/lib/drafts/returning.ts` keeps
only the drafts that it could mark `hidden`. The others stay `open` in
their file. No sheet opens and no message shows, until a later start can
write. The message could come from memory instead.

**A vault that will not list at a start says nothing of a task's text.**
`task-editor-provider.tsx` waits until the list holds the task, or until
a good read shows no such task. With no saved rows and a failed read,
neither comes. A new task or note that the user had sent does get a
message then.

**A page change under the Add sheet says nothing.** A link or a tab takes
the focus, and the sheet leaves at once. `use-capture-sheet.ts` and
`use-note-sheet.ts` leave the draft `open` there, because the user did
not close it. Add still shows the text. Nothing names it until the next
start.

## Acceptance

- [ ] With writes failing, a start still names the text that waits
- [ ] With the folder unreadable, a start names a task's text
- [ ] A page change that closes the Add sheet leaves a message
- [ ] A sheet that the user closed still gets no message
- [ ] A test for each of the three fails on main

## Outcome

(filled in before moving to done/)
