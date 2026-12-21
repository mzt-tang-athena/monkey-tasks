#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
check="$here/check-modules.mjs"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

assertions=0

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

packages() {
    local file=$1
    shift
    local IFS=,
    mkdir -p "$(dirname "$file")"
    printf '{"lockfileVersion":3,"packages":{"":{"name":"fixture"}%s}}\n' "${*:+,$*}" > "$file"
}

wants() {
    local dir=$1
    shift
    packages "$dir/package-lock.json" "$@"
}

has() {
    local dir=$1
    shift
    packages "$dir/node_modules/.package-lock.json" "$@"
}

pkg() {
    local name=$1 version=$2 extra=${3:-}
    printf '"node_modules/%s":{"version":"%s","resolved":"https://registry.example/%s/-/%s.tgz"%s}' \
        "$name" "$version" "$name" "$version" "$extra"
}

expect() {
    local label=$1 want_rc=$2 want_text=$3
    shift 3
    local rc=0 err
    err="$(node "$check" "$@" 2>&1 >/dev/null)" || rc=$?
    [ "$rc" -eq "$want_rc" ] || fail "$label: expected exit $want_rc, got $rc: $err"
    case "$err" in
        *"$want_text"*) ;;
        *) fail "$label: the output does not name '$want_text': $err" ;;
    esac
    assertions=$((assertions + 1))
}

schemas_10="$(pkg @mzt-tang-athena/schemas 0.10.0)"
schemas_11="$(pkg @mzt-tang-athena/schemas 0.11.0)"
zod="$(pkg zod 4.1.13)"

dir="$tmp/same"
wants "$dir" "$schemas_10" "$zod"
has "$dir" "$schemas_10" "$zod"
expect "an install that matches" 0 "" "$dir"

dir="$tmp/bumped"
wants "$dir" "$schemas_11" "$zod"
has "$dir" "$schemas_10" "$zod"
expect "a version bump" 1 "@mzt-tang-athena/schemas is 0.10.0, the lockfile wants 0.11.0" "$dir"
expect "a version bump names the fix" 1 "Run: npm ci --prefix $dir" "$dir"

dir="$tmp/rebuilt"
wants "$dir" "$(pkg zod 4.1.13 ',"integrity":"a"')"
has "$dir" "$(printf '"node_modules/zod":{"version":"4.1.13","resolved":"https://mirror.example/zod.tgz"}')"
expect "the same version from another tarball" 1 \
    "zod is 4.1.13 from https://mirror.example/zod.tgz, the lockfile wants 4.1.13 from https://registry.example/zod/-/4.1.13.tgz" "$dir"

dir="$tmp/unrecorded"
wants "$dir" "$zod"
mkdir -p "$dir/node_modules/zod"
expect "node_modules with no record of the install" 1 "npm did not record this install" "$dir"

dir="$tmp/cut-off"
wants "$dir" "$zod"
mkdir -p "$dir/node_modules"
printf '{"packages":{' > "$dir/node_modules/.package-lock.json"
expect "a cut-off install record" 1 "node_modules/.package-lock.json does not parse" "$dir"
expect "a cut-off install record names the fix" 1 "Run: npm ci --prefix $dir" "$dir"

dir="$tmp/never-installed"
wants "$dir" "$schemas_10"
expect "no node_modules" 1 "nothing is installed" "$dir"

dir="$tmp/missing"
wants "$dir" "$schemas_10" "$zod"
has "$dir" "$zod"
expect "a missing package" 1 "@mzt-tang-athena/schemas is missing" "$dir"

dir="$tmp/other-platform"
wants "$dir" "$zod" "$(pkg fsevents 2.3.3 ',"optional":true')" "$(pkg lightningcss-linux 1.0.0 ',"devOptional":true')"
has "$dir" "$zod"
expect "an optional package for another platform" 0 "" "$dir"

dir="$tmp/removed"
wants "$dir" "$zod"
has "$dir" "$zod" "$schemas_10"
expect "a package the lockfile dropped" 1 "@mzt-tang-athena/schemas is not in the lockfile" "$dir"

dir="$tmp/no-lockfile"
mkdir -p "$dir"
expect "a folder with no lockfile" 0 "" "$dir"

dir="$tmp/many"
wants "$dir" "$(pkg a 2.0.0)" "$(pkg b 2.0.0)" "$(pkg c 2.0.0)" "$(pkg d 2.0.0)"
has "$dir" "$(pkg a 1.0.0)" "$(pkg b 1.0.0)" "$(pkg c 1.0.0)" "$(pkg d 1.0.0)"
expect "more drift than it shows" 1 "(and 1 more)" "$dir"

expect "two folders, one drifted" 1 "$tmp/bumped/node_modules does not match" "$tmp/same" "$tmp/bumped"
err="$(node "$check" "$tmp/same" "$tmp/bumped" 2>&1 >/dev/null)" || true
case "$err" in
    *"$tmp/same/"*) fail "two folders: the matching folder was named: $err" ;;
esac
assertions=$((assertions + 1))

expect "no folder given" 2 "usage: scripts/check-modules.mjs"

printf 'test-check-modules: %d assertions passed\n' "$assertions"
