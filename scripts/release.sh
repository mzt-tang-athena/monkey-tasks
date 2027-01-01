#!/usr/bin/env bash
# One release, start to finish: the gate receipt, the tag, the build, the
# APK and its checksum, the emulator smoke, the notes, the GitHub release
# and the download check.
#
# Run it from main after `scripts/gate.sh full`. It refuses unless the
# tree is clean, HEAD is origin/main, the app version matches, the
# changelog section is dated, and a full gate receipt passed for HEAD.
set -euo pipefail

usage() {
    cat <<'EOF'
usage: scripts/release.sh <version> [--dry-run] [--no-publish]

  <version>     the release, such as 1.3.0. The tag is v<version>.

  --dry-run     print every step, run nothing, change nothing.
  --no-publish  rehearse: run the local steps, tag only in this clone,
                and stop before the tag is pushed or the release is made.
                The tag is deleted on the way out.

The script asks for the password of the release key after the build, so
it needs a terminal and the owner.

RELEASE_ARCHIVE moves the folder that holds the APK and the notes. Its
default is ~/code/monkey-tasks/archive/release-<version>.
RELEASE_KEYSTORE moves the key file. Its default is
~/.config/monkey-tasks/release-key.p12.
EOF
}

refuse() {
    printf 'release: refused: %s\n' "$*" >&2
    exit 2
}

die() {
    printf 'release: stopped: %s\n' "$*" >&2
    exit 1
}

say() {
    printf 'release: %s\n' "$*"
}

version=""
dry_run=false
publish=true

while [ $# -gt 0 ]; do
    case "$1" in
        --dry-run)
            dry_run=true
            ;;
        --no-publish)
            publish=false
            ;;
        -h|--help)
            usage
            exit 0
            ;;
        -*)
            printf 'release: unknown argument: %s\n' "$1" >&2
            usage >&2
            exit 2
            ;;
        *)
            [ -z "$version" ] || { usage >&2; exit 2; }
            version=$1
            ;;
    esac
    shift
done

[ -n "$version" ] || { usage >&2; exit 2; }
grep -Eq '^[0-9]+\.[0-9]+\.[0-9]+$' < <(printf '%s\n' "$version") ||
    refuse "$version is not a version such as 1.3.0"

root="$(git rev-parse --show-toplevel)"
cd "$root"

head_sha="$(git rev-parse HEAD)"
head="$(git rev-parse --short=12 HEAD)"
tag="v$version"
apk="monkey-tasks-$version.apk"
sha_file="$apk.sha256"
archive="${RELEASE_ARCHIVE:-$HOME/code/monkey-tasks/archive/release-$version}"
smoke_log="$archive/smoke.log"
built_apk="$root/app/android/app/build/outputs/apk/release/app-release.apk"
# The phone and the emulator need different native libraries. A proof
# build compiles one type; a release ships all four.
RELEASE_ARCHS="armeabi-v7a,arm64-v8a,x86,x86_64"

remote="$(git remote get-url origin 2>/dev/null || true)"
case "$remote" in
    git@github.com:*) slug="${remote#git@github.com:}" ;;
    https://github.com/*) slug="${remote#https://github.com/}" ;;
    ssh://git@github.com/*) slug="${remote#ssh://git@github.com/}" ;;
    *) slug="" ;;
esac
slug="${slug%.git}"
repo="${slug##*/}"
[ -n "$repo" ] || repo="$(basename "$root")"
state_dir="${LOCAL_GATE_STATE:-${XDG_STATE_HOME:-$HOME/.local/state}/local-gate}"
receipt="$state_dir/$repo--$head_sha.json"

say "release $version"
if $publish; then
    say "publishing: the tag is pushed and the release is made"
else
    say "rehearsal: the tag stays in this clone and no release is made"
fi
printf '  1/8 gate     the full gate receipt for %s\n' "$head"
printf '  2/8 tag      git tag -a %s -m "monkey-tasks %s"\n' "$tag" "$version"
printf '  3/8 build    CLEAN=1 ARCHS=%s .claude/skills/verify-monkey-tasks/scripts/android-build.sh %s\n' "$RELEASE_ARCHS" "$root"
printf '  4/8 sign     scripts/release-signing.sh sign, then %s and its .sha256 into %s\n' "$apk" "$archive"
printf '  5/8 smoke    ANDROID_VERIFY_AVD=monkey-tasks-verify .claude/skills/verify-monkey-tasks/scripts/android-release-smoke.sh %s\n' "$archive/$apk"
printf '  6/8 notes    cut ## %s from %s into %s\n' "$version" "$tag" "$archive/release-notes.md"
if $publish; then
    printf '  7/8 publish  git push origin %s; gh release create %s --verify-tag\n' "$tag" "$tag"
    printf '  8/8 verify   download the release and check it against the checksum\n'
