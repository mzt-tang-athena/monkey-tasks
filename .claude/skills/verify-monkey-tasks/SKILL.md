---
name: verify-monkey-tasks
description: Drive the monkey-tasks app (Expo / React Native tasks app on an Obsidian vault) the way a user does, through its web preview or a release APK on an Android emulator, and keep screenshot, frame, trace and vault-note evidence. Use to prove a change to the Lists, Planner, Capture, task editor or vault sync works, to prove UI-thread motion, native gestures or the SAF vault on Android, to reproduce a UI bug, or to review a PR's visible behavior.
---

# Verify monkey-tasks

The user surface is an Android app. This skill drives two surfaces:

- The web preview, for most checks. It runs the same React tree on
  React Native Web, against a memory vault seeded from
  `app/src/lib/vault/sample/` (ADR 0037). Vault side effects are real
  notes you can read back. The sections from Launch to Helpers cover it.
- An Android emulator running a release APK, for native behavior. The
  Android section covers it.

The web preview cannot prove UI-thread motion, because Reanimated
worklets run on the JS thread in a browser. It also cannot prove native
gesture handler arbitration, keyboard insets or SAF folder access. Nor
can it prove notifications, or touch-action behavior on a real
touchscreen. Check those on the emulator. The Android section lists what still needs the phone.

All commands run from the repo root of the checkout under test. Each
checkout uses its own port. Set `VERIFY_PORT` when another instance or
the e2e suite might use the default.

Ports in use by convention: 8094 is the e2e default, and the epic
review agents use 8200 to 8221. This skill defaults to 8300.

## Launch

```sh
.claude/skills/verify-monkey-tasks/scripts/launch.sh          # port 8300
VERIFY_PORT=8310 .claude/skills/verify-monkey-tasks/scripts/launch.sh
```

It runs `npm run web:export` in `app/`, which takes 20 to 45 s, longer
on a busy machine. The export sets `EXPO_PUBLIC_VAULT_TEST_HOOKS=1`.
It then stamps `app/dist` with `HEAD`, starts
`app/serve.py` in the background and runs Doctor. Ready means Doctor
prints four `ok` lines. `SKIP_EXPORT=1` reuses the current `dist`.

Setup a fresh checkout needs first: `npm ci` at the root and in
`app/`, then `npx playwright install chromium` in `app/`.

## Doctor

```sh
.claude/skills/verify-monkey-tasks/scripts/doctor.sh
```

Read-only. It checks that the server pid is alive and owns the port.
It checks that `dist` came from the current tree, including edits made
after the launch. A `WARN` line means you are testing old code. Last,
it checks that a
headless page renders sample rows and exposes `globalThis.__vault`.
Run it first whenever anything looks off. Exit code 0 means drivable.

## Drive

Write a journey as a Playwright file named `*.journey.ts`. Reuse the
suite's helpers from `app/e2e/` and never re-derive them:

- `fixtures.ts`. `test` pins the clock to `TODAY` (Mon 26 Oct 2026, 09:00 Auckland). Never freeze the clock before rows show, or the row entrance never finishes. `pauseClock` freezes after.
- `data.ts`. Every sample task name, date and expected label. Take names from here only.
- `locators.ts`. `row(page, name)` (`task-row:<name>`), `sectionHeader`, `listTab`, `expectAbove`, `expectInSection`.
- `gestures.ts`. `swipe`, `touchSwipe`, `holdDrag`, `holdDragTo`.
- `vault.ts`. `noteText`, `putNote`, `notePaths`, `failNextWrite`, `slowVaultAndFailWrite`, `returnToTab`.

Put a throwaway journey in `app/build/verify/journeys/` (gitignored).
Keep a journey worth rerunning in this skill's `journeys/`. Run one
file or a whole directory:

```sh
.claude/skills/verify-monkey-tasks/scripts/drive.sh .claude/skills/verify-monkey-tasks/journeys/capture.journey.ts
.claude/skills/verify-monkey-tasks/scripts/drive.sh app/build/verify/journeys --project=motion
```

Each journey runs twice, as `motion` and `reduced-motion`, at 412 by
915. A journey that checks nothing motion can change runs once: name its
file in `app/e2e/motion.ts` with `runsIn: "once"` and the reason. That
file also marks every spec, so a journey can look up a sibling there.
Extra arguments go to `playwright test`. For a quick look without a
journey, `cd app && npx playwright codegen http://localhost:$VERIFY_PORT` also
works, but it leaves no evidence.

Prefer roles and accessible names (`add task`, `send task`, `open task`,
`mark done`, `save task`, `resize timeline`) and the `testID`s
(`task-row:<name>`, `timeline-hour:<h>`, `day-pager`, `month-pager`,
`reorder-grip:<name>`). Never use coordinates when a handle exists.
The feature map in `features/` has the recipes.

## Evidence

