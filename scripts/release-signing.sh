#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'USAGE'
usage: scripts/release-signing.sh [--dir <folder>] <command>

  check                     name what a release still lacks: the key file,
                            the lineage or the fingerprint
  sign <in.apk> <out.apk>   ask for the password, sign, then verify
  verify <apk>              refuse an APK that the release key did not sign
  adopt <keystore>          once, for a new key: write its lineage and its
                            fingerprint
  try-key <keystore> <apk>  prove a backup of the key signs, and keep nothing

The key file is RELEASE_KEYSTORE, or ~/.config/monkey-tasks/release-key.p12.
The password comes from the terminal and goes nowhere else.
--dir moves the public files out of signing/, which a proof needs.
docs/guides/keep-the-release-key.md has the owner's steps.
USAGE
}

PUBLIC_KEY_CERT=fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c
ROTATION_FLOOR=28
LAST_SDK_BEFORE_THE_FLOOR=$((ROTATION_FLOOR - 1))
PASSWORD_TRIES=3

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
public_files="$root/signing"
keystore="${RELEASE_KEYSTORE:-$HOME/.config/monkey-tasks/release-key.p12}"

die() {
    printf 'release-signing: %s\n' "$*" >&2
    exit 1
}

use_sdk_tools() {
    local sdk="${ANDROID_HOME:-$HOME/Android/Sdk}" newest
    newest="$(find "$sdk/build-tools" -mindepth 1 -maxdepth 1 2>/dev/null | sort -V | tail -1)"
    [ -n "$newest" ] || die "no build tools in $sdk"
    export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
    export PATH="$JAVA_HOME/bin:$newest:$PATH"
}

use_public_key() {
    work="$(mktemp -d)"
    trap 'show_typing; rm -rf "$work"' EXIT
    tar -xzOf "$root/app/node_modules/expo/template.tgz" \
        package/android/app/debug.keystore > "$work/public.keystore" ||
        die "no public key in app/node_modules; run npm ci --prefix app"
    public_key=(--ks "$work/public.keystore" --ks-pass pass:android
        --key-pass pass:android --ks-key-alias androiddebugkey)
}

certificates() {
    sed -n 's/^.*certificate SHA-256 digest: //p' | sort -u
}

history_of() {
    apksigner lineage --in "$1" --print-certs -v 2>/dev/null |
        grep -E 'certificate SHA-256 digest|capability'
}

problems() {
    local fingerprint history others
    if [ ! -f "$lineage" ] || [ ! -f "$fingerprint_file" ]; then
        printf 'signing/ has no lineage or no fingerprint; the owner adopts a key first\n'
    else
        fingerprint="$(cat "$fingerprint_file")"
        history="$(history_of "$lineage" || true)"
        [ "$fingerprint" != "$PUBLIC_KEY_CERT" ] ||
            printf 'signing/ names the public debug key as the release key\n'
        [ "$(certificates <<< "$history" | grep -c .)" -eq 2 ] &&
            [ "$(sed -n 's/^.*certificate SHA-256 digest: //p' <<< "$history" | tail -1)" = "$fingerprint" ] ||
            printf 'the lineage does not end at the fingerprint in signing/\n'
        [ "$(sed -n 's/ *:/:/; /^Has/p' <<< "$history" | sed -n 1,5p)" = "$PUBLIC_KEY_RIGHTS" ] ||
            printf 'the lineage gives the public key other rights than installed data and permission\n'
    fi
    if [ ! -f "$keystore" ]; then
        printf 'no release key at %s\n' "$keystore"
    else
        others="$(find "$keystore" \( -perm -040 -o -perm -020 -o -perm -010 \
            -o -perm -004 -o -perm -002 -o -perm -001 \))"
        [ -z "$others" ] || printf 'other users can reach %s; run chmod 600 on it\n' "$keystore"
    fi
}

PUBLIC_KEY_RIGHTS='Has installed data capability: true
Has shared UID capability: false
Has permission capability: true
Has rollback capability: false
Has auth capability: false'

terminal_settings=""
hide_typing() {
    terminal_settings="$(stty -g < /dev/tty)"
    stty -echo < /dev/tty
}
show_typing() {
    [ -n "$terminal_settings" ] || return 0
    stty "$terminal_settings" < /dev/tty
    terminal_settings=""
}

