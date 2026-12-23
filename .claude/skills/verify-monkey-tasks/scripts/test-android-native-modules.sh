#!/usr/bin/env bash
# Tests for android-native-modules.sh. The crash lines come from the
# release APK of PR 335, which closed at launch on a module that did not
# register.
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
    printf 'test-android-native-modules: %s\n' "$*" >&2
    exit 1
}

check() {
    bash "$scripts/android-native-modules.sh" "$1" 2>&1
}

cat >"$tmp/crash.log" <<'EOF'
12-22 07:01:02.100 W/ReactNativeJS( 4242): An error occurred while requiring the 'ExpoSQLite' module: Failed to materialize module 'ExpoSQLite': Shared class NativeDatabase (id 3) is not registered
12-22 07:01:02.140 E/ReactNativeJS( 4242): [runtime not ready]: Error: Cannot find native module 'ExpoSQLite'
EOF
out="$(check "$tmp/crash.log")" && fail "a launch crash passed: $out"
[ "$out" = "native modules did not register: ExpoSQLite" ] || fail "the crash read as: $out"

cat >"$tmp/skipped.log" <<'EOF'
12-22 07:01:02.100 W/ReactNativeJS( 4242): An error occurred while requiring the 'ExpoSQLite' module: Failed to materialize module 'ExpoSQLite'
12-22 07:01:02.300 W/ReactNativeJS( 4242): An error occurred while requiring the 'ExpoTaskManager' module: Failed to materialize module 'ExpoTaskManager'
12-22 07:01:03.000 I/ReactNativeJS( 4242): Running "main"
EOF
out="$(check "$tmp/skipped.log")" && fail "a skipped module passed: $out"
[ "$out" = "native modules did not register: ExpoSQLite ExpoTaskManager" ] || fail "two skipped modules read as: $out"

cat >"$tmp/clean.log" <<'EOF'
12-22 07:01:03.000 I/ReactNativeJS( 4242): Running "main"
12-22 07:01:04.000 I/ReactNativeJS( 4242): startup-mark rows-ready
EOF
out="$(check "$tmp/clean.log")" || fail "a clean launch failed: $out"
[ "$out" = "every native module registered" ] || fail "a clean launch read as: $out"

out="$(check "$tmp/absent.log")" && fail "a missing log passed: $out"
[[ "$out" == *"cannot read"* ]] || fail "a missing log read as: $out"

echo "test-android-native-modules: ok"