`drive.sh` prints `evidence: app/build/verify/evidence/<stamp>`. Inside
it, `results/<test>/` holds your named screenshots, a final screenshot
and `trace.zip`. `report/index.html` is the HTML report. Open a trace
with `npx playwright show-trace <trace.zip>` from `app/`.

Proof standards:

- Drive the user path: buttons, gestures and typing. Use `__vault` hooks only to read notes, or to act as another app writing the vault (`putNote` then `returnToTab`). Never set app state through them.
- Screenshot the action and the result. Scroll the target into view first (`locator.scrollIntoViewIfNeeded()`), or the shot proves nothing.
- Wait for the screen to settle before a shot. A list fills in stages: the first rows by about 100 ms, the whole window by about 1 s. Wait for the last section you expect, not the first row.
- Check the side effect. A write has proof when `noteText` shows the note changed, and the row survives `returnToTab` (a fresh vault read).
- Compare against the base for a regression claim. Launch the base branch in a second worktree on another port and drive the same journey.
- Name what the web cannot prove. See the list at the top.

## Cleanup

```sh
.claude/skills/verify-monkey-tasks/scripts/cleanup.sh   # honors VERIFY_PORT
```

It kills only the pid that `launch.sh` recorded, and only while that
pid is still this port's `serve.py`. It never kills by name. Evidence
under `app/build/verify/evidence/` stays. Delete old runs by hand when
you no longer need them.

## Helpers

All in `scripts/`, all run from anywhere in the checkout.

- `launch.sh` exports, serves and runs Doctor.
- `doctor.sh` is the read-only health check.
- `probe.mjs` is Doctor's headless render check. Doctor runs it.
- `drive.sh <file or dir> [playwright args]` runs journeys and prints the evidence path.
- `cleanup.sh` stops the server.
- `verify.config.ts` extends `app/e2e/playwright.config.ts` with evidence output. `drive.sh` passes it.

## Android

The emulator runs a release APK on the `monkey-tasks-verify-<port>`
AVD. The AVD is API 35 on a Pixel 7 at 1080 by 2400. Its ABI is x86_64
on Linux and arm64-v8a on a Mac. It reads a real vault through the
system folder grant (SAF), and Reanimated runs on the UI thread. One
instance runs per console port. The default is 5580. Set
`ANDROID_VERIFY_PORT` to run a second one. Each port boots its own AVD,
so two lanes run emulators at once. The emulator refuses to run one AVD
twice. `ANDROID_VERIFY_AVD` names another AVD when a check needs a
fixed one. Every Android script sources `scripts/android-env.sh` for the
SDK paths, so each works with no shell setup.

Use an even port from 5554 to 5584. That gives 16 lanes. The adb server
looks for emulators only on those ports when it starts. An emulator
above 5584 shows up only when it registers with a server that is already
up. Any `adb kill-server`, such as the release smoke's cleanup, then
loses it. The console takes the even port and adb the odd one above it.
`android-port.sh` refuses any other port with the reason, before a
wrapper queues for the heavy lock. A run on 5586 died on 2026-11-24.

adb reads `ADB_LOCAL_TRANSPORT_MAX_PORT` to widen that range. The
scripts keep the default instead. Every start of the shared server would
need the variable, from any lane or shell. The server also reads it only
after its first scan has begun.

### Heavy jobs take turns

This host has 15 GB, so one heavy job runs at a time.

Never wrap these scripts in your own `flock`. Each takes the lock in its
own unit, so a wrapper makes the job wait on itself. A holder in the
caller's process tree gets a printed line and the job runs in place.

- `web-suite.sh <checkout> <tag> <port>`: the full web suite.
- `android-build.sh <checkout>`: the full release build.
- `android-release-smoke.sh <apk>`: the release smoke on the emulator.
- `heavy-emulator.sh <script> [args]`: any emulator script.
- `scripts/gate.sh full`: the repo's gate. Its tsc, eslint and vitest
  peak at 2.2 GB with no cap, so the whole run takes one slot.

Each starts itself in its own unit, capped at 8G, and queues on
`/tmp/monkey-tasks-heavy.lock`. A plain run waits and exits with the
job's code. `--background` returns at once with the unit name.

```sh
S=.claude/skills/verify-monkey-tasks/scripts
$S/web-suite.sh . abc1234 8094
$S/web-suite.sh . abc1234 8094 --background
$S/heavy-emulator.sh $S/android-launch.sh
```

`heavy-emulator.sh` takes the heavy lock, then the emulator lock, and
leaves the emulator running for the next pass. `MONKEY_HEAVY_LOCK=1`
means you hold the lock, so a job runs in place and nothing nests.
A holder of the emulator lock in the caller's tree runs the script in
place too. That run skips the heavy lock and the 8G cap. A wait on the
heavy lock there would invert the lock order. The job must not start
another heavy job. It stays in the foreground, even with `--background`.

