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

phone_at() {
    TZ=Pacific/Auckland perl -MPOSIX -e '
        my ($y, $m, $d, $h, $min, $s) = split /[-:T]/, shift;
        print mktime($s, $min, $h, $d, $m - 1, $y - 1900, 0, 0, -1);
    ' "$1" >"$tmp/clock"
    echo Pacific/Auckland >"$tmp/zone"
    echo true >"$tmp/zone-from-network"
}
on_the_phone() {
    perl -e '$SIG{$_} = "DEFAULT" for qw(HUP INT TERM); exec @ARGV' bash -c '
        source "$1/android-env.sh" || exit 9
        phone=$2
        steps=$3
        network_sends_its_zone() {
            [ "$(cat "$phone/zone-from-network")" = false ] || echo Pacific/Auckland >"$phone/zone"
        }
        adb() {
            local at zone
            [ -z "${DEAD:-}" ] || return 1
            case "$4" in
                set-timezone)
                    if [ -n "${WRONG_ZONE:-}" ] && [[ $5 == Etc/* ]]; then
                        echo "$WRONG_ZONE" >"$phone/zone"
                    else
                        [ -n "${STUCK_ZONE:-}" ] || echo "$5" >"$phone/zone"
                    fi
                    return 0 ;;
                set_auto_detection_enabled) echo "$5" >"$phone/zone-from-network"; return 0 ;;
            esac
            shift 2
            at=$(cat "$phone/clock")
            zone=$(cat "$phone/zone")
            if [ "$1" = -u ]; then zone=UTC; shift; fi
            if [ "$1" = -d ]; then at=${2#@}; shift 2; fi
            [ "$1" != "${NO_ANSWER:-}" ] || return 0
            TZ=$zone perl -MPOSIX -e "print strftime(shift, localtime(shift)), qq(\r\n)" "${1#+}" "$at"
        }
        eval "$steps"
    ' _ "$scripts" "$tmp" "$1" 2>&1
}
zone_is() { [ "$(cat "$tmp/zone")" = "$1" ] || fail "$2: the phone is on $(cat "$tmp/zone"), not $1"; }

for hour in {0..23}; do
    clock=$(printf '2026-12-30T%02d:57:00' "$hour")
    phone_at "$clock"
    out=$(on_the_phone 'phone_to_midday && network_sends_its_zone && adb shell date +%H:%M') || fail "no midday at $clock: $out"
    [ "$(tr -d '\r' <<<"$out")" = 12:57 ] || fail "midday at $clock is $out"
    zone_is Pacific/Auckland "after a pass at $clock"
done

phone_at 2026-12-31T23:59:59
out=$(on_the_phone 'phone_to_midday && phone_tomorrow') || fail "no tomorrow on the last day of the year: $out"
[ "$out" = 2027-01-01 ] || fail "tomorrow on the last day of the year is $out"

for end in 'exit 3' 'sh -c "kill -INT $$ \$\$"' \
    'sh -c "kill -TERM $$; kill -TERM $$; sleep 1"' 'sh -c "kill -HUP $$; kill -HUP $$; sleep 1"'; do
    rc=0
    out=$(on_the_phone "phone_to_midday || exit 9; cat \"\$phone/zone\"; $end") || rc=$?
    [ "$rc" != 0 ] && [ "$rc" != 9 ] || fail "'$end' returned $rc: $out"
    grep -q '^Etc/GMT' <<<"$out" || fail "'$end' ran before midday: $out"
    zone_is Pacific/Auckland "after '$end'"
done

stops() {
    local rc=0
    out=$(on_the_phone "$1") || rc=$?
    [ "$rc" = 1 ] || fail "$1 returned $rc, not 1: $out"
    grep -qF "$2" <<<"$out" || fail "$1 gave no reason: $out"
    ! grep -qE '[0-9]{4}-[0-9]{2}-[0-9]{2}' <<<"$out" || fail "$1 gave a date: $out"
}
DEAD=1 stops phone_to_midday "the phone gave no hour"
STUCK_ZONE=1 stops phone_to_midday "the phone did not move to midday"
DEAD=1 stops phone_tomorrow "the phone gave no clock"
NO_ANSWER=+%s stops phone_tomorrow "the phone gave no clock"
NO_ANSWER=+%F stops phone_tomorrow "the phone gave no date for tomorrow"
phone_at 2026-12-30T09:00:00
WRONG_ZONE=Etc/GMT+5 stops phone_to_midday "the phone did not move to midday"
zone_is Pacific/Auckland "after a move to the wrong zone"

echo "test-android-ready: ok"
