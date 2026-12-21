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
- [ ] The script's output names the version code it built.

## Outcome

(filled in before moving to done/)