`android-launch.sh` and `android-cleanup.sh` take the emulator lock
themselves when no caller holds it. Every checkout shares one AVD
folder, and a create, a config write or a delete waits for another
lane's journey. `--delete-avd` keeps an AVD that a running
emulator still uses.

The emulator does not hold the lock after its unit ends. It stops
itself instead. `android-launch.sh` starts `android-idle-watch.sh`,
which stops it after `ANDROID_VERIFY_IDLE` seconds (300) with no use.
Every android script stamps use when it sources `android-env.sh`. A
script that is still running keeps the emulator up too, so a journey
never loses it. A leftover emulator cost 2911 MB for 90 minutes on
2026-11-26.

A Mac has no systemd. The job runs under a plain `flock` on the same
lock file, with no memory cap. `--background` writes a log under
`$MONKEY_LOG_DIR` and prints a `tail -f` line.

Logs land in `$MONKEY_LOG_DIR`, default `/tmp/monkey-tasks`.

### On a Mac

An Apple silicon Mac runs a native arm64 emulator with
Hypervisor.framework. `android-host.sh` holds the host table, and
`android-doctor.sh --host` checks the machine.

Set up once:

- `brew install --cask android-commandlinetools`
- `brew install bash coreutils flock`. The scripts that source
  `android-env.sh` refuse macOS's own bash 3.2, because its `EXIT` trap
  can turn a failure into exit 0
- `mise install java@temurin-17`, then link it as the JDK:

```sh
ln -s ~/.local/share/mise/installs/java/temurin-17 ~/Android/jdk
```

The cask's `sdkmanager` now wraps the Android CLI, `android`. Its
`--licenses` flag does nothing, and `android sdk install` writes the
license files itself. The operator agrees to the licenses before this
step:

```sh
android --sdk=$HOME/Android/Sdk sdk install cmdline-tools/latest \
  platform-tools emulator platforms/android-37.0 platforms/android-35 \
  build-tools/37.0.0 ndk/27.1.12297006 cmake/3.22.1 \
  system-images/android-35/google_apis/arm64-v8a
```

A network that re-signs TLS breaks the Gradle download with
`PKIX path building failed`. Import its CA into a copy of the JDK's
`cacerts`, and point `JAVA_TOOL_OPTIONS` at that copy with
`-Djavax.net.ssl.trustStore`.

The guest gets 4096 MB here, and Linux asks for 2048 MB. The emulator
raised 2048 to 2560 MB on the Mac, and that was too small. adb rides a
virtio socket. The guest kernel sends each 64 KB of it from one
unbroken 128 KB block of memory. A fresh guest runs low on those in its
first minutes. When none is free, the send fails with `ENOMEM`. adbd
logs `connection terminated: write failed` and closes the link. The
command in flight fails with `adb: device offline`. A guest of 3072 MB
still dropped under memory pressure, so do not go below 4096. Ticket
`20261226-the-mac-emulator-keeps-its-adb-link` has the kernel trace and
the drop rates.

The doctor asks for 5120 MB free: the guest's 4096 MB, and 1024 MB for
qemu itself. On 2026-12-27 `footprint` showed qemu holding 3.9 GB.
About 0.7 GB of that was qemu's own. `ps` showed 8.1 GB, because it
counts the guest's whole 4096 MB once more.

### The release pass

`android-release-smoke.sh <apk>` is the whole release pass on the
emulator. One launch carries every step, so a release needs no wrapper.
`scripts/release.sh <version>` calls it as one of its eight steps. Run
that script from main, after the version bump has merged through a pull
request and `scripts/gate.sh full` has passed. It
checks:

- Lists: the tabs, a tick, Completed and delete all done.
- The task sheet's drag, a Journal line, a food line picked with @, and
  Inbox Notes. The Inbox step captures a note and opens its card. It
  types a line, saves, and reads the line back from the file.
- Six font size changes, each of which recreates the activity. The
  Journal tab opens after each one.
- The planner split and the theme switch.
- A swipe down on the bar's Add button opens the command pane. The
  button sits at the window's edge. The finger has about 30 dp of room
  there, so the smoke's swipe is short. The pane lists its commands, and
  Close shuts it.
- Settings, reached from the bar's Add button and its own row in the
  pane, because #168 dropped the planner's gear. The theme switch then
  reads the screen's mean colour twice, before and after. A tap that
  found nothing fails the step.
- The task editor clears three-button navigation.
- The editor keyboard journey, one try per navigation mode.
- The app log, for a crash.

The smoke runs `journeys/android-editor-keyboard.sh 1` for the
keyboard. That journey is the proof; run it with more tries when the
keyboard itself is the change.

Every step looks its row up on the current screen before it taps. The
button, editor and keyboard steps take whatever row the screen shows. A
row below the fold cannot fail the pass and cost a second launch. The
three-button step reads the editor's bottom and the navigation bar's top
out of the same dump.

