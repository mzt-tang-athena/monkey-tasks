#!/usr/bin/env bash
# Tests for android-apk.sh's cache key and version code check. A bump of
# android.versionCode must miss the cache and build a new base, so the
# APK installs over the last release. The output must name the version
# code the APK carries, and a base or build that disagrees with app.json
# must stop the script. Stubs stand in for the SDK tools, Expo, the
# JS export and the full build, so the case runs anywhere in seconds.
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
    printf 'test-android-apk: %s\n' "$*" >&2
    exit 1
}

repo=$tmp/repo
app=$repo/app
bt=$tmp/sdk/build-tools/36.0.0
mkdir -p "$repo/.claude/skills/verify-monkey-tasks" "$tmp/bin" "$bt" \
    "$app/node_modules/@expo/fingerprint" "$app/node_modules/expo/scripts" \
    "$app/node_modules/expo-constants/scripts"
cp -R "$scripts" "$repo/.claude/skills/verify-monkey-tasks/scripts"
echo '{}' >"$app/package.json"

cat >"$app/node_modules/@expo/fingerprint/index.js" <<'EOF'
exports.createProjectHashAsync = async () => "fp0";
EOF
cat >"$app/node_modules/expo/scripts/resolveAppEntry.js" <<'EOF'
process.stdout.write(require("path").join(process.argv[1], "index.ts"));
EOF
cat >"$app/node_modules/expo-constants/scripts/getAppConfig.js" <<'EOF'
const fs = require("fs");
const path = require("path");
const { expo } = JSON.parse(fs.readFileSync(path.join(process.argv[2], "app.json"), "utf8"));
fs.writeFileSync(path.join(process.argv[3], "app.config"), JSON.stringify(expo));
EOF

cat >"$tmp/bin/uname" <<'EOF'
#!/bin/sh
case "$1" in
    -m) echo x86_64 ;;
    *) echo Linux ;;
esac
EOF
cat >"$tmp/bin/flock" <<'EOF'
#!/usr/bin/env bash
while [[ "${1:-}" == -* ]]; do shift; done
shift
if [ $# -gt 0 ]; then exec "$@"; fi
EOF
cat >"$tmp/bin/npx" <<'EOF'
#!/usr/bin/env bash
while [ $# -gt 0 ]; do
    case "$1" in
        --bundle-output) bundle=$2; shift ;;
        --assets-dest) assets=$2; shift ;;
    esac
    shift
done
echo bundle >"$bundle"
mkdir -p "$assets" && echo icon >"$assets/icon.png"
EOF
cat >"$bt/zipalign" <<'EOF'
#!/usr/bin/env bash
cp "${@: -2:1}" "${@: -1}"
EOF
cat >"$bt/apksigner" <<'EOF'
#!/usr/bin/env bash
if [ "$1" = verify ] && [ "${2:-}" = --print-certs ]; then
    echo "V2 Signer: certificate SHA-256 digest: ab12"
fi
EOF
cat >"$bt/aapt2" <<'EOF'
#!/usr/bin/env bash
code=$(python3 -c 'import sys, zipfile; print(zipfile.ZipFile(sys.argv[1]).read("AndroidManifest.xml").decode())' "$3")
echo "package: name='dev.monkey.monkeytasks' versionCode='$code' versionName='1.0.0'"
EOF
cat >"$tmp/build.sh" <<'EOF'
#!/usr/bin/env bash
set -euo pipefail
echo build >>"$FAKE_BUILDS"
app=$1/app
code=${FAKE_BUILD_CODE:-$(python3 -c 'import json, sys; print(json.load(open(sys.argv[1]))["expo"]["android"]["versionCode"])' "$app/app.json")}
mkdir -p "$app/android/app/build/outputs/apk/release"
echo key >"$app/android/app/debug.keystore"
python3 - "$app/android/app/build/outputs/apk/release/app-release.apk" "$code" <<'PY'
import sys, zipfile
with zipfile.ZipFile(sys.argv[1], "w") as z:
    z.writestr("AndroidManifest.xml", sys.argv[2])
    z.writestr("assets/index.android.bundle", "base")
    z.writestr("assets/app.config", "{}")
