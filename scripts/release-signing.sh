#!/usr/bin/env bash
set -euo pipefail

usage() {
    cat <<'USAGE'
usage: scripts/release-signing.sh [--dir <folder>] <command>

  check                     name what a release still lacks: the key file,
                            the fingerprint or the checksums. With a
                            password command, also sign an empty APK
  sign <in.apk> <out.apk>   get the password, sign, then verify
  verify <apk>              refuse an APK that the release key did not
                            sign alone, for every phone the app supports
  adopt <keystore>          once, for a new key: write its fingerprint
                            and the checksums of apksigner
  record-tools              write those checksums again, after the owner
                            moved to other build tools
  try-key <keystore>        prove a backup of the key signs, and keep nothing

The key file is RELEASE_KEYSTORE, or ~/.config/monkey-tasks/release-key.p12.

check and sign run RELEASE_KEY_PASSWORD_COMMAND when it is set. It is the
full path of an executable that prints the password on one line. It gets
no arguments. Without it, sign asks on the terminal. adopt and try-key
always ask, because the owner runs them.
The password goes to apksigner through a pipe, and nowhere else.
--dir moves the public files out of signing/, which a proof needs.
docs/guides/keep-the-release-key.md has the owner's steps.
USAGE
}

PUBLIC_KEY_CERT=fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c
OLDEST_SDK=24
LAST_SDK_THAT_READS_ONLY_V2=27
NO_LINEAGE='The provided APK does not contain a valid lineage.'
PASSWORD_TRIES=3
BUILD_TOOLS=37.0.0
TOOL_FILES=(apksigner lib/apksigner.jar)
EMPTY_APK=UEsDBBQAAAAAAAAAIQAIckrCCAAAAAgAAAATAAAAQW5kcm9pZE1hbmlmZXN0LnhtbAMACAAIAAAAUEsBAhQDFAAAAAAAAAAhAAhySsIIAAAACAAAABMAAAAAAAAAAAAAAIABAAAAAEFuZHJvaWRNYW5pZmVzdC54bWxQSwUGAAAAAAEAAQBBAAAAOQAAAAAA

root="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
public_files="$root/signing"
keystore="${RELEASE_KEYSTORE:-$HOME/.config/monkey-tasks/release-key.p12}"
password_command="${RELEASE_KEY_PASSWORD_COMMAND:-}"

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