```sh
S=.claude/skills/verify-monkey-tasks/scripts
$S/android-release-smoke.sh ~/code/monkey-tasks/archive/release-1.2.0/monkey-tasks-1.2.0.apk
```

It uses port 5580 unless `ANDROID_VERIFY_PORT` names another instance.
It stops when the launch fails. It exits non-zero when any check fails.
It prints `smoke: pass` or `smoke: fail (N failed checks)`, so a release
stops on it. An emulator another lane started on the port cannot pass for
this run. It prints one evidence folder, and the keyboard journey writes
a second one. `scripts/release.sh` pins `ANDROID_VERIFY_AVD=monkey-tasks-verify`
for this smoke, so a release never shares a lane's per-port AVD.

### Lanes share the queue

A lane is an agent working one PR in its own worktree. Set up the
worktree with `scripts/worktree-setup.sh`. Run `scripts/gate.sh`
before the PR. Lanes wait on the heavy lock, so every slot one takes
delays the rest.

A full gate leaves the web suite to CI. CI runs e2e-web on every PR,
and it costs nothing in a public repo. The merge bar is the local
receipt plus CI's e2e-web green (both shards) on the same head
(ADR `20261126-ci-carries-the-web-suite`). Run `scripts/gate.sh full
--web` when CI is down or the change touches the web build.

When a `beforeEach` hangs at a click, keep the trace and read the page's
last frame time (ticket `20261126-pager-setup-hang`).

Speed tips for this repo:

- `.worktree.env` holds this worktree's `VERIFY_PORT`. Source it, or
  two lanes both take 8300.
- `android-apk.sh` swaps a JS-only change into a cached APK.
- Put launch, drive, `android-cleanup.sh` and `adb kill-server` in one
  script and run it with `heavy-emulator.sh`, so they share one slot.

The gate needs a bullet in `CHANGELOG.md` when a change is visible.
Add one under the next version, or write `Changelog: none` in a
commit message.

### Get an APK

`scripts/android-apk.sh <checkout>` returns a release APK for a
checkout. The swap is fast when the native layer stays the same:

```sh
.claude/skills/verify-monkey-tasks/scripts/android-apk.sh .
```

It computes the `@expo/fingerprint` project hash and a digest of the
exported JS assets, and reads `android.versionCode` from the app
config. Then it looks in `~/code/monkey-tasks/apk-cache` for a base
APK that matches all three. When one exists, it puts the
checkout's JS bundle and `app.config` into that APK. It then aligns
and signs the result with the base's key. That takes about two minutes
and needs no heavy lock, so a lane can run it beside a build. On a miss
it runs `android-build.sh` and keeps the result as the base.

Read the `mode:` line. `swap` means the APK carries the checkout's
JavaScript over a base APK's native layer. `full` means a real build.
A swap proves JavaScript, not native code. The cache holds one APK per
fingerprint and version code. Delete folders under it by hand when the
disk fills.

The `version code:` line is the code the APK's manifest carries, read
back with `aapt2`. A version bump misses the cache and builds a new
base, so the APK installs over the last release. The script stops
when the APK's code differs from the app config.

Every build targets only the host's emulator ABI. That is x86_64 on
Linux, which does not install on the phone, and arm64-v8a on a Mac.
`CLEAN=1` included: the flag changes where the build runs, not which CPU
types it compiles. Set `ARCHS` to build more.

Never ship a swapped APK. `scripts/release.sh` runs the build with
`CLEAN=1` and `ARCHS=armeabi-v7a,arm64-v8a,x86,x86_64`, the only place
that builds all four. A tagged commit forces the full path here. ADR
`20261118-fast-android-proof` records the limits.

The `android` workflow also builds a release APK from a branch in 19 to
45 minutes. Download it into a new, empty folder:

```sh
gh run list --workflow android --branch epic/0047-rebuild --limit 3
gh run download <run id> --name monkey-tasks-apk -D <new empty dir>
```

A release APK cannot load code from Metro, so it tests the pushed code.
To test local edits without a build, install the dev client once
(`gh workflow run android -f dev=true`, artifact `monkey-tasks-dev-apk`).
Then run `adb reverse tcp:8081 tcp:8081` and `npx expo start --dev-client`
in `app/`. The dev client opens the bundle from the host. That path is
not proven yet. It also bundles the dev build, which has the vault test
hooks and slower JavaScript.

### Launch

```sh
.claude/skills/verify-monkey-tasks/scripts/android-launch.sh <apk>   # install this APK
.claude/skills/verify-monkey-tasks/scripts/android-launch.sh         # keep the installed APK
```

