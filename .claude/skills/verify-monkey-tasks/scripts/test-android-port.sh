#!/usr/bin/env bash
# Tests for android-port.sh. adb loses an emulator outside console ports
# 5554 to 5584, so every android script refuses such a port with the
# reason. The heavy wrappers refuse it before they queue on the lock,
# even while a stranger holds it.
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
holder=""

cleanup() {
    if [ -n "$holder" ]; then
        kill "$holder" 2>/dev/null || true
        wait "$holder" 2>/dev/null || true
    fi
    rm -rf "$tmp"
}
trap cleanup EXIT

mkdir -p "$tmp/bin"
cat >"$tmp/bin/uname" <<'EOF'
#!/bin/sh
case "$1" in
    -m) echo x86_64 ;;
    *) echo Linux ;;
esac
EOF
chmod +x "$tmp/bin/uname"
export PATH="$tmp/bin:$PATH"

fail() {
    printf 'test-android-port: %s\n' "$*" >&2
    exit 1
}

port_check() {
    ANDROID_VERIFY_PORT="$1" bash -c \
        '. "$1/android-port.sh" || exit 1; echo "port $EMU_PORT"' _ "$scripts" 2>&1
}

for port in 5554 5580 5584; do
    out="$(port_check "$port")" || fail "$port was refused: $out"
    [ "$out" = "port $port" ] || fail "$port read as: $out"
done

out="$(unset ANDROID_VERIFY_PORT; bash -c '. "$1/android-port.sh"; echo "port $EMU_PORT"' _ "$scripts")"
[ "$out" = "port 5580" ] || fail "no port did not default to 5580: $out"

refused() {
    local port=$1 reason=$2 out
    if out="$(port_check "$port")"; then
        fail "$port was not refused: $out"
    fi
    grep -qF "ANDROID_VERIFY_PORT=$port is refused: $reason" <<<"$out" ||
        fail "$port gave no reason '$reason': $out"
    grep -qF "Pick an even port from 5554 to 5584." <<<"$out" ||
        fail "$port named no usable range: $out"
    if grep -q '^port ' <<<"$out"; then
        fail "$port ran on after the refusal: $out"
    fi
}

refused 5586 "the adb server looks for emulators only on ports 5554 to 5584."
refused 5682 "the adb server looks for emulators only on ports 5554 to 5584."
refused 5552 "the adb server looks for emulators only on ports 5554 to 5584."
refused 5585 "it is odd."
refused 5581 "it is odd."
refused abc "it is not a port number."
refused 05580 "it is not a port number."

out="$(ANDROID_VERIFY_PORT=5586 bash -c \
    '. "$1/android-env.sh"; echo "env sourced"' _ "$scripts" 2>&1)" &&
    fail "android-env.sh went on with port 5586: $out"
grep -qF "is refused" <<<"$out" || fail "android-env.sh gave no reason: $out"
if grep -q 'env sourced' <<<"$out"; then
    fail "android-env.sh did not stop its caller: $out"
fi

unset MONKEY_HEAVY_LOCK MONKEY_HEAVY_UNIT
export MONKEY_HEAVY_LOCK_FILE="$tmp/heavy.lock"
flock "$MONKEY_HEAVY_LOCK_FILE" sleep 60 &
holder=$!
for _ in $(seq 1 50); do
    if ! flock -n "$MONKEY_HEAVY_LOCK_FILE" true 2>/dev/null; then
        break
    fi
    sleep 0.1
done
if flock -n "$MONKEY_HEAVY_LOCK_FILE" true 2>/dev/null; then
    fail "the holder never took the lock"
fi

refused_at_once() {
    local wrapper=$1 rc=0 out
    shift
    out="$(ANDROID_VERIFY_PORT=5586 timeout 10 "$scripts/$wrapper" "$@" 2>&1)" || rc=$?
    [ "$rc" = 1 ] || fail "$wrapper on 5586 exited $rc, not 1: $out"
    grep -qF "ANDROID_VERIFY_PORT=5586 is refused" <<<"$out" ||
        fail "$wrapper gave no reason: $out"
}

refused_at_once heavy-emulator.sh "$scripts/android-launch.sh"
refused_at_once android-release-smoke.sh "$tmp/none.apk"

echo "test-android-port: ok"
