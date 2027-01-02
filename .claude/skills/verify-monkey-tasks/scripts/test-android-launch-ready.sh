#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
pids=()

fail() {
    printf 'test-android-launch-ready: %s\n' "$*" >&2
    exit 1
}

. "$scripts/stand-in.sh"

command -v lsof >/dev/null || fail "lsof is needed: the Mac lock check runs on this host"

repo=$tmp/repo
skill=$repo/.claude/skills/verify-monkey-tasks
state=$repo/app/build/verify/android-5584.state
mkdir -p "$skill" "$tmp/bin" "$tmp/avd" \
    "$tmp/sdk/system-images/android-35/google_apis/arm64-v8a" \
    "$tmp/sdk/emulator/qemu/darwin-aarch64"
cp -R "$scripts" "$skill/scripts"
git -C "$repo" init -q
git -C "$repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m fixture
printf '#!/bin/sh\n' >"$tmp/sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64-headless"
chmod +x "$tmp/sdk/emulator/qemu/darwin-aarch64/qemu-system-aarch64-headless"

stop_lane() {
    local key pid
    for key in pid watcher; do
        if [ -f "$state" ]; then
            pid=$(sed -n "s/^$key=//p" "$state" | tail -1)
            if [ -n "$pid" ]; then kill "$pid" 2>/dev/null || true; fi
        fi
    done
    rm -f "$state"
}

cleanup() {
    stop_lane
    for pid in "${pids[@]}"; do
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    done
    rm -rf "$tmp"
}
trap cleanup EXIT

cat >"$tmp/bin/uname" <<'EOF'
#!/bin/sh
case "$1" in
    -m) echo arm64 ;;
    *) echo Darwin ;;
esac
EOF
cat >"$tmp/bin/sysctl" <<'EOF'
#!/bin/sh
case "$2" in
    hw.ncpu) echo 10 ;;
    vm.loadavg)
        if [ -e "$STUB_DIR/emulator-up" ]; then load=$LOAD_AFTER_BOOT; else load=$LOAD_BEFORE_BOOT; fi
        echo "{ $load $load $load }"
        ;;
esac
EOF
cat >"$tmp/bin/vm_stat" <<'EOF'
#!/bin/sh
echo "Mach Virtual Memory Statistics: (page size of 16384 bytes)"
echo "Pages free:                               ${FREE_PAGES:-500000}."
EOF
cat >"$tmp/bin/emulator" <<'EOF'
#!/bin/sh
if [ "$1" = -accel-check ]; then
    printf 'accel:\n0\nHypervisor.Framework\naccel\n'
    exit 0
fi
echo "$*" >"$STUB_DIR/emulator-args"
exec 3<>"$STUB_DIR/booting"
echo up >&3
touch "$STUB_DIR/emulator-up"
exec perl -e 'sleep 120' -- "$@"
EOF
cat >"$tmp/bin/avdmanager" <<'EOF'
#!/bin/sh
echo "$*" >>"$STUB_DIR/avd-calls"
if [ "$1" = create ]; then
    mkdir -p "$ANDROID_AVD_HOME/$4.avd"
    echo hw.keyboard=no >"$ANDROID_AVD_HOME/$4.avd/config.ini"