It runs the host checks, creates the AVD when missing, and boots
it cold (`-no-snapshot`, 2 cores). It stops after 180 s if no
device appears. A launch that never sees an emulator then fails and
frees the heavy lock. `ANDROID_VERIFY_WAIT` moves that bound. It sets
the zone to Pacific/Auckland and hides ANR dialogs. It turns stylus
handwriting off, because the emulator's touchscreen counts as a stylus.
After a real touch the keyboard then shows a pen toolbar in place of its
keys. Launch also deletes the text an earlier run typed and never saved.
The app would open on that text again. It installs the APK when its
hash changed. It writes the sample vault for the device's today with
`android-seed.ts`, and replaces `/sdcard/Documents/obsidian-vault` with
it. Then it starts the app. Ready means it printed `ready: a task row
shows`. It saves `launch.png` and `launch.xml` in a new run folder and
prints that folder.

The folder grant lives in the AVD's data. It survives a cold boot, a
reinstall and a reseed, because the folder keeps its path. As a result,
launch walks the system picker only when the app shows `connect vault
folder`. That happens on a new AVD, so each port's first launch on its
own AVD walks it once. `FRESH=1` does the same, because it clears the
app data first. The walk needs no hand step. It reads the picker's header
(`Files on ...`, `Files in Documents`, `Files in obsidian-vault`), takes
one step, and waits for the header to change. It ends on `USE THIS
FOLDER` and `ALLOW`. A clear drops the notification permission too, so
launch grants it back before the app starts. App settings such as the
sort order also persist between launches. Use `FRESH=1` when a check
needs them at their defaults.

Launch reads these settings from the environment:

- `ANDROID_VERIFY_PORT`: the console port, 5580.
- `ANDROID_VERIFY_AVD`: `monkey-tasks-verify-<port>`.
- `ANDROID_VERIFY_MEMORY`: guest MB, 2048, or 4096 on a Mac.
- `ANDROID_VERIFY_WAIT`: 180 s for the wait on the device.
- `MOTION`: on.
- `FRESH=1`: clear the app data and grant again. It also removes an app
  that another key signed, such as the release after a release smoke.

Timings on this host (4 cores) follow. A cold boot took 99 to 150 s and
the install 19 to 45 s. They run slower when other work loads the host. The picker
walk took 37 to 76 s. A rerun on a running emulator skips the boot and
an unchanged APK. Keep the emulator running between passes in one lane.
Clean up once at the end, so each extra pass skips the boot.
`MOTION=off` starts with the three animation scales at 0.

On a Mac, launch waits for room on the host before the boot. Room
means a 1-minute load below 1.5 per core. `ANDROID_VERIFY_MAX_LOAD`
moves that bar, and `ANDROID_VERIFY_LOAD_WAIT` (600 s) bounds the
wait. On 2026-12-25 the Journal journey failed on this Mac at host
load 40 and above. The keyboard or a page missed its wait. Linux
has no such wait, since athena's 4 cores often sit at load 9 to 20.
On every host, launch ends only when the device is online and booted.

Start launch through the emulator entry point. It takes both locks and
leaves the emulator and the adb server running:

```sh
S=.claude/skills/verify-monkey-tasks/scripts
$S/heavy-emulator.sh $S/android-launch.sh
```

A hand-written wrapper still needs `flock -o`. A plain `flock` passes
its open lock file to the command. A process that keeps a copy holds the
lock for its whole life, so every later `flock` waits forever. `-o`
closes that copy before the command starts. The script also closes every
inherited file handle above 2 itself.

### Press a notification's button

`scripts/android-press.sh <title> <button> <name>` opens the shade, the app's
group and the notification, and taps a button. Android folds both, so it
walks in until the button shows, and keeps the screen before the tap as
`<name>-buttons.png`. `scripts/android-shade.mjs` does the reading: it takes
the last dump and prints the next tap, `press`, `expand` or `none`.
`journeys/android-reminder-actions.sh` is the model. It writes tasks that
fall due in a few minutes, kills the app, then presses a button on each.

### Prove an update from a published release

The release key signs every release from 1.5.4, and it stays on the
build server. Every build you make carries the public debug key. The
phone refuses your build over such a release with
`INSTALL_FAILED_UPDATE_INCOMPATIBLE`.
Do not uninstall the app to get past it. The update is what you want to
prove. Sign a copy of the published APK with the public key, install the
copy, then install your build over it:

```sh
apksigner sign --ks app/android/app/debug.keystore --ks-pass pass:android \
  --out <copy.apk> <published.apk>
```

Never sign a test build with the release key, on any machine. Only
`scripts/release.sh` uses that key.

`journeys/android-signing-key.sh <published.apk>` proves the one
reinstall that moves a phone to the release key. Run it when
`scripts/release-signing.sh` or `minSdk` changes. It needs an instance
from `android-launch.sh` with a published APK of 1.5.3 or older. It
makes throwaway keys and never uses the real one. Its `reinstall` phase
runs `sync-server.mjs`, a scratch sync server on the real sync code. Run
one or two phases per instance, since the lot takes over 20 minutes. Its
help lists them.

### Time a cold start

