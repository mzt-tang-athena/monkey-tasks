# Changelog

What each release adds or changes, in plain words. The newest release
comes first. The same text goes into the GitHub release notes.

Each bullet fits one line on a phone. `scripts/check-changelog.sh`
fails a bullet that wraps or runs past 64 characters.

## 1.6.0 - unreleased

### Tasks

- The web app keeps your next click after a first rename.

## 1.5.4 - unreleased

### Before you update

- This version needs one reinstall. Android refuses the update.
- Full steps: docs/guides/keep-the-release-key.md in the repo.
- First save or send all you typed. An uninstall deletes it.
- Look in Add, and open each task or note you typed in lately.
- Note your settings, the sync server and its token.
- Uninstall the app, then install this version.
- Choose the vault folder and type the sync server again.
- The notes in your vault and the server's tasks stay.

### Updates

- A private key now signs the app. The old key was public.
- After this, your phone refuses an update from anyone else.

## 1.5.3 - 2027-01-02

### Before you update

- From 1.5.1 or older: save open typing before you update.

### Tasks

- Two devices changed one field: see both values and pick one.
- Fewer edits reopen a task closed on another device.

## 1.5.2 - 2027-01-01

### Before you update

- Save a task or Inbox note first. The update drops open typing.
- The first start takes a moment to show your tasks, once.
- Text already saved in the wrong order stays that way.

### Tasks

- A task or note you were typing comes back after a closed app.
- Closing the Add sheet keeps your text for the next Add.
- Text typed while the last task or note saves is not lost.
- A task's name and note you were typing come back too.
- Two quick changes to one task both save.
- Ticking a task keeps a name you just typed.
- A save or a tick keeps a due date set on another device.
- Mark done never reopens a task the reminder already closed.
- A toast offers your text when another app deletes its task.
- The desktop app no longer gives up on a slow task database.
- It asks for a reload when the task database cannot start.
- A first sync of hundreds of tasks now finishes in Chrome.
- An untick keeps a next note with a line you added to it.
- The web app takes taps and typing while a sync lands.
- A full disk says so, and sync goes on once there is room.
- A save that fails after you close a task shows at once.
- Open on that message brings back the change and Retry.
- Failed saves of tasks, notes and lines share one message.
- It names the last one to fail and counts the rest.
- It shows on every tab, and again after the app restarts.
- Retry saves what failed, on the list and day you sent it to.
- Text you type after a failure waits beside the first text.
- Two quick taps on Discard end one change, not two.
- Android keeps the order of letters typed inside a text.
- An emoji inside a text no longer cuts off the words after it.
- A tick or delete never hits another task after a restart.
- A reminder opens its task, even one you just added or renamed.

### Inbox

- Text typed in a note comes back after the app restarts.
- Back saves the note, as it does in the Journal and on a task.
- Back stays on the note when the save fails or clashes.
- A deleted note offers the text you typed, to copy or discard.

## 1.5.1 - 2026-12-28

### Inbox

- A tap or a link opens an Inbox note on Android again.

### Journal

- The Journal opens at its end, no slide as Done today loads.
- A Return pressed as you tap a line keeps both lines.
- A line whose save failed as you tapped away waits for Retry.
- A line deleted in Obsidian leaves the open line's field.
- Deleting one of two look-alike lines keeps the other's text.
- The Journal header takes no focus, so no green ring shows.
- A save lands in the Journal folder Obsidian made first.
- A line added under a note's unbroken last line stays its own.
- An edited nested line keeps its indent and trailing spaces.
- A kept line keeps its own line ending when the next one goes.
- A note opening with a byte order mark hides its frontmatter.
- A delete sticks on an accented line another app re-saved.
- A block Obsidian edits keeps its place beside one at its time.
- An open line saves to its block as Obsidian adds one above it.
- A save stops and keeps its text when its block is unclear.
- A line keeps the day you typed it on, even after midnight.
- A failed line from an earlier day names its day in the toast.
- Keys typed as a closing line saves stay in the field.
- The toast stays until every failed line lands.
- A retry no longer writes a line twice after a late error.
- A second Return on a failed line no longer drops a bullet.
- Keys typed during a failing save stay when you move on.
- A tap on a line that is still saving no longer doubles it.
- An unsaved line survives a closed app and saves next start.
- A waiting edit asks first when your note may have changed.
- A line you leave stays on the page while it waits to save.
- Retry deletes a line although another app wrote its twin.
- A line the app could not delete keeps its toast.
- That toast goes once you delete the line in another app.
- A toast asks for a look when a deleted line's block changed.
- Your newer edit of a block ends the wait of an older deletion.
- An empty field closes when another app made the deletion.
- A deleted line you type again goes missing less often.
- A question about a long line shows its day on a narrow phone.

