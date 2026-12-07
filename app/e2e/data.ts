/**
 * The sample set the suite runs against, and where each task lands
 * under TODAY. The preview seeds its memory vault from the notes in
 * `src/lib/vault/sample/`, written against TODAY and moved to the
 * current day. Specs take names and dates from this file only, so a
 * change to the sample set changes one file.
 */

/** Monday 26 October 2026, 09:00 in Auckland (NZDT). */
export const TODAY = new Date("2026-10-26T09:00:00+13:00");

/** The list tabs. Main is first, and the list notes follow by name. */
export const tabs = {
  main: "Main",
  /** The tab after Main. No sample task sits on it. */
  next: "Errands",
  /** The tab that holds the sample task with a typo in its weight. */
  focus: "Focus",
} as const;

/** The section headers on Main under TODAY. */
export const sections = {
  today: "Today",
  undated: "No date",
  completed: "Completed",
} as const;

/** Tasks with no date. In My order they sort by name, so the first
    two are `first` then `second`. `second` lives in Dock, so the
    suite proves a row read from the new home beside the old one. */
export const undated = {
  first: "Book train tickets home",
  firstPath: "Tasks/Book train tickets home.md",
  second: "Call Mum",
  secondPath: "Dock/Call Mum.md",
} as const;

/** A task due today, at 7:00 PM, that repeats daily. */
export const supplements = "Supplements";

/** The notes a tick on `supplements` under TODAY touches: its own, and
    the one it makes for the next date. */
export const supplementsTick = {
  note: "Tasks/Supplements.md",
  /** A tick writes the moment, so the minute follows the date. */
  completedPrefix: "completed: 2026-10-26T",
  next: "Tasks/Supplements 2026-10-27.md",
  nextDue: "2026-10-27T19:00",
} as const;

/** Sample notes already done, one with a time and one with a date. */
export const completedNotes = {
  timed: "Water the fern",
  dated: "Buy stamps",
} as const;

/** A task note that fails validation. It never renders as a row. */
export const broken = "Broken note";

export const warnedWeight = {
  name: "Descale the kettle",
  path: "Tasks/Descale the kettle.md",
  warning: 'alert weight "loud" is not harsh or quiet, so it is a normal reminder',
} as const;

/** An overdue task with no time: due yesterday. */
export const overdue = {
  name: "Return library books",
  /** The timeline hour it is dropped on, and the time it then shows. */
  dropHour: 10,
  dropTime: "10:00 AM",
} as const;

/** The day after TODAY, as the day heading writes it, and the timed
    task it holds. */
export const tomorrow = {
  heading: "Tuesday 27",
  /** The week column's and day strip's short name for it. */
  short: "Tue 27",
  task: "Dentist appointment",
  hour: 14,
  time: "2:30 PM",
} as const;

/** The month titles either side of a month swipe. */
export const months = {
  current: "October 2026",
  next: "November 2026",
  /** The period strip's short cell names, year then month. */
  currentCell: "2026 Oct",
  nextCell: "2026 Nov",
} as const;

/** A capture with a date phrase, and where it lands. */
export const capture = {
  typed: "Buy stamps for card friday 5pm",
  name: "Buy stamps for card",
  /** Capture writes into Dock, the one home for new notes. */
  path: "Dock/Buy stamps for card.md",
  chipDay: "Fri 30",
  chipTime: "5:00 PM",
  section: "Fri, 30 Oct",
  /** The section after it on Main. */
  nextSection: "No date",
} as const;

/** A capture whose name a file cannot hold. The note keeps it as its
    title (ADR 0028). */
export const colonCapture = {
  typed: "Pay bill: water",
  note: "Dock/Pay bill water.md",
  title: 'title: "Pay bill: water"',
} as const;

/** A note another app writes into the vault. */
export const outsideNote = {
  name: "Added in Obsidian",
  path: "Tasks/Added in Obsidian.md",
  text: '---\nkind: "[[tasks]]"\ncreated: 2026-10-26T09:00\n---\n',
} as const;

/** A sample note whose kind is the bare value, not the link form. */
export const bareKindNote = {
  name: "Read the meter",
  path: "Tasks/Read the meter.md",
} as const;

/** The editor rename. A Dock note renames in Dock. */
export const rename = {
  from: "Call Mum",
  to: "Call Mum about Sunday",
  path: "Dock/Call Mum.md",
  renamedPath: "Dock/Call Mum about Sunday.md",
} as const;

/** The deed seed (`?vault=deeds`): one plain task and two deed notes.
    A deed is a task with a status, and one without a status is a
    reference note that shows nowhere. */
export const deeds = {
  seed: "deeds",
  plain: "Plain task",
  active: "Water the beds",
  reference: "Brainstorm",
  /** The day the active deed is due, two days after TODAY. */
  day: "2026-10-28",
  /** TODAY in the page's zone, which is the day the seed is written
      against: the sample's dates do not move. */
  seedDay: "2026-10-26",
  note: "Deeds/Water the beds.md",
  referenceNote: "Deeds/Brainstorm.md",
} as const;

/** A deed the 1.4 app rewrote to the task kind, and kept its status. */
export const legacyDeed = {
  seed: "legacy",
  name: "Repair the gate latch",
  note: "Deeds/Repair the gate latch.md",
} as const;

/** The board seed (`?vault=board`): deeds across all five statuses, one
    blocked by an open note, one plain task, and one deed in Dock/. */
export const board = {
  seed: "board",
  seedDay: "2026-10-26",
  tab: "Board",
  groups: {
    active: "Active",
    backlog: "Backlog",
    someday: "Someday",
    done: "Done",
    dropped: "Dropped",
  },
  active: { first: "Water the beds", second: "Ship the board design" },
  backlog: {
    blocker: "Draft the game tutorial",
    second: "Plan the spring planting",
  },
  someday: "Learn the lathe",
  done: "Finish the bench",
  dropped: "Build a snowman",
  plain: "Plain task",
  /** The deed in Tasks/ that still reads on the board. */
  filed: "Move the budget",
  capture: "Trim the hedge",
  capturePath: "Dock/Trim the hedge.md",
  notes: {
    water: "Dock/Water the beds.md",
    ship: "Deeds/Ship the board design.md",
    lathe: "Deeds/Learn the lathe.md",
  },
} as const;

/** The References folder and the notes a task can point at (ticket 0091). */
export const references = {
  /** A task the reference tests open, and its note. */
  task: undated.first,
  path: `Tasks/${undated.first}.md`,
  /** A note found by its file name. */
  eggs: "chinese-steamed-eggs",
  /** A note found by an ingredient alone. */
  oatmeal: "oatmeal",
  /** The ingredient query that finds `oatmeal`. */
  ingredient: "oats",
  /** The words a picker row shows under its name. */
  words: "physical · recipes",
  /** A link whose note is not in the folder. */
  missing: "gone-note",
} as const;
