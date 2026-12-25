---
title: The Journal header drops the green focus ring
created: 2026-12-07
priority: low
assignee: work-laptop
pr: 341
depends: []
---

## Spec

On Android, the Journal header can take focus, and it gets first
focus when the page opens. Android then draws its default focus
highlight, a green ring, around it. The done-log lane saw it on
2026-12-07. The ring predates that change.

- Find which header view takes focus, and why.
- Stop the default ring. Either the view takes no focus, or it
  draws the app's own focus style.
- Keep keyboard and TalkBack order right: the header is still
  read, and focus still moves through the page.
- Check the other pages' headers for the same ring.

## Acceptance

- [ ] Emulator frames of the Journal open with no green ring.
- [ ] TalkBack still reads the header first.
- [ ] No other page header shows the ring.

## Outcome

Built on the work laptop, which has no Android emulator. This PR holds
the code and the web proof. The three Acceptance lines need athena.

The view was the header's `Pressable`, with `accessible={false}`. A
tap on it ends the writing session. On Android that press is gesture
handler's native button. The button is always focusable and clickable,
and its manager never reads `accessible`. No view before it in the
Journal takes focus. A key, `input text` or a hardware keyboard takes
the phone out of touch mode. Android then focuses the header first and
draws its default highlight. On the web the same press was a tab stop
with no name before the page.

The header now sits in `components/motion/tap-area`, a plain view
under a tap gesture. It takes no focus and has no role. A keyboard
passes it, and TalkBack reads its month and food count first. A tap on
it still closes the open line. ADR 20261112-control-focus-ring has a
dated amendment.

Other headers: no other header wraps a non-control in a press. Lists,
Inbox, Settings and the section headers hold real buttons, tabs and a
search field. The planner head has no press. Those keep Android's
default highlight on a keyboard focus, as a real control should.

Web proof:

- `tap-area.test.tsx`: a tap acts, a drag does not, no tab stop.
- The Journal spec walks Tab to "Tap to write" and fails if the header
  ever holds focus. On the old header it failed at the 28th stop.
- A verify journey shot the walk on the fix and on the old build. The
  old build's walk held focus on the header.
- `journal`, `focus-ring` and `a11y` specs: 114 passed.

Left for athena: build an APK and run
`journeys/android-journal-header-focus.sh`. Its shot after the Tab is
the acceptance frame. A ring may sit on a page control there, never on
the header. A TalkBack pass on the device settles the read order.