### Notes

- A body typed under bare frontmatter starts on its own line.
- A note opening with a byte order mark keeps its frontmatter.
- An old failed save no longer overwrites a newer note.

### Planner

- With reduced motion, a scroll on a row shows no hold tint.

### App

- Tabs still open after a font, display size or language change.

### Reminders

- A reminder rings at its minute, with the phone asleep.
- A button clears its reminder at once, then writes the note.

### Tasks

- A task edit keeps a CRLF note's frontmatter in CRLF.
- A tick finds the next note it made, so a restart adds none.
- Fast taps play the tick once and write the note once.
- The app opens a task database. No screen reads it yet.
- The app pushes and pulls task changes to athena.
- A phone restored from a backup gets its later edits back.
- Settings has a Sync section: server, token and status.
- The web build keeps a task database and syncs it to athena.
- A headless push now ends inside one 10 second deadline.
- A refused push no longer stops other devices' edits arriving.
- One bad change no longer blocks the rest of a sync.
- An edit stamped while the clock ran ahead gets a fresh stamp.
- Settings lists each held back change: Retry or Drop it.
- Drop puts back the server's value at once, even offline.
- Settings says what Retry and Drop do to each held back change.
- One sync now fetches every waiting change, not only 500.
- Settings says when the server names a change never sent.
- A screen reader skips the page peeking in as you swipe.

### Notes

- A note a kill cut short is whole again at the next start.
- That repair keeps a newer edit, and waits out a failed read.
- It finds its note when the folder spells the uri another way.

## 1.5.0 - 2026-12-08

### Quests

- A quest is an optional plan with a date.
- A quest never goes overdue and never sits in Past.
- Its due never rings, even with a time. Only reminders ring.
- Week chips fill with owed tasks first, then quests.
- A quest with no chip leaves a hollow ring by the date.
- The week count names owed tasks only.
- Month shows one dot and one ring per day, never a count.
- The month list leaves quests out until you pick a day.
- A picked day and Today group quests under Optional.
- A Planner switch in Settings hides every quest mark.
- The task editor's Kind chip picks Task, Deed or Quest.
- A quest needs a date, so the Kind chip opens the Due picker.
- Ticking a repeating quest records today and makes next week's.
- The next quest note keeps its kind.
- A repeat quest keeps only the reminders you set.

### Evergreens

- An evergreen is a practice you always want to do.
- The planner shows them in a strip under the list head.
- Quests and evergreens stay off Main and the list tabs.
- A tap on one opens it in the task editor.
- Drag one onto a day to write a task for that day.
- The evergreen stays in the strip for the next drop.
- Each task names its evergreen, so backlinks list them.
- New in the strip adds an evergreen.
- The Kind chip gains Evergreen, with no date or repeat.
- Done or Delete in the editor retires an evergreen.
- An Evergreens switch in Settings hides the strip.

### Notes

- New notes land in `Dock/` once that folder exists.
- Without it, new notes land in `Tasks/`, as 1.4 does.
- The app still reads your old `Tasks/` and `Deeds/` notes.

### Journal

- A tap on the Journal page opens a line to write on.
- The time ticks until you type, then stays for the session.
- Return saves the line, and the keyboard down saves the rest.
- A tap on an old line edits it where it sits.
- Emptying a line deletes it. An empty block loses its time.
- The app rewrites only the lines you touched.
- A note changed in Obsidian stops the save and keeps your text.
- A line written in Obsidian shows beside the open line.
- A retry never writes the same line twice.
- Type @ to find a reference, and pick it to link it.
- Lines typed in one minute keep the order you typed them.
- A line that links a food note saves with #food.
- Add on the Journal opens the reference list.
- The Journal sheet, the Food chip and the Send button go.
- Today's ticks show on the Journal page.
- A tick with a time sits after the last block before it.
- A tick with a date alone sits in Done today.
- A tap on a tick opens its task. An untick removes it.
- An open line stays put while the day's ticks load.
- A new line under a tick leaves one blank rule.
- An open line never moves while you type and press Return.
- A line Obsidian writes above the open line never moves it.
- A save keeps that line, and a key never deletes it.
- A line added to `- - x` leaves that bullet alone.

