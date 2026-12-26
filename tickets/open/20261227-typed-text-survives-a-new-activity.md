---
title: Typed text survives a new activity
created: 2026-12-27
priority: normal
assignee:
pr:
depends: []
---

## Spec

Type a task in capture, then change the font size in Android's
settings. Android recreates the activity. The app comes back on Lists
with the sheet closed, and it has lost the text. The task editor loses
a new name or a new note the same way.

Font size, bold text, display size and language all recreate the
activity. A process that Android kills in the background loses the
text too.

Each field keeps its text in React state only:

- Capture: `features/capture/hooks/use-capture-draft.ts`.
- The task name: `features/task-editor/components/editor-sheet.tsx`.
- The task's note: `features/task-editor/components/note-editor.tsx`.

The Journal lost its unsaved line too. PR 386 fixes that part: it
keeps the line in a file on each key.

- Keep the text of these three fields outside React, and offer it back.
- Decide what opens after the change: the same sheet, or Lists with
  the draft in reach.
- Cover a killed process, not only a setting. A longer
  `android:configChanges` list does not help there.

## Acceptance

- [ ] Type in capture, change the font size, and the text is still
  there to send.
- [ ] The same holds for a task's name and its note.
- [ ] The same holds after Android kills the app in the background.
- [ ] A sent or dismissed draft does not come back.

## Outcome
