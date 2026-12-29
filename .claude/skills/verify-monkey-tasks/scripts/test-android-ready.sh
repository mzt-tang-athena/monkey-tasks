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

on_a_phone_at() {
    TZ=Pacific/Auckland perl -MPOSIX -e '
        my ($y, $m, $d, $h, $min, $s) = split /[-:T]/, shift;
        print mktime($s, $min, $h, $d, $m - 1, $y - 1900, 0, 0, -1);
    ' "$1" >"$tmp/phone-clock"
    shift
    bash -c '
        epoch_file=$1
        source "$2/android-env.sh" || exit 9
        shift 2
        adb() {
            local at
            at=$(cat "$epoch_file")
            [ -n "$at" ] || return 1
            shift 2
            if [ "$1" = -d ]; then at=${2#@}; shift 2; fi
            TZ=$DEVICE_TZ perl -MPOSIX -e "print strftime(shift, localtime(shift)), qq(\r\n)" "${1#+}" "$at"
        }
        sleep() { echo "$(($(cat "$epoch_file") + $1))" >"$epoch_file"; }
        "$@"
    ' _ "$tmp/phone-clock" "$scripts" "$@" 2>&1
}

tomorrow_is() {
    out=$(on_a_phone_at "$1" phone_tomorrow) || fail "no tomorrow at $1: $out"
    [ "$out" = "$2" ] || fail "tomorrow at $1 is $out, not $2"
}
tomorrow_is 2026-12-30T00:00:00 2026-12-31
tomorrow_is 2026-12-31T23:59:59 2027-01-01
tomorrow_is 2027-09-25T23:30:00 2027-09-26
tomorrow_is 2027-09-26T23:30:00 2027-09-27
tomorrow_is 2027-04-04T00:30:00 2027-04-05
tomorrow_is 2027-04-03T23:30:00 2027-04-04

out=$(on_a_phone_at 2026-12-30T23:44:59 wait_out_midnight 900) || fail "a phone with room did not pass: $out"
[ -z "$out" ] || fail "a phone with room printed: $out"
out=$(on_a_phone_at 2026-12-30T23:45:00 wait_out_midnight 900) || fail "a phone near midnight did not pass: $out"
grep -qF "midnight on the phone is 900 s away" <<<"$out" || fail "no waiting line near midnight: $out"
at=$(TZ=Pacific/Auckland perl -MPOSIX -e 'print strftime("%F %T", localtime(<>))' "$tmp/phone-clock")
[ "$at" = "2026-12-31 00:00:01" ] || fail "the wait ended at $at, not just past midnight"

silent_phone() {
    bash -c 'source "$1/android-env.sh" || exit 9; adb() { return 1; }; shift; "$@"' _ "$scripts" "$@" 2>&1
}
rc=0
out=$(silent_phone wait_out_midnight 900) || rc=$?
[ "$rc" = 1 ] || fail "a silent phone returned $rc, not 1: $out"
grep -qF "the phone gave no time of day" <<<"$out" || fail "no reason for a silent phone: $out"
out=$(silent_phone phone_tomorrow 2>/dev/null) || true
! grep -qE '[0-9]{4}-[0-9]{2}-[0-9]{2}' <<<"$out" || fail "a silent phone gave a date: $out"

echo "test-android-ready: ok"
