#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
    printf 'test-android-build: %s\n' "$*" >&2
    exit 1
}

mkdir -p "$tmp/bin" "$tmp/home"
cat >"$tmp/bin/npx" <<'STUB'
#!/usr/bin/env bash
app=android/app/src/main/java/MainApplication.kt
if [ ! -f "$app" ]; then
    rm -rf android
    mkdir -p "$(dirname "$app")"
    echo template >"$app"
    cat >android/gradlew <<'GRADLE'
#!/usr/bin/env bash
cp app/src/main/java/MainApplication.kt "$BUILT"
ls app/.cxx/reused >"$REUSED" 2>/dev/null || true
mkdir -p app/.cxx app/build/outputs/apk/release
touch app/.cxx/reused
[ ! -f "$BREAK_GRADLE" ] || exit 1
echo apk >app/build/outputs/apk/release/app-release.apk
GRADLE
    chmod +x android/gradlew
fi
if [ -f plugin ] && ! grep -q plugin "$app"; then echo plugin >>"$app"; fi
STUB
chmod +x "$tmp/bin/npx"

for checkout in with without; do
    mkdir -p "$tmp/$checkout/app/node_modules" "$tmp/$checkout/node_modules"
    git -C "$tmp/$checkout" init -q
    git -C "$tmp/$checkout" -c user.name=t -c user.email=t@t commit -q --allow-empty -m start
done
touch "$tmp/with/app/plugin"
export BUILT=$tmp/built REUSED=$tmp/reused BREAK_GRADLE=$tmp/break

build() {
    HOME=$tmp/home PATH=$tmp/bin:$PATH MONKEY_HEAVY_LOCK=1 MONKEY_LOG_DIR=$tmp/logs \
        bash "$scripts/android-build.sh" "$tmp/$1" >"$tmp/out" 2>&1
}
native=$tmp/home/code/monkey-tasks/apk-builder/app/android

build with || fail "the first build failed: $(cat "$tmp/out")"
grep -q plugin "$BUILT" || fail "the plugin's edit did not reach the build"
[ -f "$tmp/with/app/android/app/build/outputs/apk/release/app-release.apk" ] || fail "no APK came back"
[ ! -e "$native/app/src" ] || fail "the edited sources stayed for an older checkout to build"

build without || fail "a checkout without the plugin failed: $(cat "$tmp/out")"
! grep -q plugin "$BUILT" || fail "the plugin's edit reached a checkout without it"
grep -q reused "$REUSED" || fail "the native outputs were not reused"

touch "$BREAK_GRADLE"
if build with; then fail "a failed gradle passed"; fi
[ ! -e "$native/app/src" ] || fail "a failed build left the edited sources"
rm "$BREAK_GRADLE"

(cd "$native/.." && rm plugin && "$tmp/bin/npx" expo prebuild)
! grep -q plugin "$native/app/src/main/java/MainApplication.kt" || fail "an older script's prebuild kept the edit"

CLEAN=1 build with || fail "a clean build failed: $(cat "$tmp/out")"
rm "$tmp/with/app/plugin"
CLEAN=1 build with || fail "a second clean build failed: $(cat "$tmp/out")"
! grep -q plugin "$BUILT" || fail "a clean build kept the old edit"
[ ! -s "$REUSED" ] || fail "a clean build reused native outputs"

echo "android-build tests: ok"
