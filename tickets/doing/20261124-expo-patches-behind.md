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
- `expo-modules-core` moves to 58.2.3, on v2 runtime 0.3.0.
- Visible changes are upstream fixes; PR 335 names them.

Athena, 2026-12-22: the gate passed, the release smoke failed.

- The APK closed at launch: `ExpoSQLite` did not register.
- Expo built the 58.0.13 pin for the old runtime.

Work laptop, 2026-12-23: the pin goes.

- `expo-sqlite` moves to `~58.0.19`, the version SDK 58.1.4 lists.
- `expo.install.exclude` goes. The ADR amendment says why.
- The release smoke now reads the log after launch and at the end.
- It fails when an Expo native module did not register.
- 58.1.5 came out on 2026-12-22, too new for the install guard.
- Online `expo-doctor` lists 6 packages behind 58.1.5 for that.
- Against the installed SDK's own list, both checks pass.

Left for athena:

- A fresh release APK, with the release smoke.
- A probe APK, `EXPO_PUBLIC_TASK_DB_PROBE=1`, must read rows.
