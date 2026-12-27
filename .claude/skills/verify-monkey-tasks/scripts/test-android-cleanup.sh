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
    printf 'test-android-cleanup: %s\n' "$*" >&2
    exit 1
}

repo=$tmp/repo
mkdir -p "$repo/.claude/skills/verify-monkey-tasks" "$tmp/bin"
cp -R "$scripts" "$repo/.claude/skills/verify-monkey-tasks/scripts"
git -C "$repo" init -q
git -C "$repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m fixture

real_uname=$(command -v uname)
cat >"$tmp/bin/uname" <<EOF
#!/bin/sh
if [ "\$1" = -m ] && [ "\$("$real_uname" -s)" = Linux ]; then
    echo x86_64
else
    exec "$real_uname" "\$@"
fi
EOF
cat >"$tmp/bin/avdmanager" <<'EOF'
#!/bin/sh
echo "$*" >>"$AVD_CALLS"
EOF
cat >"$tmp/bin/adb" <<'EOF'
#!/bin/sh
exit 0
EOF
chmod +x "$tmp/bin/"*

export PATH="$tmp/bin:$PATH" ANDROID_HOME=$tmp/sdk JAVA_HOME=$tmp/jdk
export MONKEY_EMULATOR_LOCK_FILE=$tmp/emulator.lock AVD_CALLS=$tmp/avd-calls
export ANDROID_VERIFY_PORT=5584
avd=test-android-cleanup-$$
export ANDROID_VERIFY_AVD=$avd
cleanup_script=$repo/.claude/skills/verify-monkey-tasks/scripts/android-cleanup.sh

calls() {
    if [ -f "$AVD_CALLS" ]; then cat "$AVD_CALLS"; fi
}

bash -c 'exec 9>"$1"; flock 9; exec sleep 60' _ "$MONKEY_EMULATOR_LOCK_FILE" &
holder=$!
pids+=("$holder")
for _ in $(seq 1 50); do
    if ! flock -n "$MONKEY_EMULATOR_LOCK_FILE" true 2>/dev/null; then
        break
    fi
    sleep 0.1
done
if flock -n "$MONKEY_EMULATOR_LOCK_FILE" true 2>/dev/null; then
    fail "the holder never took the emulator lock"
fi

"$cleanup_script" --delete-avd >"$tmp/out" 2>&1 &
waiter=$!
pids+=("$waiter")
sleep 2
kill -0 "$waiter" 2>/dev/null || fail "cleanup ran while another holder had the emulator lock: $(cat "$tmp/out")"
[ -z "$(calls)" ] || fail "cleanup touched the AVD while another holder had the emulator lock: $(calls)"

kill "$holder"
wait "$holder" 2>/dev/null || true
rc=0
wait "$waiter" || rc=$?
[ "$rc" = 0 ] || fail "cleanup exited $rc after the holder left: $(cat "$tmp/out")"
grep -qx "delete avd -n $avd" <(calls) || fail "cleanup did not delete $avd after the holder left: $(calls)"

: >"$AVD_CALLS"
perl -e 'sleep 60' -- -avd "$avd" -port 5584 -no-window &
pids+=("$!")
out=$("$cleanup_script" --delete-avd 2>&1) || true
[ -z "$(calls)" ] || fail "cleanup deleted $avd while an emulator ran it: $(calls)"
grep -qF "$avd is in use" <<<"$out" || fail "cleanup gave no reason for keeping $avd: $out"

echo "test-android-cleanup: ok"