PY
EOF
chmod +x "$tmp/bin/"* "$bt/"* "$tmp/build.sh"

set_code() {
    printf '{"expo":{"version":"1.0.0","android":{"versionCode":%s}}}\n' "$1" >"$app/app.json"
}

builds() {
    if [ -f "$FAKE_BUILDS" ]; then wc -l <"$FAKE_BUILDS" | tr -d ' '; else echo 0; fi
}

run() {
    timeout 60 "$repo/.claude/skills/verify-monkey-tasks/scripts/android-apk.sh" "$repo" "$@" \
        2>"$tmp/stderr"
}

expect() {
    local out=$1 line=$2
    grep -qx "$line" <<<"$out" || fail "no '$line' line in: $out"
}

export PATH="$tmp/bin:$PATH" ANDROID_HOME=$tmp/sdk JAVA_HOME=$tmp/jdk
export APK_CACHE=$tmp/cache BUILD_APK=$tmp/build.sh FAKE_BUILDS=$tmp/builds
git -C "$repo" init -q
git -C "$repo" -c user.name=t -c user.email=t@t commit -q --allow-empty -m fixture
apk=$app/android/app/build/outputs/apk/release/app-release.apk

set_code 6
out=$(run) || fail "the first build failed: $(cat "$tmp/stderr")"
expect "$out" "mode: full"
expect "$out" "version code: 6"

out=$(run) || fail "the swap on version code 6 failed: $(cat "$tmp/stderr")"
expect "$out" "mode: swap"
expect "$out" "version code: 6"
[ "$(builds)" = 1 ] || fail "the swap ran a full build"

set_code 7
out=$(run) || fail "the build after the bump failed: $(cat "$tmp/stderr")"
expect "$out" "mode: full"
expect "$out" "version code: 7"
[ "$(builds)" = 2 ] || fail "the bump to 7 did not run a full build"
base7=$(sed -n 's/^base: //p' <<<"$out")
grep -q '"versionCode":7' "$(dirname "$base7")/meta.json" || fail "meta.json lacks the version code"

out=$(run) || fail "the swap on version code 7 failed: $(cat "$tmp/stderr")"
expect "$out" "mode: swap"
expect "$out" "version code: 7"

rc=0
out=$(timeout 60 /bin/bash "$repo/.claude/skills/verify-monkey-tasks/scripts/android-apk.sh" "$repo" 2>"$tmp/stderr") || rc=$?
if [ "$rc" = 0 ]; then grep -q '^apk: ' <<<"$out" || fail "/bin/bash exited 0 with no APK: $(cat "$tmp/stderr")"; fi

base6=$(find "$APK_CACHE" -path '*-v6/base.apk')
[ -f "$base6" ] || fail "the version code 6 base left the cache"
cp "$base7" "$tmp/base7.apk"
cp "$base6" "$base7"
before=$(cksum <"$apk")
if run >/dev/null; then fail "a swap over a version code 6 base passed"; fi
grep -q "has version code 6, but app.config asks for 7, so run with --full" "$tmp/stderr" ||
    fail "the stale base gave no clear message: $(cat "$tmp/stderr")"
[ "$(cksum <"$apk")" = "$before" ] || fail "the stale swap replaced the APK"
cp "$tmp/base7.apk" "$base7"

if FAKE_BUILD_CODE=5 run --full >/dev/null; then fail "a build of version code 5 passed"; fi
grep -q "the full build made version code 5, but app.config asks for 7" "$tmp/stderr" ||
    fail "the wrong build gave no clear message: $(cat "$tmp/stderr")"
cmp -s "$tmp/base7.apk" "$base7" || fail "the wrong build replaced the cached base"
[ ! -e "$apk" ] || fail "the wrong build left its APK at $apk"

echo "test-android-apk: ok"
