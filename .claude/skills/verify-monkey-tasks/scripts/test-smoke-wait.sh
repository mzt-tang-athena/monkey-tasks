#!/usr/bin/env bash
set -euo pipefail

scripts=$(cd "$(dirname "$0")" && pwd)
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

fail() { echo "FAIL: $*"; }
pass() { echo "PASS: $*"; }
die() { echo "test-smoke-wait: $*" >&2; exit 1; }

. "$scripts/smoke-wait.sh"

holds() { grep -qs "$1" "$tmp/note"; }

(sleep 2; echo "completed: now" >"$tmp/note") &
out=$(expect_file "the tick landed" "no tick" holds "completed:")
[ "$out" = "PASS: the tick landed" ] || die "a late write did not pass: $out"

out=$(FILE_WAIT=2 expect_file "found" "no such line" holds "never written")
[[ $out =~ ^"FAIL: no such line after "[23]"s"$ ]] || die "a missing line did not fail with its wait: $out"

echo "test-smoke-wait: ok"
