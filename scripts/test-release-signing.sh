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
expect "a key others can read" 1 "other users can reach"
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

printf 'release signing: ok (%d cases)\n' "$cases"
