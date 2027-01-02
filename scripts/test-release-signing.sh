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
fake_keystore "$RELEASE_KEYSTORE" "$RELEASE_PASSWORD" "$RELEASE_CERT"
fake_keystore "$tmp/stranger.p12" stranger "$STRANGER_CERT"
fake_keystore "$tmp/public.p12" android "$PUBLIC_CERT"
fake_keystore "$tmp/same-password.p12" "$RELEASE_PASSWORD" "$STRANGER_CERT"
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
expect "no adopted key" 1 "the owner adopts a key first"

typing stranger
signing adopt "$tmp/stranger.p12"
expect "adopt" 0 "certificate $STRANGER_CERT"
[ "$(cat "$repo/signing/release-certificate.sha256")" = "$STRANGER_CERT" ] ||
    fail "adopt wrote another fingerprint"
[ "$(cd "$repo/signing" && echo *)" = "apksigner.sha256 release-certificate.sha256" ] ||
    fail "adopt wrote other files: $(ls "$repo/signing")"
signing check
expect "an adopted key" 0 ""
signing adopt "$tmp/stranger.p12"
expect "a second adopt" 1 "already names a key"
half_written() {
    signing check
    expect "$1: check" 1 "signing/ is half written"
    signing adopt "$tmp/stranger.p12"
    expect "$1: adopt" 1 "delete the folder and adopt again"
    signing sign "$tmp/built.apk" "$tmp/out.apk"
    refuses_before_the_password "$1: sign" "only half of one"
    signing verify "$tmp/built.apk"
    expect "$1: verify" 1 "only half of one"
}
for part in release-certificate.sha256 apksigner.sha256; do
    mv "$repo/signing/$part" "$tmp/part"
    half_written "signing/ without $part"
    mv "$tmp/part" "$repo/signing/$part"
done
for text in "" "not a fingerprint" "$STRANGER_CERT
$PUBLIC_CERT"; do
    printf '%s' "$text" > "$repo/signing/release-certificate.sha256"
    half_written "the fingerprint '$text'"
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
typing stranger
FAKE_SIGNED="{\"v2\": [\"$PUBLIC_CERT\"]}" signing --dir "$tmp/none" adopt "$tmp/stranger.p12"
expect "adopting two keys" 1 "did not sign as one key"
[ ! -e "$tmp/none" ] || fail "a refused adopt wrote a folder"

rm -r "$repo/signing"
fake_adopted_key "$repo/signing"
typing "$RELEASE_PASSWORD"
signing check
expect "a ready checkout" 0 "no password command is set, so no password was tried"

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
refuses_to_sign "no terminal" "no terminal to ask for the password, and no RELEASE_KEY_PASSWORD_COMMAND"

typing stranger
RELEASE_KEYSTORE="$tmp/stranger.p12" signing sign "$tmp/built.apk" "$tmp/out.apk"
refuses_to_sign "a stranger's key" "has the signer $STRANGER_CERT and not $RELEASE_CERT alone"

typing "$RELEASE_PASSWORD"
refuses_this_signature() {
    FAKE_SIGNED="$2" signing sign "$tmp/built.apk" "$tmp/out.apk"
    refuses_to_sign "$1" "$3"
}
refuses_this_signature "the public key for API 24 to 27" \
    "{\"v2\": [\"$PUBLIC_CERT\"]}" "has the signer $RELEASE_CERT $PUBLIC_CERT and not"
refuses_this_signature "a stranger's key for API 24 to 27" \
    "{\"v2\": [\"$STRANGER_CERT\"]}" "has the signer $RELEASE_CERT $STRANGER_CERT and not"
refuses_this_signature "the public key for API 28 and later" \
    "{\"v3\": [\"$PUBLIC_CERT\"]}" "has the signer $RELEASE_CERT $PUBLIC_CERT and not"
refuses_this_signature "a stranger's key for the newest phones" \
    "{\"v3\": [\"$RELEASE_CERT\", \"$STRANGER_CERT\"]}" "has the signer $RELEASE_CERT $STRANGER_CERT and not"
refuses_this_signature "a second signer beside the release key" \
    "{\"v2\": [\"$RELEASE_CERT\", \"$STRANGER_CERT\"], \"v3\": []}" "has the signer $RELEASE_CERT $STRANGER_CERT and not"
refuses_this_signature "no signature for API 24 to 27" \
    '{"v2": []}' "no valid signature for every phone"
refuses_this_signature "the release key with no block for a lineage" \
    '{"v3": []}' "cannot say that signed.apk has no lineage"
refuses_this_signature "a lineage from the public key" \
    "{\"lineage\": [\"$PUBLIC_CERT\", \"$RELEASE_CERT\"]}" "carries a lineage"
refuses_this_signature "a lineage of the release key alone" \
    "{\"lineage\": [\"$RELEASE_CERT\"]}" "carries a lineage"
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
expect "adopting with a swapped apksigner" 1 "the APK is not signed"
[ ! -e "$tmp/stolen" ] || fail "the apksigner swapped during adopt got the password"
cp "$tmp/apksigner" "$FAKE_TOOLS/apksigner"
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
signing sign "$tmp/gone.apk" "$tmp/out.apk"
refuses_before_the_password "signing no APK" "no APK at $tmp/gone.apk"
signing try-key "$tmp/gone.p12"
refuses_before_the_password "trying no backup" "no keystore at $tmp/gone.p12"

signing verify "$tmp/release.apk"
expect "verify a release" 0 "signed by $RELEASE_CERT"
signing verify "$tmp/built.apk"
expect "verify a test build" 1 "so it is a test build"
signing verify "$tmp/gone.apk"
expect "verify no APK" 1 "no valid signature for every phone"

