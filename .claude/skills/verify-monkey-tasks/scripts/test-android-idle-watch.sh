#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
pids=()

cleanup() {
    for pid in "${pids[@]}"; do
        kill "$pid" 2>/dev/null || true
        wait "$pid" 2>/dev/null || true
    done
    rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
    printf 'test-android-idle-watch: %s\n' "$*" >&2
    exit 1
}

repo=$tmp/repo
skill=$repo/.claude/skills/verify-monkey-tasks
state=$repo/app/build/verify
mkdir -p "$skill" "$state" "$tmp/bin" "$tmp/sdk/platform-tools"
cp -R "$scripts" "$skill/scripts"
git -C "$repo" init -q

real_uname=$(command -v uname)
real_sleep=$(command -v sleep)
cat >"$tmp/bin/uname" <<EOF
#!/bin/sh
if [ "\$1" = -m ] && [ "\$("$real_uname" -s)" = Linux ]; then
    echo x86_64
else
    exec "$real_uname" "\$@"
fi
EOF
cat >"$tmp/sdk/platform-tools/sleep" <<EOF
#!/bin/sh
exec "$real_sleep" 0.2
EOF
cat >"$tmp/sdk/platform-tools/adb" <<'EOF'
#!/bin/sh
case "$*" in *"emu kill") kill "$EMULATOR_PID" ;; esac
EOF
printf '#!/usr/bin/env bash\nread -r _ <"$1"\n' >"$skill/scripts/android-busy.sh"
chmod +x "$tmp/bin/uname" "$tmp/sdk/platform-tools/"* "$skill/scripts/android-busy.sh"
mkfifo "$tmp/hold"

export PATH="$tmp/bin:$PATH" ANDROID_HOME=$tmp/sdk JAVA_HOME=$tmp/jdk
export ANDROID_VERIFY_PORT=5584 ANDROID_VERIFY_IDLE=1
export ANDROID_VERIFY_AVD=test-android-idle-watch-$$
log=$state/android-5584.emulator.log

watch_an_emulator() {
    : >"$log"
    perl -e 'sleep 120' -- -avd "$ANDROID_VERIFY_AVD" -port 5584 -no-window &
    EMULATOR_PID=$!
    export EMULATOR_PID
    pids+=("$EMULATOR_PID")
    echo "pid=$EMULATOR_PID" >"$state/android-5584.state"
    "$skill/scripts/android-idle-watch.sh" 5584 2>"$tmp/err" &
    watcher=$!
    pids+=("$watcher")
}

wait_for() {
    local deadline=$((SECONDS + 30))
    until grep -qF "$1" "$log"; do
        ((SECONDS < deadline)) || fail "$2: $(tail -5 "$log" "$tmp/err")"
        "$real_sleep" 0.1
    done
}

watch_an_emulator
wait_for "idle watcher: emulator stopped" "an idle emulator was not stopped"
wait_for "idle watcher: done" "the watcher went on after it stopped the emulator"
wait "$watcher"

watch_an_emulator
kill "$EMULATOR_PID"
wait_for "idle watcher: done" "the watcher went on after the emulator died"
wait "$watcher"

"$skill/scripts/android-busy.sh" "$tmp/hold" &
pids+=("$!")
watch_an_emulator
wait_for "a script is running, keeping the emulator" "the watcher missed a running script"
kill -0 "$EMULATOR_PID" 2>/dev/null || fail "the watcher stopped an emulator a script was using"
echo go >"$tmp/hold"
wait_for "idle watcher: emulator stopped" "the emulator was not stopped once the script ended"
wait "$watcher"

echo "test-android-idle-watch: ok"
