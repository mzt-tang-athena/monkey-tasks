---
title: Prove the day split range on Android
created: 2026-11-21
priority: low
assignee: work-laptop
pr: 345
depends: []
---

## Spec

PR #146 widened the day split's travel to 44pt from each edge. Its
ticket claimed Android evidence that was never produced. The web E2E
proves the clamp. Nobody has checked the device on record.

- Install the current release APK on the emulator.
- Drag `~resize timeline` to both limits, by touch.
- Save a frame at each limit, and read the pane heights from a dump.

## Acceptance

- [x] A frame at the top limit shows a 44pt top pane.
- [x] A frame at the bottom limit shows a 44pt bottom pane.
- [x] The frames sit in the evidence folder the PR names.

## Outcome

Athena ran the journey on the emulator on 2026-12-22. It used the
release 1.5.0 APK at 420 dpi, and it passed.

| Limit | Top pane | Bottom pane |
| --- | --- | --- |
| Top | 116 px (44.2pt) | 1379 px (525.3pt) |
| Bottom | 1379 px (525.3pt) | 115 px (43.8pt) |

The evidence folder is `android-20261222-085239`. Athena copied
`top-limit.png`, `bottom-limit.png` and `panes.txt` to
`/tmp/monkey-tasks/pr-345-evidence/journey/`. `make test-heavy`
passed there too.