cp "$RELEASE_KEYSTORE" "$tmp/backup.p12"
chmod 600 "$tmp/backup.p12"
signing try-key "$tmp/backup.p12"
expect "a good backup" 0 "works: it signs as the release key"
typing stranger
signing try-key "$tmp/stranger.p12"
expect "a backup of another key" 1 "and not $RELEASE_CERT alone"

chmod 640 "$RELEASE_KEYSTORE"
signing check
expect "a key others can read" 1 "mount a FAT stick with umask=077"
chmod 600 "$RELEASE_KEYSTORE"
RELEASE_KEYSTORE="$tmp/gone.p12" signing check
expect "a missing key" 1 "no release key at $tmp/gone.p12"

password_command="$tmp/a folder/password command"
mkdir "$tmp/a folder"
says() {
    printf '#!/bin/sh\necho "$#" > "%s"\n%s\n' "$tmp/arguments" "$1" > "$password_command"
    chmod +x "$password_command"
}
with_command() {
    local label="$1" want_code="$2" want="$3" step
    shift 3
    for step in "check" "sign $tmp/built.apk $tmp/out.apk"; do
        run without_terminal env RELEASE_KEY_PASSWORD_COMMAND="$password_command" "$@" \
            "$repo/scripts/release-signing.sh" $step
        expect "$label, ${step%% *}" "$want_code" "$want"
        [ "$want_code" -eq 0 ] || [ ! -e "$tmp/out.apk" ] || fail "$label: it left an APK"
        case "$said" in
            *"$RELEASE_PASSWORD"* | *SPILLED*) fail "$label: the password shows: $said" ;;
        esac
    done
}

says "echo '$RELEASE_PASSWORD'"
with_command "a password command" 0 ""
[ -s "$tmp/out.apk" ] || fail "the password command signed no APK"
[ "$(cat "$tmp/arguments")" = 0 ] || fail "the password command got arguments"
run without_terminal env RELEASE_KEY_PASSWORD_COMMAND="$password_command" \
    "$repo/scripts/release-signing.sh" check
expect "check with a password command" 0 "the password command works"
says "printf '%s' '$RELEASE_PASSWORD'"
with_command "a password with no newline" 0 ""
says 'echo SPILLED; echo "the vault is locked" >&2; exit 3'
with_command "a command that fails" 1 "the vault is locked"
with_command "the exit code of a command that fails" 1 "the password command failed, exit 3"
says 'true'
with_command "a command that says nothing" 1 "gave no password"
says 'echo'
with_command "a command that prints an empty line" 1 "gave no password"
says "echo '$RELEASE_PASSWORD'; echo SPILLED"
with_command "a command that prints two lines" 1 "gave more than one line"
says "echo '$RELEASE_PASSWORD'; echo"
with_command "a command that prints an empty second line" 1 "gave more than one line"
says "echo tried >> '$tmp/tries'; echo SPILLED"
with_command "a command with a wrong password" 1 "That password does not open the key"
[ "$(grep -c . "$tmp/tries")" -eq 2 ] || fail "check or sign tried a wrong password again"
says "echo '$RELEASE_PASSWORD'"
with_command "a command beside another key" 1 "has the signer $STRANGER_CERT and not" \
    RELEASE_KEYSTORE="$tmp/same-password.p12"
chmod -x "$password_command"
with_command "a command that cannot run" 1 "not the full path of an executable file"
for password_command in "$tmp/a folder" "$tmp/gone" "true" "/bin/echo SPILLED"; do
    with_command "the command '$password_command'" 1 "not the full path of an executable file"
done
password_command="$tmp/a folder/password command"

says "echo SPILLED"
typing "$RELEASE_PASSWORD"
RELEASE_KEY_PASSWORD_COMMAND="$password_command" signing try-key "$RELEASE_KEYSTORE"
expect "try-key beside a password command" 0 "Password of the release key"
RELEASE_KEY_PASSWORD_COMMAND="$password_command" signing --dir "$tmp/asked" adopt "$RELEASE_KEYSTORE"
expect "adopt beside a password command" 0 "Password of the release key"

says "echo '$RELEASE_PASSWORD'"
cat > "$tmp/look" <<LOOK
env > "$tmp/seen"
grep -r . "\$WORK" >> "$tmp/seen"
ps -Ao args >> "$tmp/seen"
LOOK
leaks_nothing() {
    local label="$1"
    shift
    run env password=outer reply=outer WHILE_SIGNING="sh '$tmp/look'" "$@" \
        bash -ax "$repo/scripts/release-signing.sh" sign "$tmp/built.apk" "$tmp/out.apk"
    expect "$label" 0 "signed by $RELEASE_CERT"
    grep -q "/signed.apk:.*$RELEASE_CERT" "$tmp/seen" || fail "$label: the look saw no work folder"
    case "$said$(cat "$CALLS" "$tmp/seen")" in
        *"$RELEASE_PASSWORD"*) fail "$label: the password is in a command line, the environment, a file or a log" ;;
    esac
    rm "$tmp/seen"
}
leaks_nothing "a typed password" python3 "$here/with-terminal.py" "$tmp/typed"
leaks_nothing "a password from a command" RELEASE_KEY_PASSWORD_COMMAND="$password_command" \
    python3 -c 'import subprocess, sys; sys.exit(subprocess.run(sys.argv[1:], start_new_session=True).returncode)'

fake_adopted_key "$repo/signing" "$PUBLIC_CERT"
signing check
expect "the public key as the release key" 1 "names the public debug key"

git -C "$here" check-ignore -q --no-index release-key.p12 ||
    fail "git would take a key file that lies in the repo"

printf 'release signing: ok (%d cases)\n' "$cases"