use_work_folder() {
    work="$(mktemp -d)"
    trap 'show_typing; rm -rf "$work"' EXIT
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

is_a_fingerprint() {
    [[ "$1" =~ ^[0-9a-f]{64}$ ]]
}

key_is_named() {
    [ -f "$tools_file" ] && is_a_fingerprint "$(cat "$fingerprint_file" 2>/dev/null)"
}

need_a_named_key() {
    key_is_named || die "signing/ names no key, or only half of one; run check"
}

signers_of() {
    {
        "$tools/apksigner" verify --min-sdk-version "$OLDEST_SDK" --print-certs "$1" &&
            "$tools/apksigner" verify --min-sdk-version "$OLDEST_SDK" \
                --max-sdk-version "$LAST_SDK_THAT_READS_ONLY_V2" --print-certs "$1"
    } 2>/dev/null | sed -n 's/^.*certificate SHA-256 digest: //p' | sort -u
}

problems() {
    local others
    if [ -z "$(ls -A "$public_files" 2>/dev/null)" ]; then
        printf 'signing/ names no key; the owner adopts a key first\n'
    elif ! key_is_named; then
        printf '%s\n' "$HALF_WRITTEN"
    elif [ "$(tool_sums 2>/dev/null)" != "$(cat "$tools_file")" ]; then
        printf '%s\n' "$OTHER_TOOLS"
    elif [ "$(cat "$fingerprint_file")" = "$PUBLIC_KEY_CERT" ]; then
        printf 'signing/ names the public debug key as the release key\n'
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

read_password() {
    local reply
    export -n reply
    if [ -n "$password_command" ]; then
        [[ "$password_command" == /* && -f "$password_command" && -x "$password_command" ]] ||
            die "RELEASE_KEY_PASSWORD_COMMAND is not the full path of an executable file"
        reply="$("$password_command" < /dev/null && printf .)" ||
            die "the password command failed, exit $?"
        reply="${reply%.}"
        password="${reply%$'\n'}"
        case "$password" in
            "") die "the password command gave no password" ;;
            *$'\n'*) die "the password command gave more than one line" ;;
        esac
        return
    fi
    { : < /dev/tty; } 2>/dev/null ||
        die "no terminal to ask for the password, and no RELEASE_KEY_PASSWORD_COMMAND"
    hide_typing
    printf 'Password of the release key: ' > /dev/tty
    IFS= read -r password < /dev/tty || die "no password"
    show_typing
    printf '\n' > /dev/tty
}

with_password() {
    local password tries=$PASSWORD_TRIES try
    export -n password
    set +ax
    [ -z "$password_command" ] || tries=1
    for ((try = 1; try <= tries; try++)); do
        read_password
        if printf '%s\n' "$password" | "$@" > /dev/null 2> "$work/why"; then
            return 0
        fi
        if ! grep -q 'password was incorrect' "$work/why"; then
            sed -n 1p "$work/why" >&2
            return 1
        fi
        printf 'That password does not open the key.\n' >&2
    done
    return 1
}

write_empty_apk() {
    base64 -d <<< "$EMPTY_APK" > "$work/empty.apk"
}

apk_is() {
    [ "$(sum_of "$1")" = "$2" ] || die "$1 changed after the script read it"
}

sign_what_was_read() {
    apk_is "$in" "$sum"
    tools_are "$sums"
    "$tools/apksigner" sign --out "$draft" \
        --min-sdk-version "$OLDEST_SDK" \
        --v4-signing-enabled false --debuggable-apk-permitted false \
        --ks "$keystore" --ks-pass stdin "$in"
}

sign_with_password() {
    local sum
    [ -f "$in" ] || die "no APK at $in"
    sum="$(sum_of "$in")"
    printf 'to sign: %s, sha256 %s\n' "$(basename "$in")" "$sum"
    with_password sign_what_was_read || die "the APK is not signed"
    apk_is "$in" "$sum"
}

sign() {
    local in="$1" out="$2" draft="$work/signed.apk" sums
    need_a_named_key
    [ -f "$keystore" ] || die "no release key at $keystore"
    sums="$(cat "$tools_file")"
    tools_are "$sums"
    sign_with_password
    verify "$draft"
    "$tools/zipalign" -c -P 16 4 "$draft" > /dev/null || die "the signed APK is not aligned"
    mv "$draft" "$out"
}

verify() {
    local apk="$1" name fingerprint signers lineage
    name="$(basename "$apk")"
    need_a_named_key
    tools_are "$(cat "$tools_file")"
    fingerprint="$(cat "$fingerprint_file")"
    signers="$(signers_of "$apk")" || die "$name has no valid signature for every phone"
    [ "$signers" != "$PUBLIC_KEY_CERT" ] ||
        die "the public debug key signed $name, so it is a test build"
    [ "$signers" = "$fingerprint" ] ||
        die "$name has the signer $(tr '\n' ' ' <<< "$signers")and not $fingerprint alone"
    lineage="$("$tools/apksigner" lineage --in "$apk" --print-certs 2>&1 || true)"
    case "$lineage" in
        "$NO_LINEAGE") ;;
        *"in lineage certificate"*) die "$name carries a lineage, so another key keeps rights in the app" ;;
        *) die "apksigner cannot say that $name has no lineage: $(sed -n 1p <<< "$lineage")" ;;
    esac
    printf 'signed by %s\n' "$fingerprint"
}

adopt() {
    local in="$work/empty.apk" draft="$work/adopted.apk" sums fingerprint staged="$public_files.part"
    keystore="$1"
    [ -f "$keystore" ] || die "no keystore at $keystore"
    ! key_is_named || die "signing/ already names a key; a second change needs its own plan"
    [ -z "$(ls -A "$public_files" 2>/dev/null)" ] || die "$HALF_WRITTEN"
    sums="$(tool_sums)" || die "no checksums of apksigner"
    sign_with_password
    fingerprint="$(signers_of "$draft")" || die "the copy that the key signed has no valid signature"
    is_a_fingerprint "$fingerprint" || die "$keystore did not sign as one key"
    [ "$fingerprint" != "$PUBLIC_KEY_CERT" ] || die "$keystore holds the public debug key"
    rm -rf "$staged"
    mkdir -p "$staged"
    printf '%s\n' "$fingerprint" > "$staged/$(basename "$fingerprint_file")"
    printf '%s\n' "$sums" > "$staged/$(basename "$tools_file")"
    [ ! -d "$public_files" ] || rmdir "$public_files"
    mv "$staged" "$public_files"
    printf 'wrote %s\n' "$fingerprint_file" "$tools_file"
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
    sign "$work/empty.apk" "$work/tried.apk"
    printf '%s works: it signs as the release key\n' "$keystore"
}

check() {
    local found
    found="$(problems)"
    [ -z "$found" ] || { printf '%s\n' "$found"; exit 1; }
    if [ -z "$password_command" ]; then
        printf 'the key file and signing/ are in order; no password command is set, so no password was tried\n'
        return
    fi
    sign "$work/empty.apk" "$work/tried.apk" > /dev/null
    printf 'the password command works: it opens the release key\n'
}

if [ "${1:-}" = --dir ]; then
    [ $# -ge 2 ] || { usage >&2; exit 2; }
    public_files="$2"
    shift 2
fi
fingerprint_file="$public_files/release-certificate.sha256"
tools_file="$public_files/apksigner.sha256"

case "${1:-} $#" in
    "check 1")
        use_sdk_tools
        use_work_folder
        write_empty_apk
        check
        ;;
    "sign 3")
        use_sdk_tools
        use_work_folder
        sign "$2" "$3"
        ;;
    "verify 2")
        use_sdk_tools
        verify "$2"
        ;;
    "adopt 2")
        password_command=""
        use_sdk_tools
        use_work_folder
        write_empty_apk
        adopt "$2"
        ;;
    "record-tools 1")
        use_sdk_tools
        record_tools
        ;;
    "try-key 2")
        password_command=""
        use_sdk_tools
        use_work_folder
        write_empty_apk
        try_key "$2"
        ;;
    "-h 1" | "--help 1")
        usage
        ;;
    *)
        usage >&2
        exit 2
        ;;
esac
