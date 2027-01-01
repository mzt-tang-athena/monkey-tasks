# Tabs and screens

What each tab and the shared screens show. The Planner, the Journal and
Inbox Notes have their own pages: [Planner](planner.md),
[Journal](journal.md) and [Inbox Notes](inbox-notes.md).

## The tab bar

The app has four tabs today, Lists, Planner, Inbox Notes and Journal. The bar
carries no labels; each tab's name lives in its accessibility label
(ADR 20261117-phosphor-glyphs). The bar's action is a split Add pill.
Its plus half runs the tab's Add. Its Command half opens the pane
(ADR 20261111-command-pane). A downward swipe on the empty gap between
the tabs and the pill opens the pane too. Both halves are 44pt, so
four tabs and the pill fit a 360pt screen.

## Lists

The Lists tab
shows Today, then Main, then the list notes. Main holds the unfiled
tasks: no list and no status. Today holds the tasks due today, with the
past ones above them. A tick leaves it, and a capture taken there is
due today. Settings switches it off, and Main leads again (ADR
`20261125-today-list`). Any other tab shows the tasks whose `list`
carries that name. My order makes each tab one flat list (ADR 0015 and
its 2026-11-11 amendment, `20261111-one-list-and-tab-order`). Today is
a date view, so it keeps its two groups in every sort order. A row
reorders from its grip only.

Each list tab folds its Completed group by default. The header keeps
the count and opens or closes on a tap. It turns on the app's shared
clock. The fold is session state per tab, so a restart folds every tab
again (ADR `20261116-fold-and-clear-completed`).

The list menu's Delete all completed tasks asks first and names the
count. It removes the done notes of the tab it opened from, one note at
a time. It reads each note again before the delete, so a note another
app reopened while the sheet was up stays. A note the app cannot delete
comes back too, and the banner says how many stayed. The app keeps no
trash and no undo, so the delete is final. Obsidian sync sees the
removed files and syncs the deletion.

A tick draws a short burst from the checkbox, in the active palette
(ADR 20261116-completion-celebration). Every tick control plays it, the
editor sheet's included, and only when the press marks the task done.
The same press gives one light vibration and one short sound on
Android. The native module is `app/modules/tick-feedback`.

## Task editor

`features/task-editor` is the task editor (ADR
20261116-task-editor-sheet). A row press on Lists or Planner opens it,
through `hooks/use-task-editor.tsx` and the provider in
`app/_layout.tsx`. It draws as a bottom sheet over the screen. It shows
the list, the title, and one control per property. A property with a
value is a tile. One without is a chip in the add strip. `model.ts` is
the property registry: Kind, Status, Due, Repeat, Alerts, Reference
and Note. The
Alerts picker also holds the task's Alarm switch.

Each committed change writes at once. `lib/session.ts` is the session
reducer and its queue: one write per task, last draft wins, and a
failure keeps the draft. `lib/clash.ts` compares the task that
`Keep mine` leaves with the task that `Use theirs` leaves. The banner
shows each field that differs. `lib/differences.ts` finds each part
where two texts differ, and draws it so that the two never look the
same. `scrolling-sheet.tsx` scrolls a
sheet that is taller than the screen, and goes to the top when a save
fails. The feature's `lib/when.ts` and the app's
`lib/recurrence.ts` turn dates and rules into plain words. A picker is
a second sheet stacked over the editor. Delete sits in the sheet's
menu and shows a toast with Undo. The first rename of a session warns
that links to the old name break. Android shows a dialog. The web shows a
toast once the sheet has closed, because a browser alert takes the click
that opened it. An alert tap pushes the `/task/[id]`
route with the note's uri. The route finds the note by its file, not by
its row id, which can be older than the file. For a task, the route
opens the editor sheet and steps back. For any other note, it shows the
read-only viewer.

## Command pane

`features/command` holds the command pane
(ADR 20261111-command-pane). A downward swipe on the bottom bar's gap,
or the bar's Command half, drops it from the top edge. The search takes
focus, and a row runs one action and closes the pane. The screen
behind is inert. No tab, pill or list body starts the gesture, so a
pull on a list body only scrolls or refreshes. "Reload vault" rereads
every vault query. A Go to row reaches each of the four tabs. Theme and
Sort mode open Settings rather than repeat its pickers.

## Settings

`features/settings` is the one screen that writes the palette and
the settings in `lib/settings-store.ts` (ADR 20261111-settings-screen).
A week runs Monday to
Sunday by default, and Settings lets you pick Sunday (ADR
`20261118-week-start-setting`). Built-in lists switches the optional
tabs. Today sits before Main and the Board after it (ADR
`20261125-today-list`, ADR
`20261125-deed-board-is-the-kanban-list`). Tick sound picks Wood, Drop,
Chime or Off, and plays the one you tap. `lib/tick-sounds.ts` lists the
sounds, and `npm run tick-sounds:build` makes their files. Lists opens
the screen from the list menu, and the command pane opens it from
every tab. Its Diagnostics section reads the crash log from app
storage and offers Copy and Share (ticket 0081). It opens the
diagnostics screen, which holds the one link to the
[gallery](shared-ui.md#gallery).
