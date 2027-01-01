#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'USAGE'
usage: scripts/release-signing.sh [--dir <folder>] <command>

  check                     name what a release still lacks: the key file,
                            the lineage or the fingerprint
  sign <in.apk> <out.apk>   ask for the password, sign, then verify
  verify <apk>              refuse an APK that the release key did not sign
  adopt <keystore>          once, for a new key: write its lineage, its
                            fingerprint and the checksums of apksigner
  record-tools              write those checksums again, after the owner
                            moved to other build tools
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
BUILD_TOOLS=37.0.0
TOOL_FILES=(apksigner lib/apksigner.jar)

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
public_files="$root/signing"
keystore="${RELEASE_KEYSTORE:-$HOME/.config/monkey-tasks/release-key.p12}"

die() {
    printf 'release-signing: %s\n' "$*" >&2
    exit 1
}

use_sdk_tools() {
    local sdk="${ANDROID_HOME:-$HOME/Android/Sdk}"
    [ -d "$sdk" ] || die "no Android SDK at $sdk; install it there, or set ANDROID_HOME"
    tools="$sdk/build-tools/$BUILD_TOOLS"
    [ -x "$tools/apksigner" ] ||
        die "no apksigner in $tools; install build-tools $BUILD_TOOLS"
    export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
    export PATH="$JAVA_HOME/bin:$PATH"
}

sum_of() {
    sha256sum "$1" | awk '{print $1}'
}

tool_sums() {
    (cd "$tools" && sha256sum "${TOOL_FILES[@]}")
}

tools_are() {
    [ "$(tool_sums 2>/dev/null)" = "$1" ] ||
        die "$OTHER_TOOLS"
}

key_is_named() {
    [ -f "$lineage" ] && [ -f "$fingerprint_file" ] && [ -f "$tools_file" ]
}

need_a_named_key() {
    key_is_named || die "signing/ names no key, or only half of one; run check"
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
    "$tools/apksigner" lineage --in "$1" --print-certs -v 2>/dev/null |
        grep -E 'certificate SHA-256 digest|capability'
}

problems() {
    local fingerprint history others
    if [ -z "$(ls -A "$public_files" 2>/dev/null)" ]; then
        printf 'signing/ names no key; the owner adopts a key first\n'
    elif ! key_is_named; then
        printf '%s\n' "$HALF_WRITTEN"
    elif [ "$(tool_sums 2>/dev/null)" != "$(cat "$tools_file")" ]; then
        printf '%s\n' "$OTHER_TOOLS"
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
        [ -z "$others" ] ||
            printf 'other users can reach %s; run chmod 600 on it, or mount a FAT stick with umask=077\n' "$keystore"
    fi
}

OTHER_TOOLS="apksigner in build-tools $BUILD_TOOLS is not the one whose checksums signing/ holds. If you did not change the build tools, do not type the password"
HALF_WRITTEN='signing/ is half written. If git has it, run git checkout -- signing. If no one committed it, delete the folder and adopt again'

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

apk_is() {
    [ "$(sum_of "$1")" = "$2" ] || die "$1 changed after the script read it"
}

sign_what_was_read() {
    apk_is "$in" "$sum"
    tools_are "$sums"
    "$tools/apksigner" sign --out "$draft" \
        --rotation-min-sdk-version "$ROTATION_FLOOR" --lineage "$lineage" \
        --v4-signing-enabled false --debuggable-apk-permitted false \
        "${public_key[@]}" --next-signer --ks "$keystore" --ks-pass stdin "$in"
}

sign() {
    local in="$1" out="$2" draft="$work/signed.apk" sum sums
    need_a_named_key
    [ -f "$keystore" ] || die "no release key at $keystore"
    [ -f "$in" ] || die "no APK at $in"
    sums="$(cat "$tools_file")"
    tools_are "$sums"
    sum="$(sum_of "$in")"
    printf 'to sign: %s, sha256 %s\n' "$(basename "$in")" "$sum"
    with_password sign_what_was_read || die "the APK is not signed"
    apk_is "$in" "$sum"
    verify "$draft"
    "$tools/zipalign" -c -P 16 4 "$draft" > /dev/null || die "the signed APK is not aligned"
    mv "$draft" "$out"
}

verify() {
    local apk="$1" fingerprint signer old
    need_a_named_key
    tools_are "$(cat "$tools_file")"
    fingerprint="$(cat "$fingerprint_file")"
    signer="$("$tools/apksigner" verify --min-sdk-version "$ROTATION_FLOOR" --print-certs "$apk" 2>/dev/null | certificates || true)"
    [ "$signer" != "$PUBLIC_KEY_CERT" ] ||
        die "the public debug key signed $(basename "$apk"), so it is a test build"
    [ "$signer" = "$fingerprint" ] ||
        die "$(basename "$apk") has the signer ${signer:-none}, not $fingerprint"
    old="$("$tools/apksigner" verify --max-sdk-version "$LAST_SDK_BEFORE_THE_FLOOR" --print-certs "$apk" 2>/dev/null | certificates || true)"
    [ "$old" = "$PUBLIC_KEY_CERT" ] ||
        die "a phone below API $ROTATION_FLOOR could not update to $(basename "$apk")"
    [ "$(history_of "$apk" || true)" = "$(history_of "$lineage")" ] ||
        die "$(basename "$apk") carries another lineage than signing/"
    printf 'signed by %s\n' "$fingerprint"
}

make_lineage() {
    tools_are "$sums"
    "$tools/apksigner" rotate --out "$work/release.lineage" \
        --old-signer "${public_key[@]}" --set-installed-data true --set-shared-uid false \
        --set-permission true --set-rollback false --set-auth false \
        --new-signer --ks "$keystore" --ks-pass stdin
}

adopt() {
    local fingerprint sums staged="$public_files.part"
    keystore="$1"
    [ -f "$keystore" ] || die "no keystore at $keystore"
    ! key_is_named || die "signing/ already names a key; a second change needs its own plan"
    [ -z "$(ls -A "$public_files" 2>/dev/null)" ] || die "$HALF_WRITTEN"
    sums="$(tool_sums)" || die "no checksums of apksigner"
    with_password make_lineage || die "no lineage was made"
    fingerprint="$(history_of "$work/release.lineage" |
        sed -n 's/^.*certificate SHA-256 digest: //p' | tail -1)"
    [ "$fingerprint" != "$PUBLIC_KEY_CERT" ] || die "$keystore holds the public debug key"
    rm -rf "$staged"
    mkdir -p "$staged"
    cp "$work/release.lineage" "$staged/"
    printf '%s\n' "$fingerprint" > "$staged/$(basename "$fingerprint_file")"
    printf '%s\n' "$sums" > "$staged/$(basename "$tools_file")"
    [ ! -d "$public_files" ] || rmdir "$public_files"
    mv "$staged" "$public_files"
    printf 'wrote %s\n' "$lineage" "$fingerprint_file" "$tools_file"
    printf 'certificate %s\n' "$fingerprint"
}

record_tools() {
    local sums
    need_a_named_key
    sums="$(tool_sums)" || die "no checksums of apksigner"
    printf '%s\n' "$sums" > "$tools_file"
    printf '%s\n' "$sums"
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
tools_file="$public_files/apksigner.sha256"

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
    "record-tools 1")
        use_sdk_tools
        record_tools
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