fi
exit 0
EOF
cat >"$tmp/bin/adb" <<'EOF'
#!/bin/sh
if [ "$1" = -s ]; then shift 2; fi
in_guest() {
    sh -c "$(printf '%s\n' "$1" | sed "s#/sys/kernel/tracing#$STUB_DIR/tracing#g")"
    exit $?
}
case "$*" in
    "shell uiautomator dump"*)
        echo "12-27 04:29:04.329 emulator-5584: connection terminated: read failed" >>"$STUB_DIR/adb-server.log"
        echo "12-27 04:29:04.400 emulator-5578: another lane" >>"$STUB_DIR/adb-server.log"
        if [ -e "$STUB_DIR/adb-drops" ]; then exit 1; fi
        ;;
    install*)
        if [ -e "$STUB_DIR/other-signer" ]; then
            echo "adb: failed to install app.apk: Failure [$(cat "$STUB_DIR/other-signer")]" >&2
            exit 1
        fi
        if [ -e "$STUB_DIR/uninstalled" ]; then echo Success; exit 0; fi
        echo "adb: failed to install app.apk: Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]" >&2
        exit 1
        ;;
    uninstall*) rm -f "$STUB_DIR/other-signer"; touch "$STUB_DIR/uninstalled"; echo Success ;;
    root)
        if [ -e "$STUB_DIR/root-refused" ]; then echo "adbd cannot run as root in production builds"; exit 0; fi
        if [ -e "$STUB_DIR/device-gone" ]; then touch "$STUB_DIR/link-down"; fi
        if [ -e "$STUB_DIR/reply-lost" ] || [ -e "$STUB_DIR/device-gone" ]; then
            echo "adb: unable to connect for root: closed" >&2
            exit 1
        fi
        ;;
    "shell id -u")
        if [ -e "$STUB_DIR/link-down" ]; then echo "adb: device offline" >&2; exit 1; fi
        if [ -e "$STUB_DIR/root-refused" ]; then echo 2000; exit 0; fi
        if [ -e "$STUB_DIR/late-restart" ]; then
            asks=$(($(cat "$STUB_DIR/late-restart") + 1))
            echo "$asks" >"$STUB_DIR/late-restart"
            case $asks in
                1) echo 2000; exit 0 ;;
                2) echo "adb: device offline" >&2; exit 1 ;;
            esac
        fi
        echo 0
        ;;
    wait-for-device)
        if [ -e "$STUB_DIR/link-down" ]; then echo "adb: device offline" >&2; exit 1; fi
        [ -e "$STUB_DIR/emulator-up" ] || read -r _ <"$STUB_DIR/booting"
        ;;
    devices) echo "List of devices attached" ;;
    server-status) printf 'version: "37.0.3"\nlog_absolute_path: "%s/adb-server.log"\n' "$STUB_DIR" ;;
    "logcat -d"*adbd*) echo "12-27 04:29:04.383 I/adbd: host-18: connection terminated: write failed" ;;
    *events/kmem/mm_page_alloc*) in_guest "$2" ;;
    *instances/verify/trace*)
        cat >/dev/null
        trace=$STUB_DIR/tracing/instances/verify
        event=$trace/events/kmem/mm_page_alloc
        if [ "$(cat "$event/enable")" = 1 ]; then
            {
                echo "adbd-1604 mm_page_alloc: page=0 pfn=0x0 order=5"
                grep -qx 'pfn == 18446744073709551615' "$event/filter" ||
                    echo "init-1 mm_page_alloc: page=0 pfn=0x8a2f1 order=9"
                seq 250 | sed 's/.*/kswapd0-57 mm_page_alloc: page=0 pfn=0x0 order=0/'
            } >"$trace/trace"
        fi
        in_guest "$2"
        ;;
    get-state) cat "$STUB_DIR/state" ;;
    "shell getprop sys.boot_completed") echo 1 ;;
    "shell date +%F") echo 2026-12-26 ;;
    "shell pm path"*) echo package:/data/app/base.apk ;;
    "exec-out cat"*)
        echo '<?xml version="1.0"?><hierarchy rotation="0"><node index="0" text="" resource-id="" class="android.view.View" package="dev.monkey.monkeytasks" content-desc="task-row:Buy stamps" bounds="[0,400][1080,520]" /></hierarchy>'
        ;;