`scripts/android-coldstart.sh <label> [runs]` times a cold start of the
installed APK. Each run force-stops the app, records a Perfetto trace
and runs `am start -W`. It waits for the first rows, then stops the
trace. `scripts/coldstart.mjs` reads each trace and prints one table.
The table holds the platform's first frame and the app's own stages.
It holds the rows the first frame draws, and the main thread going
idle. `rows visible` comes from the cached frame when there is one.
`rows ready` comes from the read. It adds the CPU time of the
main and JS threads between the stages. It also lists the CPU by
process during the vault read. Run it through `heavy-emulator.sh`:

```sh
S=.claude/skills/verify-monkey-tasks/scripts
EXPO_PUBLIC_STARTUP_MARKS=1 $S/android-apk.sh .
$S/heavy-emulator.sh $S/android-coldstart.sh before 5
```

The app's stages come from marks in the log. A build made with
`EXPO_PUBLIC_STARTUP_MARKS=1` logs them. A release APK has none, so the
marks cost nothing there. Compare two builds that both carry the marks.
The trace needs `trace_processor_shell`: set `TRACE_PROCESSOR`, or
fetch it once with
`python3 -I get.perfetto.dev/trace_processor --version`.

The runs on one emulator moved by up to a factor of two with the host's
load. Take five runs, read the median and state the range. The table
shows the host's load for each run. The CPU time columns move less than
the wall time. The emulator draws in software, so "rows drawn" holds a
long render thread frame that a phone does not have.

A release Hermes has no sampling profiler. `HermesInternal` lists no
profiler call, and the APK has no `libjsijniprofiler`. The JS thread's
CPU time between the stages stands in for a profile.

`journeys/android-cold-start-vault-change.sh` proves that a vault
change made while the app sat closed shows after a cold start.

`journeys/android-tick-fast-taps.sh` proves that ten taps during one
write make at most two writes. It stops Android's storage process for
the burst, so the first write stays open until the last tap lands. On a
fast host a write can finish between two taps. Each finished write then
allows one more, and a bare count says nothing.

`journeys/android-one-lane.sh` reads the lane of the process that ran the
reminder press. It names every job in order, from `heal torn notes`,
which each start queues first.

### Doctor

```sh
.claude/skills/verify-monkey-tasks/scripts/android-doctor.sh          # host, then instance
.claude/skills/verify-monkey-tasks/scripts/android-doctor.sh --host   # host only
```

Read-only. It checks the SDK, the system image, KVM, the headless qemu
libraries and free memory. Then it checks that the emulator pid is
ours, booted and the right AVD. Next it checks that the device has the
package installed and the vault holds notes. Last, it checks that the app is in
front and a task row shows.
It prints the animation scales and the run folder. Exit code 0 means
drivable. Each `FAIL` line names the fix.

### Drive

`scripts/android-drive.sh` does one step per call. Run it with no
arguments to see every step. The common ones:

```sh
D=.claude/skills/verify-monkey-tasks/scripts/android-drive.sh
$D tap "add task"                                # tap by label, testID or text
$D tap "task-row:Call Mum>>mark done"            # a node inside another node
$D wait "Nothing on this list yet." 10           # wait for a node
$D scroll-to "task-row:Fix bike light" [up]      # scroll until it is clear of the bars
$D swipe "~TODAY" -600 0 300                     # swipe from a node's center
$D hold-drag "task-row:Call Mum" 0 -300 600      # press, hold, then move in steps
$D type "Buy milk tomorrow"; $D key ENTER
$D keyboard up                                   # wait for the drawn, settled keyboard
$D motion off                                    # animation scales to 0, restart the app
$D list                                          # every labelled node on screen
```

`keyboard up` and `keyboard down` read the window manager, not the
app's request. `mInputShown` turns true before the input method's
window draws, and a shot taken then shows no keyboard. The step waits
for the window to draw and for its frame to stop moving. It takes as
long as the host needs. Give it a timeout in seconds as the second
argument.

`type` reads the focused field back, so a key it loses cannot pass
quietly. A controlled field can drop keys: one `input text` sends a
burst faster than the app writes its value back. The keys after that
last write never land. Measured on the 1.2.0 APK under load, a burst
lost the tail in 20 of 20 rounds. The step sends one key per
`input text`, a tenth of a second apart, and reads the field after.
When it still does not match, it empties the field and sends the whole
text again. It tries three times at most, then fails with the text it
wanted and the text it read. A field that already held text appends;
both readings pass.

### A journey types at human speed

- Type at 0.1 s per key or faster, as a person does.
- No `sleep` between a tap and the typing after it.
- A sleep there hides a race the app must survive.
- When a journey fails on input, fix the field.
- A timing change that makes it pass is a bug to find.
- Twice a lane slowed a journey and hid a real typing bug.
- The first was #274's fast typing, slowed to 0.4 s per key.
- The second was the Journal's @ pick on 2026-12-04.
- Waits for a UI state are fine: `wait`, `gone`, `keyboard up`.
- A sleep after the keyboard is down waits for the write.

