---
title: The swap build's base APK follows the version code
created: 2026-12-04
priority: low
assignee: work-laptop
pr: 344
depends: []
---

## Spec

`android-apk.sh` swaps the JS bundle into a cached base APK. It keys
the cache by the native fingerprint, and the version code lives in
the native manifest. A version bump in `app/app.json` leaves the key
alone.

On 2026-12-04 the cached base reported version code 4, while
`app.json` says 6. A swap over an installed 1.4.1 failed with
`INSTALL_FAILED_VERSION_DOWNGRADE` until the lane uninstalled the app.

- Add the version code to the cache key, so a bump builds a new base.
- Or show the base's version code in the script's output, and stop
  with a clear message when it lags `app.json`.

Pick one, and say why in the PR.

## Acceptance

- [ ] After a version bump, a swap build installs over the last
      release with no uninstall.
- [x] The script's output names the version code it built.

## Outcome

PR 344 picks the first option: the cache key now ends in
`android.versionCode`. The second option still needs a `--full` rerun
by hand after each bump. The new key gets the same build with no step
by hand.

- `android-apk.sh` reads the code from the resolved app config, with
  Expo's default of 1, and adds `-v<code>` to the key.
- It reads the code back from the APK with `aapt2 dump badging` and
  prints `version code: <n>`. It stops when that code differs from
  the config, in both modes.
- A full build with the wrong code does not become a base, and the
  script deletes its APK.
- `test-android-apk.sh` drives the script with stub SDK tools, Expo
  and build. It fails on the old script and on a key without the code.
- ADR `20261118-fast-android-proof` has an amendment.

Left for athena: the first box needs an emulator. Build a base on
version code 7, then swap over an installed 1.5.0 release with
`adb install -r` and no uninstall. The first run after a bump is a
full build, and swaps follow once that base exists.