esac
exit 0
EOF
cat >"$tmp/bin/npx" <<'EOF'
#!/bin/sh
while [ $# -gt 0 ] && [ "${1%.ts}" = "$1" ]; do shift; done
shift
mkdir -p "$1"
EOF
chmod +x "$tmp/bin/"*

export PATH="$tmp/bin:$PATH" STUB_DIR=$tmp ANDROID_HOME=$tmp/sdk JAVA_HOME=$tmp/jdk
export ANDROID_AVD_HOME=$tmp/avd ANDROID_VERIFY_PORT=5584 ANDROID_VERIFY_LOAD_WAIT=3
export MONKEY_EMULATOR_LOCK_FILE=$tmp/emulator.lock
unset ANDROID_VERIFY_AVD ANDROID_VERIFY_MAX_LOAD ANDROID_VERIFY_MEMORY MONKEY_HEAVY_LOCK
launch=$skill/scripts/android-launch.sh

fresh() {
    stop_lane
    rm -rf "$tmp/avd"/* "$tmp/emulator-up" "$tmp/emulator-args" "$tmp/avd-calls" "$tmp/tracing" "$tmp/booting"
    mkfifo "$tmp/booting"
    mkdir -p "$tmp/tracing/instances/verify/events/kmem/mm_page_alloc"
    : >"$tmp/avd-calls"
    echo "${1:-device}" >"$tmp/state"
    export LOAD_BEFORE_BOOT=${2:-2} LOAD_AFTER_BOOT=${3:-2}
}

fresh device 2 2
out=$(timeout 60 "$launch" 2>&1) || fail "a launch on a quiet host failed: $out"
grep -qF "ready: a task row shows" <<<"$out" || fail "a quiet launch did not say ready: $out"
grep -qE -- '-memory 4096( |$)' "$tmp/emulator-args" ||
    fail "a Mac guest did not boot with 4096 MB: $(cat "$tmp/emulator-args")"

first_watcher=$(sed -n 's/^watcher=//p' "$state")
out=$(timeout 60 "$launch" 2>&1) || fail "a second launch on a live emulator failed: $out"
grep -qF "idle watcher $first_watcher is up" <<<"$out" || fail "a second launch did not keep its watcher: $out"
kill "$first_watcher"
stand_in not-a-watcher
sed "s/^watcher=.*/watcher=$stand_in_pid/" "$state" >"$state.next"
mv "$state.next" "$state"
out=$(timeout 60 "$launch" 2>&1) || fail "a launch with an old watcher pid failed: $out"
grep -qF "stops the emulator after" <<<"$out" || fail "a launch took another process for its watcher: $out"

ended_by_cleanup() {
    local rc=0
    kill -KILL "$1" 2>/dev/null || true
    wait "$1" 2>/dev/null || rc=$?
    [ "$rc" != 137 ]
}
for key in pid watcher; do
    fresh device 2 2
    stand_in -avd another-lane -port 5582 -no-window
    other_emulator=$stand_in_pid
    echo "$key=$other_emulator" >"$state"
    out=$(timeout 60 "$skill/scripts/android-cleanup.sh" 2>&1) || fail "cleanup failed on an old $key: $out"
    if ended_by_cleanup "$other_emulator"; then fail "cleanup killed another lane's emulator by its old $key: $out"; fi
done
stand_in "$skill/scripts/android-idle-watch.sh" 5582
other_watcher=$stand_in_pid
echo "watcher=$other_watcher" >"$state"
out=$(timeout 60 "$skill/scripts/android-cleanup.sh" 2>&1) || fail "cleanup failed on another port's watcher: $out"
if ended_by_cleanup "$other_watcher"; then fail "cleanup killed the watcher of another port: $out"; fi
stand_in "$skill/scripts/android-idle-watch.sh" 5584
own_watcher=$stand_in_pid
echo "watcher=$own_watcher" >"$state"
out=$(timeout 60 "$skill/scripts/android-cleanup.sh" 2>&1) || fail "cleanup failed with its own watcher up: $out"
ended_by_cleanup "$own_watcher" || fail "cleanup left its own watcher running: $out"

fresh device 2 2
out=$(ANDROID_VERIFY_MEMORY=3072 timeout 60 "$launch" 2>&1) || fail "a launch with 3072 MB failed: $out"
grep -qE -- '-memory 3072( |$)' "$tmp/emulator-args" ||
    fail "ANDROID_VERIFY_MEMORY=3072 did not reach the emulator: $(cat "$tmp/emulator-args")"

fresh device 2 2
rc=0
out=$(FREE_PAGES=200000 timeout 60 "$launch" 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "a Mac with 3125 MB free booted a 4096 MB guest, exit $rc: $out"
grep -qF "the emulator needs about 5120 MB" <<<"$out" || fail "a full Mac gave no reason: $out"
grep -qF "android-cleanup.sh in the worktree that started it" <<<"$out" || fail "a full Mac got no way to free memory: $out"
grep -qF "Keep ANDROID_VERIFY_MEMORY at 4096 or more" <<<"$out" || fail "a full Mac was not told to keep 4096 MB: $out"
if grep -qF "ANDROID_VERIFY_MEMORY lower" <<<"$out"; then fail "a full Mac was told to shrink the guest: $out"; fi

fresh device 40 40
rc=0
out=$(timeout 60 "$launch" 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "a launch on a busy host exited $rc, not 1: $out"
grep -qF "host load 40 stayed at or above 15" <<<"$out" || fail "a busy host gave no reason: $out"
if grep -q '^create avd' "$tmp/avd-calls"; then fail "a busy host still created the AVD: $(cat "$tmp/avd-calls")"; fi
[ ! -e "$tmp/emulator-up" ] || fail "a busy host still booted the emulator"

fresh device 2 40
out=$(timeout 60 "$launch" 2>&1) || fail "load that rose after the boot stopped the launch: $out"
grep -qF "ready: a task row shows" <<<"$out" || fail "load after the boot kept the launch from ready: $out"
if grep -q "waiting for room" <<<"$out"; then fail "launch waited for room after the boot: $out"; fi

fresh offline 2 2
rc=0
out=$(timeout 60 "$launch" 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "a device offline at the end exited $rc, not 1: $out"
grep -qF "emulator-5584 is not online and booted" <<<"$out" || fail "an offline device gave no reason: $out"
if grep -q "ready: a task row shows" <<<"$out"; then fail "an offline device was called ready: $out"; fi

echo "12-27 04:20:00.000 emulator-5584: an earlier step" >"$tmp/adb-server.log"
saved_logs() { find "$repo/app/build/verify/evidence" -name 'failed-*.adb.log' 2>/dev/null; }
check_saved_log() {
    local line saved largest
    saved=$(saved_logs)
    [ "$(grep -c . <<<"$saved")" = 1 ] || fail "$1 saved these adb logs, not one: $saved"
    for line in "emulator-5584: connection terminated: read failed" \
        "host-18: connection terminated: write failed"; do
        grep -qF "$line" "$saved" || fail "the log $1 saved misses '$line': $(cat "$saved")"
    done
    for line in "another lane" "an earlier step"; do
        if grep -qF "$line" "$saved"; then fail "the log $1 saved holds '$line': $(cat "$saved")"; fi
    done
    largest=$(grep -m1 mm_page_alloc: "$saved" || true)
    [ "$largest" = "adbd-1604 mm_page_alloc: page=0 pfn=0x0 order=5" ] ||
        fail "the log $1 saved starts its allocations with '$largest'"
    [ "$(grep -c mm_page_alloc: "$saved")" = 200 ] || fail "the log $1 saved does not stop at 200 allocations"
    rm -f "$saved"
}

rm -rf "$repo/app/build/verify/evidence"
fresh device 2 2
out=$(timeout 60 "$launch" 2>&1) || fail "a launch before the log checks failed: $out"
[ -z "$(saved_logs)" ] || fail "a launch that passed saved an adb log: $(saved_logs)"

rc=0
timeout 60 "$skill/scripts/android-drive.sh" has "no such node" >/dev/null 2>&1 || rc=$?
[ "$rc" = 1 ] || fail "has exited $rc for a missing node, not 1"
[ -z "$(saved_logs)" ] || fail "has saved an adb log for a missing node: $(saved_logs)"

rc=0
out=$(timeout 60 "$skill/scripts/android-drive.sh" wait "no such node" 1 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "a step that failed exited $rc, not 1: $out"
[ "$out" = "android-drive: 'no such node' did not show in 1 s" ] || fail "a step that failed printed: $out"
check_saved_log "a step that failed"

touch "$tmp/adb-drops"
rc=0
out=$(timeout 60 "$skill/scripts/android-drive.sh" has "no such node" 2>&1) || rc=$?
rm -f "$tmp/adb-drops"
[ "$rc" = 1 ] || fail "has exited $rc when it could not read the screen, not 1: $out"
check_saved_log "a has that could not read the screen"

rc=0
out=$(timeout 60 "$skill/scripts/android-drive.sh" no/such-step 2>&1) || rc=$?
[ "$out" = "android-drive: unknown step 'no/such-step'. See the top of this file." ] ||
    fail "a step name with a slash printed: $out"
[ "$(saved_logs | grep -c 'no-such-step')" = 1 ] || fail "a step name with a slash saved: $(saved_logs)"

if /bin/bash "$skill/scripts/android-drive.sh" bounds >/dev/null 2>&1; then
    fail "bounds with no handle passed under /bin/bash"
fi
rm -rf "$repo/app/build/verify/evidence"

fresh device 2 2
echo apk >"$tmp/app.apk"
rc=0
out=$(timeout 60 "$launch" "$tmp/app.apk" 2>&1) || rc=$?
[ "$rc" = 1 ] || fail "a launch with a refused install exited $rc, not 1: $out"
grep -qF INSTALL_FAILED_INSUFFICIENT_STORAGE <<<"$out" || fail "a refused install printed no reason: $out"
last=$(cat "$repo/app/build/verify/evidence"/*/launch-last-adb.txt)
[ "$last" = "adb: failed to install app.apk: Failure [INSTALL_FAILED_INSUFFICIENT_STORAGE]
exit 1: adb install -r -g $tmp/app.apk" ] || fail "a refused install saved: $last"
rm -rf "$repo/app/build/verify/evidence"

for refusal in "INSTALL_FAILED_UPDATE_INCOMPATIBLE: signatures do not match" \
    "INSTALL_FAILED_VERSION_DOWNGRADE: Update version code 9 is older than current 10"; do
    fresh device 2 2
    echo "$refusal" >"$tmp/other-signer"
    rc=0
    out=$(timeout 60 "$launch" "$tmp/app.apk" 2>&1) || rc=$?
    [ "$rc" = 1 ] || fail "a launch after $refusal exited $rc, not 1: $out"
    [ ! -e "$tmp/uninstalled" ] || fail "a launch without FRESH=1 uninstalled the app after $refusal"
    fresh device 2 2
    rc=0
    out=$(FRESH=1 timeout 60 "$launch" "$tmp/app.apk" 2>&1) || rc=$?
    [ "$rc" = 0 ] || fail "a fresh launch after $refusal exited $rc: $out"
    [ -e "$tmp/uninstalled" ] || fail "a fresh launch left the app after $refusal"
    rm -f "$tmp/uninstalled" "$tmp/other-signer"
done
rm -rf "$repo/app/build/verify/evidence"

root_launch() {
    fresh device 2 2
    rm -rf "$repo/app/build/verify/evidence"
    stand_in -avd monkey-tasks-verify-5584 -port 5584 -no-window
    echo "pid=$stand_in_pid" >"$state"
    touch "$tmp/emulator-up" "$tmp/$1"
    [ "$1" != late-restart ] || echo 0 >"$tmp/$1"
    rc=0
    out=$(ANDROID_VERIFY_WAIT=3 timeout 60 "$launch" 2>&1) || rc=$?
    rm -f "$tmp/$1" "$tmp/link-down"
    last=$(cat "$repo/app/build/verify/evidence"/*/launch-last-adb.txt)
}

root_launch reply-lost
[ "$rc" = 0 ] || fail "a lost adb root reply with root granted exited $rc: $out"
grep -qF "unable to connect for root: closed" <<<"$out" || fail "a lost adb root reply went unprinted: $out"

root_launch late-restart
[ "$rc" = 0 ] || fail "an adbd that restarted after the first id -u exited $rc: $out"

root_launch root-refused
[ "$rc" = 1 ] || fail "a refused adb root exited $rc, not 1: $out"
grep -qF "id -u answered '2000'" <<<"$last" || fail "a refused adb root saved no uid: $last"
grep -qF "exit 0: adb root" <<<"$last" || fail "a refused adb root saved no adb root status: $last"
grep -qF "cannot run as root in production builds" <<<"$last" || fail "a refused adb root saved no reason: $last"
grep -qF "id -u answered '2000'" <<<"$out" || fail "a refused adb root printed no uid: $out"
grep -qF "cannot run as root in production builds" <<<"$out" || fail "a refused adb root printed no reason: $out"

root_launch device-gone
[ "$rc" = 1 ] || fail "a device that never returned exited $rc, not 1: $out"
grep -qF "id -u answered ''" <<<"$last" || fail "a device that never returned saved: $last"
grep -qF "unable to connect for root: closed" <<<"$last" || fail "a device that never returned lost the adb root output: $last"
rm -rf "$repo/app/build/verify/evidence"

fresh device 2 2
rm -rf "$tmp/tracing"
out=$(timeout 60 "$launch" 2>&1) || fail "an image that refuses the trace stopped the launch: $out"

fresh offline 2 2
if timeout 60 "$launch" >/dev/null 2>&1; then fail "a launch with an offline device passed"; fi
check_saved_log "a launch that failed"

fresh device 2 2
bash -c 'exec 9>"$1"; flock 9; exec sleep 60' _ "$MONKEY_EMULATOR_LOCK_FILE" &
holder=$!
pids+=("$holder")
for _ in $(seq 1 50); do
    if ! flock -n "$MONKEY_EMULATOR_LOCK_FILE" true 2>/dev/null; then break; fi
    sleep 0.1
done
timeout 60 "$launch" >"$tmp/held.out" 2>&1 &
waiter=$!
pids+=("$waiter")
sleep 2
kill -0 "$waiter" 2>/dev/null || fail "launch ran while another lane held the emulator lock: $(cat "$tmp/held.out")"
[ ! -s "$tmp/avd-calls" ] || fail "launch touched the AVDs while another lane held the emulator lock: $(cat "$tmp/avd-calls")"
kill "$holder"
wait "$holder" 2>/dev/null || true
rc=0
wait "$waiter" || rc=$?
[ "$rc" = 0 ] || fail "launch exited $rc after the other lane left: $(cat "$tmp/held.out")"

echo "test-android-launch-ready: ok"