else
    printf '  7/8 publish  skipped (--no-publish)\n'
    printf '  8/8 verify   skipped (--no-publish)\n'
fi

blockers=()
block() {
    blockers+=("$*")
}

branch="$(git symbolic-ref --quiet --short HEAD 2>/dev/null || true)"
if $publish; then
    [ "$branch" = main ] || block "checkout main, not ${branch:-a detached HEAD}"
    if [ -z "$(git rev-parse --verify -q origin/main)" ]; then
        block "origin/main is not fetched"
    elif [ "$(git rev-parse origin/main)" != "$head_sha" ]; then
        block "HEAD is not origin/main"
    fi
else
    say "rehearsal: branch ${branch:-a detached HEAD} and its place against origin/main are not checked"
fi

if [ -n "$(git status --porcelain)" ]; then
    block "the tree is dirty"
fi

app_version="$(jq -r '.expo.version // empty' app/app.json 2>/dev/null || true)"
[ "$app_version" = "$version" ] ||
    block "app/app.json holds ${app_version:-no version}, not $version"

if ! modules_drift="$(node scripts/check-modules.mjs app 2>&1)"; then
    block "${modules_drift#check-modules: }"
fi

if ! signing_problems="$(scripts/release-signing.sh check 2>&1)"; then
    while IFS= read -r problem; do
        block "$problem"
    done <<< "${signing_problems:-scripts/release-signing.sh check failed}"
fi
if ! $dry_run && ! { : < /dev/tty; } 2>/dev/null; then
    block "no terminal to ask for the key's password; the owner runs this"
fi

escaped="${version//./\\.}"
if ! grep -qE "^## $escaped - [0-9]{4}-[0-9]{2}-[0-9]{2}$" CHANGELOG.md; then
    if grep -qE "^## $escaped - unreleased$" CHANGELOG.md; then
        block "CHANGELOG.md still says $version is unreleased; date the section"
    else
        block "CHANGELOG.md has no dated ## $version section"
    fi
fi

if git rev-parse --verify -q "refs/tags/$tag" >/dev/null; then
    block "tag $tag already exists in this clone; delete it if the last run stopped before the push"
fi
if $publish; then
    if [ -z "$remote" ]; then
        block "origin is not configured"
    else
        found=0
        git ls-remote --exit-code --tags origin "refs/tags/$tag" >/dev/null 2>&1 || found=$?
        case "$found" in
            0) block "tag $tag already exists on origin" ;;
            2) ;;
            *) block "could not ask origin about tag $tag" ;;
        esac
    fi
fi

if [ ! -f "$receipt" ]; then
    block "no gate receipt for $head; run scripts/gate.sh full"
else
    r_sha="$(jq -r '.sha // empty' "$receipt")"
    r_mode="$(jq -r '.mode // empty' "$receipt")"
    r_result="$(jq -r '.result // empty' "$receipt")"
    r_dirty="$(jq -r 'if .dirty == false then "false" else "true" end' "$receipt")"
    r_at="$(jq -r '.started_at // empty' "$receipt")"
    [ "$r_sha" = "$head_sha" ] || block "the gate receipt is for ${r_sha:-another commit}"
    [ "$r_mode" = full ] || block "the gate receipt is ${r_mode:-no mode}; run scripts/gate.sh full"
    [ "$r_result" = pass ] || block "the gate receipt did not pass"
    [ "$r_dirty" = false ] || block "the gate receipt was written on a dirty tree"
fi

notes_rc=0
scripts/check-release-notes.sh || notes_rc=$?
case "$notes_rc" in
    0) ;;
    1) block "a merged PR since the last tag lacks a changelog line" ;;
    *) block "the merged PR check could not run (exit $notes_rc)" ;;
esac