with_password() {
    local password try
    { : < /dev/tty; } 2>/dev/null ||
        die "no terminal. The owner runs this and types the password"
    for ((try = 1; try <= PASSWORD_TRIES; try++)); do
        hide_typing
        printf 'Password of the release key: ' > /dev/tty
        IFS= read -r password < /dev/tty || die "no password"
        show_typing
        printf '\n' > /dev/tty
        if printf '%s\n' "$password" | "$@" > /dev/null 2> "$work/why"; then
            return 0
        fi
        if ! grep -q 'password was incorrect' "$work/why"; then
            sed -n 1p "$work/why" >&2
            return 1
        fi
        printf 'That password does not open the key.\n' > /dev/tty
    done
    return 1
}

sign() {
    local in="$1" out="$2" draft
    draft="$work/signed.apk"
    with_password apksigner sign --out "$draft" \
        --rotation-min-sdk-version "$ROTATION_FLOOR" --lineage "$lineage" \
        --v4-signing-enabled false --debuggable-apk-permitted false \
        "${public_key[@]}" --next-signer --ks "$keystore" --ks-pass stdin "$in" ||
        die "the APK is not signed"
    verify "$draft"
    zipalign -c -P 16 4 "$draft" > /dev/null || die "the signed APK is not aligned"
    mv "$draft" "$out"
}

verify() {
    local apk="$1" fingerprint signer old
    [ -f "$fingerprint_file" ] && [ -f "$lineage" ] ||
        die "signing/ has no lineage or no fingerprint"
    fingerprint="$(cat "$fingerprint_file")"
    signer="$(apksigner verify --min-sdk-version "$ROTATION_FLOOR" --print-certs "$apk" 2>/dev/null | certificates || true)"
    [ "$signer" != "$PUBLIC_KEY_CERT" ] ||
        die "the public debug key signed $(basename "$apk"), so it is a test build"
    [ "$signer" = "$fingerprint" ] ||
        die "$(basename "$apk") has the signer ${signer:-none}, not $fingerprint"
    old="$(apksigner verify --max-sdk-version "$LAST_SDK_BEFORE_THE_FLOOR" --print-certs "$apk" 2>/dev/null | certificates || true)"
    [ "$old" = "$PUBLIC_KEY_CERT" ] ||
        die "a phone below API $ROTATION_FLOOR could not update to $(basename "$apk")"
    [ "$(history_of "$apk" || true)" = "$(history_of "$lineage")" ] ||
        die "$(basename "$apk") carries another lineage than signing/"
    printf 'signed by %s\n' "$fingerprint"
}

adopt() {
    local fingerprint
    keystore="$1"
    [ -f "$keystore" ] || die "no keystore at $keystore"
    [ ! -e "$lineage" ] && [ ! -e "$fingerprint_file" ] ||
        die "signing/ already names a key; a second change needs its own plan"
    with_password apksigner rotate --out "$work/release.lineage" \
        --old-signer "${public_key[@]}" --set-installed-data true --set-shared-uid false \
        --set-permission true --set-rollback false --set-auth false \
        --new-signer --ks "$keystore" --ks-pass stdin ||
        die "no lineage was made"
    fingerprint="$(history_of "$work/release.lineage" |
        sed -n 's/^.*certificate SHA-256 digest: //p' | tail -1)"
    [ "$fingerprint" != "$PUBLIC_KEY_CERT" ] || die "$keystore holds the public debug key"
    mkdir -p "$public_files"
    cp "$work/release.lineage" "$lineage"
    printf '%s\n' "$fingerprint" > "$fingerprint_file"
    printf 'wrote %s and %s\n' "$lineage" "$fingerprint_file"
    printf 'certificate %s\n' "$fingerprint"
}

try_key() {
    keystore="$1"
    [ -f "$keystore" ] || die "no keystore at $keystore"
    sign "$2" "$work/tried.apk"
    printf '%s works: it signs as the release key\n' "$keystore"
}

if [ "${1:-}" = --dir ]; then
    [ $# -ge 2 ] || { usage >&2; exit 2; }
    public_files="$2"
    shift 2
fi
lineage="$public_files/release.lineage"
fingerprint_file="$public_files/release-certificate.sha256"

case "${1:-} $#" in
    "check 1")
        use_sdk_tools
        found="$(problems)"
        [ -z "$found" ] || { printf '%s\n' "$found"; exit 1; }
        ;;
    "sign 3")
        use_sdk_tools
        use_public_key
        sign "$2" "$3"
        ;;
    "verify 2")
        use_sdk_tools
        verify "$2"
        ;;
    "adopt 2")
        use_sdk_tools
        use_public_key
        adopt "$2"
        ;;
    "try-key 3")
        use_sdk_tools
        use_public_key
        try_key "$2" "$3"
        ;;
    "-h 1" | "--help 1")
        usage
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac
