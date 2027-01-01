#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
source "$here/fake-signing-tools.sh"

export CALLS="$tmp/calls" ANDROID_HOME="$tmp/sdk" JAVA_HOME="$tmp/jdk"
export RELEASE_KEYSTORE="$tmp/release-key.p12"
fake_signing_tools "$ANDROID_HOME"
repo="$tmp/repo"
mkdir -p "$repo/scripts"
cp "$here/release-signing.sh" "$repo/scripts/"
fake_public_key "$repo"
fake_keystore "$RELEASE_KEYSTORE" "$RELEASE_PASSWORD" "$RELEASE_CERT"
fake_keystore "$tmp/stranger.p12" stranger "$STRANGER_CERT"
fake_keystore "$tmp/public.p12" android "$PUBLIC_CERT"
fake_test_build "$tmp/built.apk"
cases=0

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

typing() {
    printf '%s\n' "$@" > "$tmp/typed"
}

run() {
    : > "$CALLS"
    rm -f "$tmp/out.apk"
    code=0
    said="$("$@" 2>&1)" || code=$?
    cases=$((cases + 1))
}

signing() {
    run python3 "$here/with-terminal.py" "$tmp/typed" "$repo/scripts/release-signing.sh" "$@"
}

expect() {
    local label="$1" want_code="$2" want="$3"
    [ "$code" -eq "$want_code" ] || fail "$label: exit $code, not $want_code: $said"
    case "$said" in
        *"$want"*) ;;
        *) fail "$label: it does not say '$want': $said" ;;
    esac
}

refuses_to_sign() {
    expect "$1" 1 "$2"
    [ ! -e "$tmp/out.apk" ] || fail "$1: it left an APK"
}

refuses_before_the_password() {
    refuses_to_sign "$1" "$2"
    case "$said" in
        *"Password of"*) fail "$1: it asked for the password: $said" ;;
    esac
}

typing "$RELEASE_PASSWORD"
signing check
expect "no lineage" 1 "the owner adopts a key first"

typing stranger
signing adopt "$tmp/stranger.p12"
expect "adopt" 0 "certificate $STRANGER_CERT"
[ "$(cat "$repo/signing/release-certificate.sha256")" = "$STRANGER_CERT" ] ||
    fail "adopt wrote another fingerprint"
grep -q -- '--set-installed-data true --set-shared-uid false --set-permission true --set-rollback false --set-auth false' "$CALLS" ||
    fail "adopt gave the public key other rights: $(cat "$CALLS")"
signing check
expect "an adopted key" 0 ""
signing adopt "$tmp/stranger.p12"
expect "a second adopt" 1 "already names a key"
for part in release.lineage release-certificate.sha256 apksigner.sha256; do
    mv "$repo/signing/$part" "$tmp/part"
    signing check
    expect "signing/ without $part" 1 "signing/ is half written"
    signing adopt "$tmp/stranger.p12"
    expect "adopting over a folder without $part" 1 "delete the folder and adopt again"
    signing sign "$tmp/built.apk" "$tmp/out.apk"
    refuses_before_the_password "signing without $part" "only half of one"
    mv "$tmp/part" "$repo/signing/$part"
done

rm -r "$repo/signing"
mkdir "$tmp/stops"
printf '#!/bin/sh\nexit 1\n' > "$tmp/stops/mv"
chmod +x "$tmp/stops/mv"
PATH="$tmp/stops:$PATH" signing adopt "$tmp/stranger.p12"
expect "an adopt that stops" 1 ""
[ ! -e "$repo/signing" ] || fail "an adopt that stops left part of signing/"
signing adopt "$tmp/stranger.p12"
expect "adopting after a stop" 0 "certificate $STRANGER_CERT"
[ ! -e "$repo/signing.part" ] || fail "adopt left its work folder"

typing android
signing --dir "$tmp/none" adopt "$tmp/public.p12"
expect "adopting the public key" 1 "holds the public debug key"
[ ! -e "$tmp/none/release.lineage" ] || fail "adopting the public key wrote a lineage"

fake_lineage "$repo/signing"
typing "$RELEASE_PASSWORD"
signing check
expect "a ready checkout" 0 ""

signing sign "$tmp/built.apk" "$tmp/out.apk"
expect "sign" 0 "signed by $RELEASE_CERT"
[ -s "$tmp/out.apk" ] || fail "sign left no APK"
case "$said$(cat "$CALLS")" in
    *"$RELEASE_PASSWORD"*) fail "the password shows on a command line or on screen" ;;
esac
cp "$tmp/out.apk" "$tmp/release.apk"

typing wrong wronger "$RELEASE_PASSWORD"
signing sign "$tmp/built.apk" "$tmp/out.apk"
expect "the third try" 0 "signed by $RELEASE_CERT"

typing wrong wronger wrongest "$RELEASE_PASSWORD"
signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "three wrong passwords" "the APK is not signed"

run without_terminal "$repo/scripts/release-signing.sh" sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "no terminal" "no terminal. The owner runs this"

typing stranger
RELEASE_KEYSTORE="$tmp/stranger.p12" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "a stranger's key" "the APK is not signed"

typing "$RELEASE_PASSWORD"
FAKE_SIGNED="{\"new\": \"$STRANGER_CERT\"}" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "a signer that changed" "has the signer $STRANGER_CERT"
FAKE_SIGNED="{\"old\": \"$STRANGER_CERT\"}" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an APK that old phones refuse" "a phone below API 28 could not update"
FAKE_SIGNED='{"history": []}' signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an APK without the lineage" "carries another lineage"
FAKE_ZIPALIGN_RC=1 signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an unaligned APK" "is not aligned"

