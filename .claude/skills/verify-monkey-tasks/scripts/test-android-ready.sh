#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
    printf 'test-android-ready: %s\n' "$*" >&2
    exit 1
}

mkdir -p "$tmp/bin"
cat >"$tmp/bin/uname" <<'EOF'
#!/bin/sh
case "$STUB_OS/$1" in
    Darwin/-m) echo arm64 ;;
    Darwin/*) echo Darwin ;;
    */-m) echo x86_64 ;;
    *) echo Linux ;;
esac
EOF
chmod +x "$tmp/bin/uname"
export PATH="$tmp/bin:$PATH" ANDROID_VERIFY_PORT=5584 STUB_OS=Darwin
unset ANDROID_VERIFY_MAX_LOAD ANDROID_VERIFY_LOAD_WAIT

wait_with_loads() {
    printf '%s\n' "$@" >"$tmp/loads"
    bash -c '
        loads=$2
        source "$1/android-env.sh" || exit 9
        host_cpus() { echo 10; }
        host_load() {
            head -1 "$loads"
            if [ "$(wc -l <"$loads")" -gt 1 ]; then
                tail -n +2 "$loads" >"$loads.next"
                mv "$loads.next" "$loads"
            fi
        }
        wait_for_host_room
    ' _ "$scripts" "$tmp/loads" 2>&1
}

out=$(wait_with_loads 4.2) || fail "a quiet host did not pass: $out"
[ -z "$out" ] || fail "a quiet host printed: $out"

out=$(wait_with_loads 31.5 19.0 14.9) || fail "a host that calmed down did not pass: $out"
grep -qF "host load 31.5 is at or above 15" <<<"$out" || fail "no waiting line: $out"
grep -qF "host load 14.9 is below 15" <<<"$out" || fail "no going-on line: $out"
[ "$(grep -c 'is at or above' <<<"$out")" = 1 ] || fail "the waiting line repeated: $out"

rc=0
out=$(ANDROID_VERIFY_LOAD_WAIT=3 wait_with_loads 40) || rc=$?
[ "$rc" = 1 ] || fail "a host that stayed busy returned $rc, not 1: $out"
grep -qF "host load 40 stayed at or above 15 for 3 s" <<<"$out" || fail "no reason on a busy host: $out"

out=$(ANDROID_VERIFY_MAX_LOAD=50 wait_with_loads 40) || fail "ANDROID_VERIFY_MAX_LOAD=50 did not let load 40 pass: $out"

out=$(STUB_OS=Linux ANDROID_VERIFY_LOAD_WAIT=1 wait_with_loads 99) || fail "a busy Linux host was held: $out"
[ -z "$out" ] || fail "a busy Linux host printed: $out"

guest_memory() {
    env -u ANDROID_VERIFY_MEMORY STUB_OS="$1" bash -c \
        'source "$1/android-env.sh" || exit 9; echo "${HOST_MEMORY_MB:-unset}"' _ "$scripts" 2>&1
}
out=$(guest_memory Linux) || fail "no guest memory on Linux: $out"
[ "$out" = 2048 ] || fail "a Linux guest gets $out MB, not 2048"
out=$(guest_memory Darwin) || fail "no guest memory on a Mac: $out"
[ "$out" = 4096 ] || fail "a Mac guest gets $out MB, not 4096"

echo "test-android-ready: ok"
