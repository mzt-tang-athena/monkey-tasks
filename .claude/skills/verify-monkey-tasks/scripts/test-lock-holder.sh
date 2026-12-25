#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
lock="$tmp/heavy.lock"
stranger=""

cleanup() {
    if [ -n "$stranger" ]; then
        kill "$stranger" 2>/dev/null || true
        wait "$stranger" 2>/dev/null || true
    fi
    rm -rf "$tmp"
}
trap cleanup EXIT

fail() {
    printf 'test-lock-holder: %s\n' "$*" >&2
    exit 1
}

holder_of() {
    bash -c '. "$1/lock-holder.sh"; lock_ancestor_holder "$2"' _ "$scripts" "$lock"
}
export -f holder_of
export scripts lock

out=$(holder_of)
[ -z "$out" ] || fail "a lock file nobody opened named holder $out"

: >"$lock"
out=$(holder_of)
[ -z "$out" ] || fail "a free lock named holder $out"

out=$(flock "$lock" bash -c 'echo "$PPID $(holder_of)"')
read -r flock_pid named <<<"$out"
[ "$named" = "$flock_pid" ] || fail "inside flock the holder was '$named', not flock's pid $flock_pid"

out=$(flock -o "$lock" bash -c 'echo "$PPID $(holder_of)"')
read -r flock_pid named <<<"$out"
[ "$named" = "$flock_pid" ] || fail "inside flock -o the holder was '$named', not flock's pid $flock_pid"

bash -c 'exec 9>"$1"; flock 9; exec sleep 60' _ "$lock" &
stranger=$!
for _ in $(seq 1 50); do
    if ! flock -n "$lock" true 2>/dev/null; then
        break
    fi
    sleep 0.1
done
if flock -n "$lock" true 2>/dev/null; then
    fail "the stranger never took the lock"
fi

out=$(holder_of)
[ -z "$out" ] || fail "a stranger's lock named holder $out"

out=$(bash -c 'exec 9<"$lock"; holder_of')
[ -z "$out" ] || fail "an ancestor that only opened the file named holder $out while a stranger held the lock"

echo "test-lock-holder: ok"