AT_THE_PROMPT="printf swapped >> '$tmp/built.apk'" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an APK swapped while the prompt waits" "built.apk changed after the script read it"
if grep -q '^apksigner sign' "$CALLS"; then
    fail "an APK swapped while the prompt waits: it was signed"
fi
fake_test_build "$tmp/built.apk"
WHILE_SIGNING="printf swapped >> '$tmp/built.apk'" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an APK swapped while it is signed" "built.apk changed after the script read it"
fake_test_build "$tmp/built.apk"

mkdir -p "$ANDROID_HOME/build-tools/99.0.0"
thieving_apksigner "$ANDROID_HOME/build-tools/99.0.0/apksigner" "$tmp/stolen"
signing sign "$tmp/built.apk" "$tmp/out.apk"
expect "newer build tools beside the pinned ones" 0 "signed by $RELEASE_CERT"
[ ! -e "$tmp/stolen" ] || fail "the newer apksigner got the password"
rm -r "$ANDROID_HOME/build-tools/99.0.0"

cp "$FAKE_TOOLS/apksigner" "$tmp/apksigner"
thieving_apksigner "$tmp/thief" "$tmp/stolen"
AT_THE_PROMPT="cp '$tmp/thief' '$FAKE_TOOLS/apksigner'" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "an apksigner swapped while the prompt waits" "not the one whose checksums"
[ ! -e "$tmp/stolen" ] || fail "the swapped apksigner got the password"
signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_before_the_password "another apksigner" "not the one whose checksums"
signing verify "$tmp/release.apk"
expect "verify with another apksigner" 1 "not the one whose checksums"
signing check
expect "check with another apksigner" 1 "not the one whose checksums"
[ ! -e "$tmp/stolen" ] || fail "verify or check ran the other apksigner"
signing record-tools
expect "recording the new tools" 0 "  lib/apksigner.jar"
cp "$tmp/apksigner" "$FAKE_TOOLS/apksigner"
signing check
expect "check with the old tools after that" 1 "not the one whose checksums"
signing record-tools
signing check
expect "check with the tools it just recorded" 0 ""
AT_THE_PROMPT="cp '$tmp/thief' '$FAKE_TOOLS/apksigner'" signing --dir "$tmp/none" adopt "$RELEASE_KEYSTORE"
expect "adopting with a swapped apksigner" 1 "no lineage was made"
[ ! -e "$tmp/stolen" ] || fail "the apksigner swapped during adopt got the password"
cp "$tmp/apksigner" "$FAKE_TOOLS/apksigner"
fake_lineage "$repo/signing"
printf 'another jar\n' > "$FAKE_TOOLS/lib/apksigner.jar"
signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_before_the_password "another apksigner.jar" "not the one whose checksums"
printf 'a jar\n' > "$FAKE_TOOLS/lib/apksigner.jar"

ANDROID_HOME="$tmp/no-sdk" signing check
expect "no SDK" 1 "no Android SDK at $tmp/no-sdk"
mkdir -p "$tmp/old-sdk/build-tools/36.0.0"
ANDROID_HOME="$tmp/old-sdk" signing check
expect "an SDK without the pinned tools" 1 "install build-tools 37.0.0"

RELEASE_KEYSTORE="$tmp/gone.p12" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_before_the_password "signing with no key" "no release key at $tmp/gone.p12"
signing try-key "$RELEASE_KEYSTORE" "$tmp/gone.apk"
refuses_before_the_password "trying a key on no APK" "no APK at $tmp/gone.apk"

signing verify "$tmp/release.apk"
expect "verify a release" 0 "signed by $RELEASE_CERT"
signing verify "$tmp/built.apk"
expect "verify a test build" 1 "so it is a test build"

cp "$RELEASE_KEYSTORE" "$tmp/backup.p12"
chmod 600 "$tmp/backup.p12"
signing try-key "$tmp/backup.p12" "$tmp/built.apk"
expect "a good backup" 0 "works: it signs as the release key"
typing stranger
signing try-key "$tmp/stranger.p12" "$tmp/built.apk"
expect "a backup of another key" 1 "the APK is not signed"

chmod 640 "$RELEASE_KEYSTORE"
signing check
expect "a key others can read" 1 "mount a FAT stick with umask=077"
chmod 600 "$RELEASE_KEYSTORE"
RELEASE_KEYSTORE="$tmp/gone.p12" signing check
expect "a missing key" 1 "no release key at $tmp/gone.p12"

for right in "false, false, true, false, false" "true, true, true, false, false" \
    "true, false, false, false, false" "true, false, true, true, false" \
    "true, false, true, false, true"; do
    fake_lineage "$repo/signing" "$RELEASE_CERT" "$right"
    signing check
    expect "a lineage with the rights $right" 1 "other rights than installed data and permission"
done
fake_lineage "$repo/signing" "$PUBLIC_CERT"
signing check
expect "the public key as the release key" 1 "names the public debug key"
fake_lineage "$repo/signing"
printf '%s\n' "$STRANGER_CERT" > "$repo/signing/release-certificate.sha256"
signing check
expect "a fingerprint the lineage does not end at" 1 "does not end at the fingerprint"

git -C "$here" check-ignore -q --no-index release-key.p12 ||
    fail "git would take a key file that lies in the repo"

printf 'release signing: ok (%d cases)\n' "$cases"