if $dry_run; then
    if [ ${#blockers[@]} -gt 0 ]; then
        printf 'release: dry run: the release would refuse:\n' >&2
        printf '  %s\n' "${blockers[@]}" >&2
        exit 1
    fi
    say "dry run: every check passed and nothing was changed"
    exit 0
fi

if [ ${#blockers[@]} -gt 0 ]; then
    printf 'release: refused:\n' >&2
    printf '  %s\n' "${blockers[@]}" >&2
    exit 2
fi

say "1/8 gate: the receipt for $head passed ($r_mode, $r_at)"

say "2/8 tag: $tag"
tag_pushed=false
cleanup_tag() {
    if $publish && $tag_pushed; then return; fi
    git tag -d "$tag" >/dev/null 2>&1 || true
}
git tag -a "$tag" -m "monkey-tasks $version"
trap cleanup_tag EXIT
if $publish; then
    say "the tag is pushed with the release, after the smoke"
else
    say "rehearsal: the tag is made only in this clone and deleted on the way out"
fi

say "3/8 build: a clean release build for every CPU type"
CLEAN=1 ARCHS="$RELEASE_ARCHS" \
    .claude/skills/verify-monkey-tasks/scripts/android-build.sh "$root"
[ -f "$built_apk" ] || die "the build left no APK at $built_apk"

say "4/8 sign: $apk and its checksum into $archive"
mkdir -p "$archive"
rm -f "$archive/$apk" "$archive/$sha_file"
scripts/release-signing.sh sign "$built_apk" "$archive/$apk" ||
    die "the APK has no release signature; nothing was pushed and no release was made"
(cd "$archive" && sha256sum "$apk" > "$sha_file")
printf '%s\n' "$(git rev-parse --short HEAD)" > "$archive/BUILT_FROM"

say "5/8 smoke: the release pass on the emulator"
smoke_rc=0
# The release owns its AVD, so a lane's emulator never takes the port and
# the AVD keeps the folder grant its first launch walked.
ANDROID_VERIFY_AVD=monkey-tasks-verify \
    .claude/skills/verify-monkey-tasks/scripts/android-release-smoke.sh "$archive/$apk" 2>&1 |
    tee "$smoke_log" || smoke_rc=$?
fail_lines="$(grep -c '^FAIL:' "$smoke_log" 2>/dev/null || true)"
if [ "$smoke_rc" -ne 0 ] || [ "${fail_lines:-0}" -ne 0 ]; then
    die "the smoke failed (exit $smoke_rc, ${fail_lines:-0} FAIL line(s)); nothing was pushed and no release was made"
fi

say "6/8 notes: cut the $version section from $tag"
git show "$tag:CHANGELOG.md" | awk -v v="$version" '
    /^## / {
        if (on) found = 1
        on = !found && $0 ~ "^## " v "( |$)"
    }
    on { print }
' > "$archive/release-notes.md"
[ -s "$archive/release-notes.md" ] || die "the $version section is empty"
printf '\n### Signature\n\nThe SHA-256 of the certificate that signed this APK:\n\n`%s`\n' \
    "$(cat signing/release-certificate.sha256)" >> "$archive/release-notes.md"

if $publish; then
    say "7/8 publish: push $tag and create the release"
    git push origin "$tag"
    tag_pushed=true
    gh release create "$tag" --verify-tag \
        --title "monkey-tasks $version" \
        --notes-file "$archive/release-notes.md" \
        "$archive/$apk" "$archive/$sha_file"

    say "8/8 verify: download the release and check it against the checksum"
    tmp="$(mktemp -d)"
    trap 'rm -rf "$tmp"' EXIT
    download_rc=0
    gh release download "$tag" --dir "$tmp" --pattern "$apk*" || download_rc=$?
    want="$(awk '{print $1}' "$archive/$sha_file")"
    got=""
    if [ "$download_rc" -eq 0 ]; then
        got="$(cd "$tmp" && sha256sum "$apk" 2>/dev/null | awk '{print $1}' || true)"
    fi
    if [ "$download_rc" -ne 0 ] || [ "$got" != "$want" ]; then
        printf 'release: the download check failed; %s is live\n' "$tag" >&2
        printf '  expected sha256: %s\n' "${want:-unknown}" >&2
        printf '  downloaded sha256: %s\n' "${got:-missing}" >&2
        printf '  files: %s\n' "$(ls "$tmp" 2>/dev/null | tr '\n' ' ')" >&2
        printf '  retract it by hand; the script does not:\n' >&2
        printf '    gh release edit %s --draft\n' "$tag" >&2
        printf '    gh release delete %s --yes\n' "$tag" >&2
        exit 1
    fi

    say "$version is live at $tag"
else
    say "rehearsal done: the APK, the checksum and the notes are in $archive"
    say "nothing was pushed and no release was made"
fi