### Deeds

- A deed the 1.4 app rewrote shows on the Board again.
- Its next save puts it back as a deed, nothing else changes.
- A broken deed, quest or series shows in Needs repair.
- A deed with no created date keeps its row there too.
- The editor opens a deed and keeps its kind on save.
- Didn't do on a task makes it a dropped deed.
- It still leaves the lists and shows under Dropped.

## 1.4.1 - 2026-11-28

### Fixes

- A tick on Today now lands in Completed on its own list.

## 1.4.0 - 2026-11-27

### Deeds

- The app reads your deeds, as tasks with a status.
- A dated deed shows on its day in the planner.
- Main and the lists show plain tasks only.
- A deed with no status waits in the vault, unseen.

### Tabs and lists

- A Today list leads the tabs, due today and past.
- Settings can add or remove the Today list.
- Capture on Today dates the task today.
- The Inbox tab drops its title and keeps the note count.
- A search bar tops the Inbox. It matches titles and note text.
- A button in the bar shows the Inbox as one column or two.
- The tab fade ends on a gap, so no tab name shows cut.
- The chip row in the task editor fades the same way.
- The Inbox remembers its one or two column choice.
- Swipe right on Add for the next tab, left for the previous.
- The Day, Week, Month and form toggles draw shorter.

### Planner

- A tap on the split handle hides the task half.
- The calendar then fills the screen in Day, Week and Month.
- Tap the handle again to bring the list back.
- The planner keeps your choice over a restart.
- Enter on the handle does the same.

### Board

- A Board tab groups your deeds by status.
- Settings can add or remove the Board. It starts off.
- Active, Backlog and Someday stack down the page.
- Done and Dropped fold at the end.
- Drag a deed onto a group to move its status.
- Drag inside a group to set its order.
- A due-date sort turns the board's drag off.
- Done writes the completion date. Leaving Done clears it.
- A deed blocked by an open note shows a red rail.
- Capture on Board makes a backlog deed.
- Un-tick a done deed and it returns to Active.

### Speed

- A cold start shows last session's rows at once.
- They stay dim and untappable until the fresh read lands.
- A cold start reads your notes side by side, not in turn.
- It reads a big vault 32 notes at a time, not all at once.
- The first rows show sooner, most with a big vault.

### Reminders

- A reminder is one normal notification. It rings once.
- It uses your phone's sound and follows Do Not Disturb.
- A swipe clears it. It never repeats.
- A task can be an alarm. The editor has one Alarm switch.
- An alarm plays a loud tone and breaks Do Not Disturb.
- Old tasks become normal reminders. No note changes.
- The app drops its old reminder channels on start.
- A reminder has three buttons: Done, Snooze, Didn't do.
- Done and Didn't do work with the app closed or killed.
- Done ticks the task, and a repeat makes its next note.
- Didn't do drops a task. A repeat skips only that day.
- A dropped task leaves your lists and folds on the Board.
- Snooze opens a sheet: Later, Tomorrow or Pick a day.
- Later moves it an hour on. Tomorrow moves it to 09:00.
- Later and Tomorrow move the due date and the reminder.
- Pick a day opens the task on its due date.
- The reminder stays until you save a date.
- A task due on a day offers Done and Didn't do.
- Reminders set before this build gain the new buttons.
- A press that cannot save says so in a notification.
- The app lists a failed press, and can retry it.
- This build adds a native module: install a new APK.

### Capture sheet

- The list and link controls sit in one row with Send.
- The list switcher and link control draw smaller, squarer.
- The Send button draws a proper arrow glyph.
- An attached link shows in the same row as the controls.

### Fixes

- Done in the reference picker leaves the keyboard up.
- TalkBack hears the theme and week start you picked.
- A dropped row lands without a flash of the old order.

