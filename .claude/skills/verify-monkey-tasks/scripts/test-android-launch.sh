#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"

stop_emulators() {
    local state pid
    for state in "$tmp"/*/repo/app/build/verify/android-*.state; do
        [ -f "$state" ] || continue
        pid=$(sed -n 's/^pid=//p' "$state" | tail -1)
        if [ -n "$pid" ]; then
            kill "$pid" 2>/dev/null || true
        fi
    done
}

cleanup() {
    stop_emulators
    rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
    printf 'test-android-launch: %s\n' "$*" >&2
    exit 1
}

if [ "$(uname -s)" != Linux ] || ! command -v setsid >/dev/null; then
    echo "test-android-launch: skipped, launch needs Linux /proc and setsid"
    exit 0
fi

fixture() {
    local dir="$tmp/$1"
    local skill="$dir/repo/.claude/skills/verify-monkey-tasks"
    local sdk="$dir/sdk"
    mkdir -p "$skill" "$dir/repo/app" "$dir/fake" "$dir/bin" \
        "$sdk/platform-tools" "$sdk/emulator" "$sdk/cmdline-tools/latest/bin" \
        "$sdk/system-images/android-35/google_apis/x86_64"
    cp -R "$scripts" "$skill/scripts"
    printf '#!/usr/bin/env bash\nexit 0\n' >"$skill/scripts/android-idle-watch.sh"
    git -C "$dir/repo" init -q

    cat >"$sdk/platform-tools/adb" <<'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = -s ]; then shift 2; fi
printf '%s\n' "$*" >>"$FAKE/adb.log"
offline=$(cat "$FAKE/offline")
take() {
    local left
    left=$(cat "$FAKE/$1")
    [ "$left" -gt 0 ] || return 1
    echo $((left - 1)) >"$FAKE/$1"
}
case "${1:-}" in
    devices) echo "List of devices attached"; exit 0 ;;
    get-state)
        if [ "$offline" -gt 0 ]; then echo offline; else echo device; fi
        exit 0
        ;;
    root)
        if [ "$offline" -gt 0 ]; then
            echo "error: device offline" >&2
            exit 1
        fi
        if take root-refusals; then
            echo "adb: unable to connect for root: closed" >&2
            exit 1
        fi
        if [ -f "$FAKE/rooted" ]; then
            echo "adbd is already running as root"
            exit 0
        fi
        touch "$FAKE/rooted"
        echo 2 >"$FAKE/offline"
        echo "restarting adbd as root"
        exit 0
        ;;
    exec-out)
        case "$2" in
            cat) if take launcher-dumps; then cat "$FAKE/launcher.xml"; else cat "$FAKE/screen.xml"; fi ;;
            screencap) printf 'PNG' ;;
        esac
        exit 0
        ;;
    logcat)
        if [ -f "$FAKE/events.log" ]; then cat "$FAKE/events.log"; fi
        exit 0
        ;;
    pull) cp "$FAKE/$(basename "$2")" "$3"; exit 0 ;;
    shell) shift ;;
    *) exit 0 ;;
esac
if take offline; then
    echo "error: device offline" >&2
    exit 1
fi
case "$*" in
    "settings put global hide_error_dialogs 1")
        if take settings-refusals; then
            echo "Failure calling service settings" >&2
            exit 1
        fi
        ;;
    "getprop sys.boot_completed") echo 1 ;;
    "id -u") if [ -f "$FAKE/rooted" ]; then echo 0; else echo 2000; fi ;;
    "date +%F") echo 2026-12-21 ;;
    "date +%s") echo 1766300000 ;;
    "pidof "*) if take alive; then echo 3100; fi ;;
    "head -1 /proc/stat") echo "cpu  100 0 100 700 0 0 0 0 0 0" ;;
    "am start -W "*) printf 'Status: ok\nLaunchState: COLD\nTotalTime: 4200\nWaitTime: 4300\nComplete\n' ;;
    "perfetto -c - --txt -o "*)
        echo "Connected to the Perfetto traced service"
        while [ ! -f "$FAKE/trace-stopped" ]; do sleep 0.2; done
        printf 'trace' >"$FAKE/verify.pftrace"
        ;;
    "pkill -INT -x perfetto") touch "$FAKE/trace-stopped" ;;
    "pm path "*) echo "package:/data/app/base.apk" ;;
    "find /data/anr "*) (cd "$FAKE" && ls -1 | sed -n 's|^anr_|/data/anr/anr_|p') ;;
    "input tap "*)
        set -- $*
        if [ "$3 $4" = "$(cat "$FAKE/wait-at")" ]; then
            cp "$FAKE/app.xml" "$FAKE/screen.xml"
        fi
        ;;
esac
exit 0
EOF
    cat >"$sdk/emulator/emulator" <<'EOF'
#!/usr/bin/env bash
if [ "${1:-}" = -accel-check ]; then
    echo "KVM (version 12) is installed and usable."
    exit 0
fi
while :; do sleep 1; done
EOF
    cat >"$sdk/cmdline-tools/latest/bin/avdmanager" <<'EOF'
#!/usr/bin/env bash
echo "$ANDROID_VERIFY_AVD"
EOF
    cat >"$dir/bin/npx" <<'EOF'
#!/usr/bin/env bash
mkdir -p "$4"
EOF
    chmod +x "$sdk/platform-tools/adb" "$sdk/emulator/emulator" \
        "$sdk/cmdline-tools/latest/bin/avdmanager" "$dir/bin/npx"

    cat >"$dir/fake/app.xml" <<'EOF'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node text="" resource-id="" class="android.widget.FrameLayout" content-desc="" bounds="[0,0][1080,2400]"><node text="Call Mum" resource-id="" class="android.view.ViewGroup" content-desc="task-row:Call Mum" bounds="[0,300][1080,420]" /></node></hierarchy>
EOF
    cat >"$dir/fake/anr.xml" <<'EOF'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node text="" resource-id="" class="android.widget.FrameLayout" content-desc="" bounds="[0,0][1080,2400]"><node text="System UI isn't responding" resource-id="android:id/alertTitle" class="android.widget.TextView" content-desc="" bounds="[100,900][980,980]" /><node text="Close app" resource-id="android:id/aerr_close" class="android.widget.Button" content-desc="" bounds="[100,1000][980,1100]" /><node text="Wait" resource-id="android:id/aerr_wait" class="android.widget.Button" content-desc="" bounds="[100,1100][980,1200]" /></node></hierarchy>
EOF
    cat >"$dir/fake/launcher.xml" <<'EOF'
<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node text="Phone" resource-id="" class="android.widget.TextView" content-desc="Phone" bounds="[100,2000][300,2200]" /></hierarchy>
EOF
    echo "540 1150" >"$dir/fake/wait-at"
    echo 0 >"$dir/fake/root-refusals"
    echo 0 >"$dir/fake/settings-refusals"
    echo 0 >"$dir/fake/offline"
    echo 0 >"$dir/fake/alive"
    echo 0 >"$dir/fake/launcher-dumps"
    cp "$dir/fake/app.xml" "$dir/fake/screen.xml"
}

launch() {
    local dir="$tmp/$1" rc=0
    FAKE="$dir/fake" ANDROID_HOME="$dir/sdk" PATH="$dir/bin:$PATH" \
        ANDROID_VERIFY_PORT=5584 ANDROID_VERIFY_AVD=test-avd \
        ANDROID_VERIFY_MEMORY=64 ANDROID_VERIFY_WAIT="${3:-180}" \
        timeout "${2:-60}" \
        "$dir/repo/.claude/skills/verify-monkey-tasks/scripts/android-launch.sh" \
        >"$tmp/$1.out" 2>&1 </dev/null || rc=$?
    echo "$rc"
}

# A fresh boot that refuses the first setting and adb root twice still
# gets root and launches. The adbd restart after root is no refusal, and
# neither is a System UI ANR while the app starts.
fixture refused
echo 2 >"$tmp/refused/fake/root-refusals"
echo 1 >"$tmp/refused/fake/settings-refusals"
echo 2 >"$tmp/refused/fake/launcher-dumps"
cat >"$tmp/refused/fake/events.log" <<'EOF'
12-21 10:00:05.000 I/am_anr  (  600): [0,900,com.android.systemui,820559428,Input dispatching timed out]
EOF
rc=$(launch refused)
[ "$rc" -eq 0 ] || fail "a slow boot stopped the launch (exit $rc): $(cat "$tmp/refused.out")"
grep -q 'ready: a task row shows' "$tmp/refused.out" ||
    fail "the launch did not reach a task row: $(cat "$tmp/refused.out")"
grep -q 'the device refused adb root (adb: unable to connect for root: closed)' "$tmp/refused.out" ||
    fail "no line for the refusal: $(cat "$tmp/refused.out")"
grep -q 'adb root accepted after 2 refusals' "$tmp/refused.out" ||
    fail "no line for the accept: $(cat "$tmp/refused.out")"
hide=$(grep -n 'settings put global hide_error_dialogs 1' "$tmp/refused/fake/adb.log" | tail -1 | cut -d: -f1)
root=$(grep -n '^root$' "$tmp/refused/fake/adb.log" | head -1 | cut -d: -f1)
[ -n "$hide" ] || fail "the launch never hid error dialogs"
[ "$hide" -lt "$root" ] || fail "the launch hid error dialogs after adb root"
[ "$(grep -c 'hide_error_dialogs' "$scripts/android-launch.sh")" -eq 1 ] ||
    fail "android-launch.sh sets hide_error_dialogs in more than one place"
grep -Eq '^logcat -d -b events -T [0-9]+\.000 -s am_anr$' "$tmp/refused/fake/adb.log" ||
    fail "the launch did not read am_anr since the start: $(grep '^logcat' "$tmp/refused/fake/adb.log")"
grep -q '^launch split, s: boot [0-9]' "$tmp/refused.out" ||
    fail "an untraced launch printed no split: $(cat "$tmp/refused.out")"
grep -q '^main thread: no trace, run with LAUNCH_TRACE=1$' "$tmp/refused.out" ||
    fail "an untraced launch did not say why it has no main thread: $(cat "$tmp/refused.out")"
! grep -q 'perfetto' "$tmp/refused/fake/adb.log" || fail "an untraced launch started a trace"

# A device that never takes root stops the launch within the device wait.
fixture never
echo 1000 >"$tmp/never/fake/root-refusals"
rc=$(launch never 30 4)
[ "$rc" -ne 124 ] || fail "a device that never takes root hung the launch"
[ "$rc" -ne 0 ] || fail "a device that never takes root still launched"
grep -q 'no root shell on emulator-5584 after 4 s' "$tmp/never.out" ||
    fail "no stop line for a device that never takes root: $(cat "$tmp/never.out")"

# A System UI ANR dialog over the app gets Wait, and the launch goes on.
fixture anr
cp "$tmp/anr/fake/anr.xml" "$tmp/anr/fake/screen.xml"
rc=$(launch anr 30)
[ "$rc" -eq 0 ] || fail "an ANR dialog stopped the launch (exit $rc): $(cat "$tmp/anr.out")"
grep -q "android-drive: chose Wait on 'System UI isn't responding'" "$tmp/anr.out" ||
    fail "no line for the ANR dialog: $(cat "$tmp/anr.out")"
grep -q '^shell input tap 540 1150$' "$tmp/anr/fake/adb.log" ||
    fail "the launch did not tap Wait"
grep -q 'ready: a task row shows' "$tmp/anr.out" ||
    fail "the launch did not go on after Wait: $(cat "$tmp/anr.out")"

# An app that stops responding as it starts gets closed, since dialogs
# are hidden. The launch stops at once with the app's main thread.
fixture app-anr
cp "$tmp/app-anr/fake/launcher.xml" "$tmp/app-anr/fake/screen.xml"
echo 3 >"$tmp/app-anr/fake/alive"
cat >"$tmp/app-anr/fake/events.log" <<'EOF'
12-21 10:00:05.000 I/am_anr  (  600): [0,3100,dev.monkey.monkeytasks,820559428,Input dispatching timed out]
EOF
cat >"$tmp/app-anr/fake/anr_2026-12-21-10-00-05-000" <<'EOF'
----- pid 900 at 2026-12-21 10:00:05.000 -----
Cmd line: com.android.systemui

"main" prio=5 tid=1 Native
  at android.os.MessageQueue.nativePollOnce(Native method)

----- pid 3100 at 2026-12-21 10:00:05.000 -----
Cmd line: dev.monkey.monkeytasks

"main" prio=5 tid=1 Blocked
  | group="main" sCount=1 ucsCount=0 flags=1
  at dev.monkey.Fake.holdsTheMainThread(Fake.java:12)

"Signal Catcher" daemon prio=10 tid=2 Runnable
  at dev.monkey.Fake.notMain(Fake.java:1)
EOF
rc=$(launch app-anr 60)
[ "$rc" -ne 124 ] || fail "an app ANR kept the launch waiting: $(cat "$tmp/app-anr.out")"
[ "$rc" -ne 0 ] || fail "an app ANR still launched"
grep -q 'the app stopped responding as it started, and Android closed it' "$tmp/app-anr.out" ||
    fail "no line for the app ANR: $(cat "$tmp/app-anr.out")"
grep -q '^    at dev.monkey.Fake.holdsTheMainThread(Fake.java:12)$' "$tmp/app-anr.out" ||
    fail "the launch did not print the app's main thread: $(cat "$tmp/app-anr.out")"
! grep -q 'nativePollOnce\|notMain' "$tmp/app-anr.out" ||
    fail "the launch printed a thread that is not the app's main: $(cat "$tmp/app-anr.out")"
evidence=$(sed -n 's/^ANR evidence: //p' "$tmp/app-anr.out")
[ -f "$evidence/anr_2026-12-21-10-00-05-000" ] || fail "the launch kept no ANR trace in '$evidence'"
[ -f "$evidence/logcat.txt" ] || fail "the launch kept no log in '$evidence'"
[ "$(grep -c '^shell pidof ' "$tmp/app-anr/fake/adb.log")" -eq 4 ] ||
    fail "the launch did not wait for Android to close the app before the pull"

# A traced launch under load keeps the trace, its phases, the load and
# the host's run queue, stops its busy loops, and prints the split.
fixture traced
rc=$(export LAUNCH_TRACE=1 LAUNCH_LOAD=2 TRACE_PROCESSOR="$tmp/none"; launch traced)
[ "$rc" -eq 0 ] || fail "a traced launch stopped (exit $rc): $(cat "$tmp/traced.out")"
kept="$(sed -n 's/^evidence: //p' "$tmp/traced.out")/launch"
[ "$(cat "$kept/trace.pftrace" 2>/dev/null)" = trace ] || fail "the launch kept no trace in '$kept'"
log="$tmp/traced/fake/adb.log"
traced=$(grep -n '^shell perfetto -c - --txt -o ' "$log" | cut -d: -f1)
started=$(grep -n '^shell am start -W .* -n dev.monkey.monkeytasks/.MainActivity$' "$log" | cut -d: -f1)
[ -n "$traced" ] && [ -n "$started" ] && [ "$traced" -lt "$started" ] ||
    fail "the trace did not start before the app: $(grep -E 'perfetto|am start' "$log")"
grep -q '^shell pkill -INT -x perfetto$' "$log" || fail "the launch did not stop the trace"
[ "$(cut -d' ' -f1 "$kept/phases.txt" | tr '\n' ' ')" = "booted root installed seeded traced started rows trace-stopped ready " ] ||
    fail "wrong phases: $(cat "$kept/phases.txt")"
head -1 "$kept/load.txt" | grep -Eq '^burners 2 cpus [0-9,-]+ of [0-9]+$' ||
    fail "the load file does not state the load: $(cat "$kept/load.txt")"
grep -Eq '^[0-9]+ [0-9.]+ [0-9.]+ [0-9.]+$' "$kept/load.txt" || fail "the load file has no sample"
grep -Eq '^start [0-9]+ [0-9]+ [0-9]+$' "$kept/host-sched.txt" && grep -Eq '^end [0-9]+ [0-9]+ [0-9]+$' "$kept/host-sched.txt" ||
    fail "no host run queue snapshots: $(cat "$kept/host-sched.txt" 2>/dev/null)"
grep -q '^start cpu ' "$kept/guest-stat.txt" || fail "no guest cpu snapshot"
grep -q '^  am start -W: ok, TotalTime 4200 ms, WaitTime 4300 ms' "$tmp/traced.out" ||
    fail "no am start line: $(cat "$tmp/traced.out")"
grep -Eq '^launch split, s: boot [0-9.]+, root and settings [0-9.]+, install [0-9.]+, seed [0-9.]+, trace and shade [0-9.]+, start to first frame 4.2, first frame to a task row [0-9.]+, trace stop [0-9.]+, final checks [0-9.]+, total [0-9.]+$' "$tmp/traced.out" ||
    fail "wrong split: $(cat "$tmp/traced.out")"
grep -q '^load: 2 burners on cpus ' "$tmp/traced.out" || fail "the report does not state the load"
grep -q '^main thread: trace kept, no trace_processor_shell' "$tmp/traced.out" ||
    fail "the report does not say why it skipped the trace: $(cat "$tmp/traced.out")"
! pgrep -f "^bash -c .* launch-load " >/dev/null || fail "the busy loops outlived the launch"

echo "test-android-launch: ok"
