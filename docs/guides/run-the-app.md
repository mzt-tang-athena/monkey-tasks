# Run the app and its tests

This guide installs the app, starts it on Android or in the browser,
and runs its tests.

## Install

Install the root dependencies from the repo root:

```bash
npm ci
```

The note schemas come from `@mzt-tang-athena/schemas`, which the
contracts repo publishes to GitHub Packages. The root and `app` each
carry an `.npmrc` that maps the `@mzt-tang-athena` scope there. npm
needs a token that can read packages for `npm.pkg.github.com` in your
user `~/.npmrc`. The
[toolchain guide](toolchain.md#set-up-the-package-token) has the steps.

Install the app dependencies from `app`:

```bash
cd app
npm ci
```

## Start the app

Start the Android build, or the browser preview:

```bash
npm run android
npm run web
```

The browser build is the desktop client and a preview. Its screens
run on a memory vault, seeded from sample notes. It runs the same
write path as the phone (ADR 0037). Their changes last until the page
reloads. It also keeps a task database in the browser and syncs it
to athena (ADR `20261215-web-build-is-the-desktop-client`).
Notifications need a device. See
[the preview's vault](preview-vault.md).

## Run the tests

Run the app tests from `app`:

```bash
npm test
```

Vitest runs two projects (ADR 0038). `npm run test:unit` runs the logic
tests in node. `npm run test:component` renders components through
React Native Web in jsdom. A component test or hook that stalls costs
only itself
([ADR](../adr/20270102-a-stall-ends-with-its-step.md)).

The note round-trip tests in `round-trip.test.ts` are property tests.
fast-check generates notes from `src/testing/note-arbitraries.ts` and
runs each property 1000 times on a fixed seed, so a run replays. For a
long hunt on a new seed, run from `app`:

```bash
PROPERTY_RUNS=20000 PROPERTY_SEED=$RANDOM npm run test:property
```

A failure prints its seed and the smallest note that fails. Add that
note as a named case beside the code it breaks, then fix the code.

Run the end-to-end tests from `app`:

```bash
npx playwright install chromium
npm run e2e
```

The first command fetches the browser once. `npm run e2e` exports the
web build to `dist` with the vault test hooks on. It serves the build on
port 8094 and drives the sample set with Playwright in `e2e/`. It runs
every spec twice: with motion and with reduced motion. Set `E2E_PORT`
to serve on another port, for example when two checkouts run the suite
at once. The run fails if the port is busy. To test a running
`npm run web` instead, use `npm run e2e:dev`. A failed test keeps a
trace in `e2e/test-results`.

The template's `.playwright-version` names the Playwright every repo
pins, so the repos all want one browser build in the shared cache. One
repo's install then never prunes another's. `make sync-template` moves
the pin, and `scripts/worktree-setup.sh` refuses a runner that differs.

The schema tests run in the contracts repo. A schema change lands
there and publishes a new version. It reaches this app as a version
bump in `app/package.json` (ADR 0007, amendment 2026-12-21).

## Prove a change by hand

To prove one change by hand, agents use the project skill in
`.claude/skills/verify-monkey-tasks/`. It serves the preview on its own
port and runs journey files on the same helpers. It keeps screenshots,
traces and note text in `app/build/verify/evidence/`.

The same skill runs a release APK on an Android emulator. That covers
motion, gestures and the vault grant, which the preview cannot show. It needs the
Android SDK in `~/Android/Sdk` and KVM. Its Android section has the
steps, and it says what still needs the phone.

The skill's `android-coldstart.sh` times a cold start. It runs the
installed APK N times and prints one table. The table holds the first
frame, the vault read and the first rows. A build made with
`EXPO_PUBLIC_STARTUP_MARKS=1` logs the stages. A release APK logs none.
