---
title: Twelve Expo packages sit behind the SDK patches
created: 2026-11-24
priority: normal
assignee: work-laptop
pr: 335
depends: []
---

## Spec

`npx expo-doctor` fails on main. It names 12 packages that sit behind
the patch versions Expo SDK 58 expects. The icon lane saw it on
2026-11-24 and left it alone.

- Run `npx expo install --fix` from `app/`, as `app/AGENTS.md` says.
- Read the changelog of each package that moves, and name any change
  a user could see.
- Prove the app still works: the full gate, then the release smoke on
  a fresh APK.

## Acceptance

- [x] `npx expo-doctor` passes on the branch.
- [x] The PR lists each package that moved, old and new version.
- [ ] The full gate passes on the branch.
- [ ] The release smoke passes on a fresh APK.

## Outcome

Work laptop, 2026-12-21. Built; athena still owes two proofs.

- By then 15 packages sat behind, 4 of them a minor behind.
- `expo install --fix` moved them; `expo-doctor` passes 20 of 20.
- `expo` is 58.1.4 and `react-native` is 0.88.2. PR 335 lists all.
- `expo-sqlite` stays at 58.0.13 through `expo.install.exclude`.
- `expo-modules-core` moves to 58.2.3, on v2 runtime 0.3.0.
- Expo built the pinned library on 0.2.5. The ADR has an amendment.
- Visible changes are upstream fixes; PR 335 names them.
- Mac gate: every step passes but two that need Linux.
- `test-release` uses GNU `sed -i`; `test-heavy` needs `flock`.

Left for athena:

- `scripts/gate.sh full` on the branch.
- A fresh release APK, with the release smoke.
- A probe APK, `EXPO_PUBLIC_TASK_DB_PROBE=1`, must read rows.
- The smoke has no database check, so the probe is separate.