## 1.3.0 - 2026-11-25

### Command pane

- It rises from the bottom edge, as the thumb is.
- Add is one wide button again, with a plus and its word.
- Swipe down on Add to open the commands.
- Swipe left or right on Add to change tab.
- Drag the title down to close it.

### Planner

- The planner's dates follow a swipe, as the tabs do.
- The planner keeps the day you picked.

### Tabs and lists

- The tabs run Lists, Planner, Inbox, Journal.
- My order is the default sort, first in its menu.

### References

- A task can link a note from References.
- Search the folder by note name or ingredient.
- Browse the folder, then tap a note to link it.
- Tap a link on the task to read the note.
- Remove a link from its own row.

### Look and feel

- A new app icon: the monkey, on a banana tile.
- The splash shows the monkey on the same tile.

### Fixes

- A drag under a tick lands where you dropped the row.

## 1.2.0 - 2026-11-19

### Command pane

- Swipe down on the bar's empty middle to open it.
- Add is a split pill now: plus, then ⌘ for commands.
- Go to Journal and Go to Inbox Notes join the list.
- Pull down on Lists and Journal to refresh, as before.
- Reload vault is a command too.

### Planner

- The header drops its chevron and gear.
- The month card you swipe to shows its dates at once.
- Week and Month have the day's divider.
- Weeks start on Monday by default.

### Settings

- Week starts on: Monday or Sunday.

### Look and feel

- A new app icon: a white tick on matcha green.
- The list underline follows your swipe.
- Bigger icons in the bar, headers, rows and chips.
- Inbox Notes and Settings have a line under the header.
- The day's timeline shows a line once hours scroll under.
- Dark status bar icons on the light themes.

### Fixes

- Sheets no longer hide under three-button navigation.
- A sheet sits right above the keyboard.
- Long note names wrap at a hyphen, not mid-word.
- A swipe no longer blinks a blank page as it lands.

## 1.1.0 - 2026-11-18

### Inbox Notes

- New tab: the notes in your vault's `Inbox/` as cards.
- Two columns, newest first.
- A stamp name like `202611181230` shows as a date.
- Add is one text box: type and send.
- Tap a card to edit the note.
- A save never overwrites an edit made in Obsidian.
- A failed save keeps your draft, with Retry.

### Look and feel

- Slimmer tabs, so four tabs and Add fit a small phone.

### Fixes

- The tick's burst no longer paints over the bottom bar.

## 1.0.0 - 2026-11-18

The first release. One phone, one Obsidian vault, no server.

### Lists

- Main holds the tasks that have no list.
- Sort by due date, created date or My order.
- In My order, drag to reorder the whole tab.
- Completed tasks fold under a Completed header.
- The three-dot menu deletes all completed tasks.
- A tick plays a short burst. Reduced motion skips it.

### Task editor

- A task opens in a sheet over the list.
- Close it with a tap outside, back, or a drag down.
- Set fields show as tiles. Empty ones show as buttons.
- Due: Today, Tomorrow, Next week, a month or a time.
- Repeat: daily to yearly, or your own rule.
- Pick a list, or Main for none.
- Reminders, each Harsh (rings) or Quiet (silent).
- A full editor for the task's note.
- Every change saves at once. A failed save offers Retry.
- Delete from the three-dot menu, with 5 seconds to undo.
- A reminder notification opens its task.

### Journal

- A tab for today's note in `Journal/Daily/`.
- Each entry gets a time. Earlier text never changes.
- The note appears on your first entry.
- The Food chip logs a meal. A band counts the day's meals.
- A `[[link]]` opens a read-only preview.

### Planner

- Day: a timeline over the day's list.
- Week: all seven days on one screen, in two layouts.
- Month: the whole month.
- Swipe to the next day, week or month.
- Drag the middle handle to grow either pane.
- A timed task rings at its time.

### Look and feel

- Four themes: Budget, Todoist, Clay and Midnight.
- Phosphor icons. The bottom bar is icons only.
- A keyboard focus ring in every theme.

### Under the hood

- Task fields follow the vault's schema contract.
- A crash log stays on the phone.
- A component gallery in Settings, Diagnostics.

### Fixes

- Screen readers now see the tasks on every list tab.