A handle matches `content-desc` (the accessibility label), then
`resource-id` (the `testID`), then text. A handle matches exactly, or as a
substring with a leading `~`. `outer>>inner` finds inner within outer's bounds.
Use it for `mark done` and `open task`, which every row has. `@x,y` is
a known point. Read it with `bounds` first when a recording must start
on the gesture. The handles are the tab names, `add task`, `send task`,
`open task`, `mark done`, `mark not done` and `save task`.

The list and pane handles are `sort list`, `list menu` and `connect
vault folder`. The testIDs are `task-row:<name>`, `list-pager`,
`repair-notice` and `reorder-grip:<name>`.

Proven on the emulator so far: `tap`, `wait`, `scroll-to`, `swipe`,
`frames`, `record`, `note`, `type` and `log`.
`hold-drag` and `drag` exist but have not run on an APK. Test one
before you use it.

A journey takes the path of a sample note from `sample_note "<name>"`,
which `android-env.sh` holds. It reads the path from the sample vault, so
a note that moves folder takes the journey with it.
`scripts/check-journey-notes.mjs` runs in CI. It fails on a name the
sample vault does not hold, and on a sample note's path typed by hand.

Make a journey safe to run again: `journeys/android-list-swipe.sh` is
the model, since it undoes its own change.
`journeys/android-editor-keyboard.sh` proves the keyboard and the text
handle in the task editor, in both navigation modes.
`journeys/android-typed-drafts.sh` and `journeys/android-inbox-edit.sh`
prove that typed text comes back. Both read their restarts from
`scripts/android-drafts.sh`. The feature map says which recipes run on
Android.

### Evidence

Every step that saves something writes to the run folder that launch
made, under `app/build/verify/evidence/android-<stamp>/`.
`$D new-run` starts another. `$D run` prints the current one.

- `$D shot <name>` saves a screenshot.
- `$D frames <name> <secs> <step...>` records every frame while one step runs and for secs after. It writes `NN.png` and `sheet.png`, a grid in order, to `<name>-frames/`. Read the grid to see motion. The host has no ffmpeg, so this is how an agent watches a gesture.
- `$D record <name> <secs> <step...>` saves an mp4 for a human.
- `$D dump <name>` saves the screen tree as `.xml` and a readable `.txt`.
- `$D note "Tasks/<name>.md" <tag>` prints a note from the device and keeps it as `note-<tag>.md`.
- `$D log [name]` saves the React Native and crash log, and the app process log.
- A launch or step that fails saves `failed-<time>-<step>.adb.log`. It
  holds the adb server's lines for this emulator since the step began,
  and the guest's adbd lines. The guest memory allocations that failed
  follow, largest first. Look there first after `adb: device offline`.
  The kernel log leaves those allocations out, and launch turns on a
  trace that keeps them. A `has` that finds no node saves nothing, and
  so does a step that a signal ends. A step that a journey expects to
  fail does.
- `launch-last-adb.txt` holds the last adb command that launch ran
  itself, its error and its status. When one stops a launch, look
  there. The drive steps inside a launch are not in it.
- `scripts/android-handle.mjs <shot.png> ...` reads a shot and reports
  the text field's insertion handle against the caret. It prints `ok`,
  `no caret`, `no handle` or `stranded`, one line per shot, and exits
  nonzero when any shot reads stranded. Both draw in the accent ink, so
  one pass finds both. A stranded handle is the fault a sheet leaves
  when it lifts a text field with a transform.

  Android fades the handle out by itself, 4000 ms after it shows
  (`DELAY_BEFORE_HANDLE_FADES_OUT` in `android.widget.Editor`). Read the
  handle from a frame taken at the tap. A shot after that window reads
  `no handle`, and that matches the platform.

- `scripts/android-color.mjs <shot.png> ...` prints each shot's mean
  colour and its luma, one line per shot. Compare two shots to prove a
  repaint, such as a palette switch: `luma` falls from the light paper
  to Midnight's. It reads only, and exits nonzero on a file it cannot
  unpack.

Proof standards: drive the user path, capture the action and the
result, and read the note back for every write. For motion, compare a
`frames` grid with motion on against one with `motion off`. A claim
about the keyboard needs `$D keyboard up` before the shot. Leave the
app with motion on.

### Cleanup

```sh
.claude/skills/verify-monkey-tasks/scripts/android-cleanup.sh               # stop our emulator
.claude/skills/verify-monkey-tasks/scripts/android-cleanup.sh --delete-avd  # and delete the AVD
```

It stops only the emulator pid that launch recorded, and only while
that pid runs our AVD on our port. It never kills by name. It removes
the state file and the seed folder. The evidence and the AVD stay.
Doctor exits nonzero after cleanup.

### What the emulator proves, and what needs the phone

The emulator proves UI-thread motion, frame by frame. The frames carry
no timestamps. It proves native gesture arbitration under `adb input`
touches, and the release JavaScript bundle. It also proves the SAF grant
and real file writes, app restart, and that the app runs on API 35. The
emulator also has a soft keyboard, but no run has driven the capture
sheet with it yet.

It does not prove feel and frame rate on real hardware. The emulator
renders in software, on a shared host. It also does not prove
multi-touch and finger size, haptics, and notifications and their
timing. Nor does it prove the owner's keyboard app and its insets, or
the owner's file provider and Obsidian sync. Battery or doze behavior
also stays unproven. Leave those to the phone pass, and say so in the report.

### Android gotchas

- Run one driver per emulator. Two `uiautomator dump` calls at once crash the second one.
- A cold boot on a busy host makes System UI miss ANR deadlines. Launch hides the dialogs. The log still records each ANR.
- An emulator that ran for about two hours stopped drawing RGB frames and
  lost its accessibility service. A cold boot fixed it. A per-port AVD does
  not change that, so cold boot a long run before a new check.
- A starved emulator stops drawing (screenshots come back black) and drops taps. The picker walk then fails with `picker-stuck.txt`. Wait for the host to calm down, or stop the other load, and launch again. Once the grant exists, launch no longer needs the picker.
- Heavy screen capture can spoil a gesture. A `screencap` loop during a swipe left the page unturned. `frames` uses `screenrecord`, and the same swipe turned the page.
- A swipe that ends off screen reads as a system gesture. Drive clamps the end to the screen.
- An open notification shade covers the app, and no task row can show
  under it. A run that presses a notification button can leave it open.
  Every start of the app shuts it first: `android-launch.sh`, `$D restart`,
  `$D new-run` (so each journey) and `android-coldstart.sh` call
  `collapse_shade` from `android-env.sh`. A script of your own that starts
  the app should call it too.
- A good app can fail a check that runs over midnight on the phone. In a
  journey that depends on the day, call `phone_to_midday` from
  `android-env.sh` before you start the app. The phone then has a zone
  whose time is between 12:00 and 13:00. It gets Pacific/Auckland back
  when the journey ends. Automatic zone detection stays off on that AVD.
  The day there can be one before the day launch seeded. Write each date
  the check needs. A running app keeps the zone it started with, so
  restart the app before you drive it by hand.
- `FRESH=1` clears the app data, so the notification permission goes.
  Launch grants it again, so no prompt covers the app.
- After `force-stop` the old window lingers in the screen tree for a moment. `$D restart` waits for it to go.
- An APK built before ADR 0045 keeps the old tail of a note after a shorter write (ticket 0076). Compare notes byte for byte after an edit that removes text.

### Android helpers

- `android-env.sh` holds the names, paths and state for one port. The other scripts source it.
- `android-port.sh` refuses a port adb cannot keep. `android-env.sh` and the heavy wrappers source it.
- `android-apk.sh <checkout> [--full]` returns an APK, swapping the JS bundle when it can.
- `apk-variant.py <in> <out> <code> [abi]` copies an APK with another version code, unsigned.
- `android-grant.sh` opens the app and walks the folder picker. Launch and the signing journey source it.
- `sync-server.mjs <db> <port> <token file>` serves a scratch task database, and counts requests at `/facts`.
- `android-build.sh <checkout>` runs the full release build in its own capped unit.
- `android-release-smoke.sh <apk>` runs the release smoke in its own capped unit.
- `web-suite.sh <checkout> <tag> <port>` runs the full web suite in its own capped unit.
- `heavy-emulator.sh <script> [args]` runs an emulator script under both locks.
- `android-idle-watch.sh` stops an emulator that nothing has used for
  `ANDROID_VERIFY_IDLE` seconds.
- `heavy.sh` is the prelude the scripts above source.
- `lock-holder.sh` finds a lock's holder among the caller's parents.
- `android-launch.sh [apk]` boots, installs, seeds, grants and waits.
- `android-doctor.sh [--host]` is the read-only check.
- `android-drive.sh <step>` drives and saves evidence.
- `android-cleanup.sh [--delete-avd]` stops our emulator.
- `android-seed.ts <out dir> <YYYY-MM-DD> [seeds]` writes the sample vault for a day. Run it from `app/` with `npx tsx`.
- `android-ui.mjs <dump.xml> find|text|focused|list [handle]` reads a screen tree.
- `android-frames.mjs <frames.raw> <out dir> [columns]` turns raw `screenrecord` frames into PNGs and a grid.
- `android-handle.mjs <shot.png> ...` reads the insertion handle and the caret from a shot.
- `android-color.mjs <shot.png> ...` reads each shot's mean colour and luma.
- `png.mjs` unpacks a PNG for the two readers above.
