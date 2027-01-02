#!/usr/bin/env bash
# Exercise scripts/release.sh against fixture repositories with stand-ins
# for the gate, the build, the smoke and gh. The real script runs.
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
state="$tmp/state"
bin="$tmp/bin"
mkdir -p "$state" "$bin"
trap 'rm -rf "$tmp"' EXIT
source "$here/fake-signing-tools.sh"
fake_signing_tools "$tmp/sdk"
fake_keystore "$tmp/release-key.p12" "$RELEASE_PASSWORD" "$RELEASE_CERT"
fake_test_build "$tmp/test-build.apk"
printf '%s\n' "$RELEASE_PASSWORD" > "$tmp/typed"

cat > "$bin/gh" <<'EOF'
#!/usr/bin/env bash
echo "gh $*" >> "${CALLS:?}"
case "$*" in
    "pr list"*) ;;
    "release view"*)
        [ "${GH_IS_DOWN:-0}" = 0 ] || { echo "error connecting to api.github.com" >&2; exit 1; }
        [ -d "${PUBLISHED:?}" ] || { echo "release not found" >&2; exit 1; }
        if [ "$(cat "$PUBLISHED.state")" = draft ]; then echo true; else echo false; fi
        ;;
    "release edit"*)
        [ "${GH_PUBLISH_FAILS:-0}" = 0 ] || exit 1
        case " $* " in
            *" --draft=false "*) echo live > "${PUBLISHED:?}.state" ;;
        esac
        ;;
    "release create"*)
        case " $* " in
            *" --draft "*) echo draft > "${PUBLISHED:?}.state" ;;
            *) echo live > "${PUBLISHED:?}.state" ;;
        esac
        mkdir "${PUBLISHED:?}"
        [ "${GH_CREATE_FAILS:-0}" = 0 ] || exit 1
        for file in "$@"; do
            case "$file" in
                *.apk | *.apk.sha256) cp "$file" "$PUBLISHED"/ ;;
            esac
        done
        cd "$PUBLISHED"
        eval "${DURING_THE_UPLOAD:-}"
        ;;
    "release download"*)
        dir=""
        while [ $# -gt 0 ]; do
            case "$1" in
                --dir) dir=$2; shift ;;
            esac
            shift
        done
        cp "${PUBLISHED:?}"/* "$dir"/
        if [ "${GH_DOWNLOAD_CORRUPT:-0}" = 1 ]; then
            for f in "$dir"/*.apk; do printf 'broken\n' > "$f"; done
        fi
        ;;
esac
EOF
chmod +x "$bin/gh"

assertions=0

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

# fixture <name>: a repo on main with the real release script, a passing
# gate receipt, and stand-ins for everything slow.
fixture() {
    local name="$1"
    local dir="$tmp/$name"
    git init -q "$dir"
    mkdir -p "$dir/app" "$dir/scripts" \
        "$dir/.claude/skills/verify-monkey-tasks/scripts"
    cp "$here/release.sh" "$here/check-release-notes.sh" "$here/visible-paths.sh" \
        "$here/check-modules.mjs" "$here/release-signing.sh" "$dir/scripts/"
    fake_adopted_key "$dir/signing"
    chmod +x "$dir"/scripts/*.sh
    printf '{"expo":{"version":"0.1.0","android":{"versionCode":1}}}\n' \
        > "$dir/app/app.json"
    printf '# Changelog\n\n## 0.1.0 - 2026-01-01\n\n- A thing.\n' \
        > "$dir/CHANGELOG.md"
    printf 'Words.\n' > "$dir/README.md"
    cat > "$dir/.claude/skills/verify-monkey-tasks/scripts/android-build.sh" <<'EOF'
#!/usr/bin/env bash
echo "build $*" >> "$CALLS"
mkdir -p app/android/app/build/outputs/apk/release
cp "$TEST_BUILD" app/android/app/build/outputs/apk/release/app-release.apk
EOF
    cat > "$dir/.claude/skills/verify-monkey-tasks/scripts/android-release-smoke.sh" <<'EOF'
#!/usr/bin/env bash
echo "smoke ${ANDROID_VERIFY_AVD:-unset} $*" >> "$CALLS"
eval "${DURING_THE_SMOKE:-}"
echo "PASS: a check"
if [ "${SMOKE_FAILS:-0}" -gt 0 ]; then echo "FAIL: a failing check"; fi
exit "${SMOKE_RC:-0}"
EOF
    chmod +x "$dir"/.claude/skills/verify-monkey-tasks/scripts/*.sh
    (
        cd "$dir"
        git config user.name Test
        git config user.email test@example.com
        git config commit.gpgsign false
        git add -A
        git commit -qm base
        git branch -m main
    )
    git init -q --bare "$tmp/origin-$name.git"
    git -C "$dir" remote add origin "$tmp/origin-$name.git"
    git -C "$dir" push -q -u origin main
    write_receipt "$dir"
    printf '%s\n' "$dir"
}

write_receipt() {
    local dir="$1" result="${2:-pass}" mode="${3:-full}" dirty="${4:-false}"
    local sha repo
    sha="$(git -C "$dir" rev-parse HEAD)"
    repo="$(basename "$dir")"
    jq -n --arg sha "$sha" --arg result "$result" --arg mode "$mode" \
        --argjson dirty "$dirty" \
        '{repo: "fixture", sha: $sha, mode: $mode, dirty: $dirty,
          started_at: "2026-01-01T00:00:00Z", duration_s: 1,
          changed_files: [], steps: [], result: $result}' \
        > "$state/$repo--$sha.json"
}

run() {
    local dir="$1"
    shift
    calls="$tmp/calls-$(basename "$dir")"
    published="$tmp/published-$(basename "$dir")"
    : > "$calls"
    local -a terminal=(python3 "$here/with-terminal.py" "${TYPED:-$tmp/typed}")
    [ "${TERMINAL:-yes}" = yes ] || terminal=(without_terminal)
    set +e
    out="$(cd "$dir" && CALLS="$calls" PUBLISHED="$published" RELEASE_ARCHIVE="$dir/archive" \
        LOCAL_GATE_STATE="$state" PATH="$bin:$PATH" \
        ANDROID_HOME="$tmp/sdk" JAVA_HOME="$tmp/jdk" TEST_BUILD="$tmp/test-build.apk" \
        RELEASE_KEYSTORE="${KEY_FILE:-$tmp/release-key.p12}" \
        SMOKE_RC="${SMOKE_RC:-0}" SMOKE_FAILS="${SMOKE_FAILS:-0}" \
        "${terminal[@]}" "$dir/scripts/release.sh" "$@" 2>"$tmp/err")"
    code=$?
    set -e
    err="$(cat "$tmp/err")"
}

expect_refused() {
    local label="$1" dir="$2" want="$3"
    shift 3
    run "$dir" "$@"
    [ "$code" -eq 2 ] || fail "$label: expected exit 2, got $code; stderr: $err"
    case "$err" in
        *"$want"*) ;;
        *) fail "$label: stderr does not name '$want': $err" ;;
    esac
    no_steps "$label" "$dir"
    assertions=$((assertions + 1))
}

expect_failed() {
    local label="$1" dir="$2" want="$3"
    shift 3
    run "$dir" "$@"
    [ "$code" -eq 1 ] || fail "$label: expected exit 1, got $code; stderr: $err"
    case "$err" in
        *"$want"*) ;;
        *) fail "$label: stderr does not name '$want': $err" ;;
    esac
    assertions=$((assertions + 1))
}

expect_ok() {
    local label="$1" dir="$2"
    shift 2
    run "$dir" "$@"
    [ "$code" -eq 0 ] || fail "$label: expected exit 0, got $code; stderr: $err"
    assertions=$((assertions + 1))
}

no_steps() {
    local label="$1" dir="$2"
    if grep -Eq '^(build|smoke|gh release (create|edit))' "$calls" 2>/dev/null; then
        fail "$label: a step ran: $(cat "$calls")"
    fi
}

dir="$(fixture dry)"
expect_ok "dry run" "$dir" 0.1.0 --dry-run
for n in 1 2 3 4 5 6 7 8; do
    case "$out" in
        *"$n/8"*) ;;
        *) fail "dry run: the plan has no step $n/8: $out" ;;
    esac
done
no_steps "dry run" "$dir"
case "$out" in
    *"ANDROID_VERIFY_AVD=monkey-tasks-verify .claude/skills/verify-monkey-tasks/scripts/android-release-smoke.sh"*) ;;
    *) fail "dry run: the smoke step does not pin its AVD: $out" ;;
esac
[ -z "$(git -C "$dir" tag -l v0.1.0)" ] || fail "dry run made the tag"
[ ! -d "$dir/archive" ] || fail "dry run wrote the archive"

dir="$(fixture dirty)"
printf 'More words.\n' >> "$dir/README.md"
expect_refused "a dirty tree" "$dir" "the tree is dirty" 0.1.0

dir="$(fixture no-receipt)"
rm -f "$state/$(basename "$dir")--$(git -C "$dir" rev-parse HEAD).json"
expect_refused "no receipt" "$dir" "no gate receipt for" 0.1.0

dir="$(fixture fast-receipt)"
write_receipt "$dir" pass fast
expect_refused "a fast receipt" "$dir" "run scripts/gate.sh full" 0.1.0

dir="$(fixture failed-receipt)"
write_receipt "$dir" fail full
expect_refused "a failed receipt" "$dir" "did not pass" 0.1.0

dir="$(fixture dirty-receipt)"
write_receipt "$dir" pass full true
expect_refused "a dirty receipt" "$dir" "dirty tree" 0.1.0

dir="$(fixture wrong-version)"
sed -i 's/"0.1.0"/"0.2.0"/' "$dir/app/app.json"
git -C "$dir" commit -qam "bump"
write_receipt "$dir"
expect_refused "a version mismatch" "$dir" "not 0.1.0" 0.1.0

dir="$(fixture stale-modules)"
printf 'node_modules/\n' > "$dir/.gitignore"
printf '{"packages":{"node_modules/@mzt-tang-athena/schemas":{"version":"0.11.0"}}}\n' \
    > "$dir/app/package-lock.json"
git -C "$dir" add .gitignore app/package-lock.json
git -C "$dir" commit -qm "bump the schemas"
git -C "$dir" push -q origin main
mkdir -p "$dir/app/node_modules"
printf '{"packages":{"node_modules/@mzt-tang-athena/schemas":{"version":"0.10.0"}}}\n' \
    > "$dir/app/node_modules/.package-lock.json"
write_receipt "$dir"
expect_refused "stale node_modules" "$dir" "the lockfile wants 0.11.0. Run: npm ci --prefix app" 0.1.0
printf '{"packages":{"node_modules/@mzt-tang-athena/schemas":{"version":"0.11.0"}}}\n' \
    > "$dir/app/node_modules/.package-lock.json"
expect_ok "fresh node_modules" "$dir" 0.1.0 --dry-run

dir="$(fixture undated)"
sed -i 's/0.1.0 - 2026-01-01/0.1.0 - unreleased/' "$dir/CHANGELOG.md"
git -C "$dir" commit -qam "undate"
write_receipt "$dir"
expect_refused "an undated section" "$dir" "date the section" 0.1.0

dir="$(fixture tagged)"
git -C "$dir" tag -a v0.1.0 -m "already"
expect_refused "an existing tag" "$dir" "already exists" 0.1.0

dir="$(fixture no-key)"
KEY_FILE="$tmp/gone.p12" expect_refused "no release key" "$dir" \
    "no release key at $tmp/gone.p12" 0.1.0
KEY_FILE="$tmp/gone.p12" expect_refused "a rehearsal with no release key" "$dir" \
    "no release key at $tmp/gone.p12" 0.1.0 --no-publish

dir="$(fixture no-terminal)"
TERMINAL=no expect_refused "no terminal and no password command" "$dir" \
    "no terminal to ask for the key's password, and RELEASE_KEY_PASSWORD_COMMAND names no command" 0.1.0
TERMINAL=no expect_ok "a dry run with no terminal" "$dir" 0.1.0 --dry-run

dir="$(fixture no-adopted-key)"
git -C "$dir" rm -qr signing
git -C "$dir" commit -qm "drop the key's fingerprint"
git -C "$dir" push -q origin main
write_receipt "$dir"
expect_refused "no adopted key" "$dir" "the owner adopts a key first" 0.1.0

password_command="$tmp/password-command"
says() {
    printf '#!/bin/sh\necho ran >> "$CALLS"\n%s\n' "$1" > "$password_command"
    chmod +x "$password_command"
}
dir="$(fixture broken-password-command)"
export RELEASE_KEY_PASSWORD_COMMAND="$password_command"
says 'echo SPILLED; echo "the vault is locked" >&2; exit 3'
TERMINAL=no expect_refused "a password command that fails" "$dir" "the vault is locked" 0.1.0
says 'echo SPILLED'
TERMINAL=no expect_refused "a password command with a wrong password" "$dir" \
    "That password does not open the key" 0.1.0
TERMINAL=no expect_failed "a dry run with a wrong password" "$dir" \
    "That password does not open the key" 0.1.0 --dry-run
case "$out$err" in
    *SPILLED*) fail "a wrong password shows: $out$err" ;;
esac
says "echo '$RELEASE_PASSWORD'"
TERMINAL=no expect_ok "a release with a password command and no terminal" "$dir" 0.1.0
[ "$(cat "$published.state")" = live ] || fail "a release with a password command is not live"
[ "$(grep -E '^(ran|build)' "$calls" | tr '\n' ' ' | sed 's/build [^ ]*/build/')" = "ran build ran " ] ||
    fail "the password command did not run before and after the build: $(cat "$calls")"
case "$out$err$(cat "$calls" "$dir"/archive/*)" in
    *"$RELEASE_PASSWORD"*) fail "the password of the command shows in the output, a call or the archive" ;;
esac
unset RELEASE_KEY_PASSWORD_COMMAND

not_released() {
    local label="$1" dir="$2"
    [ ! -e "$dir/archive/monkey-tasks-0.1.0.apk" ] || fail "$label: the archive holds an APK"
    if grep -Eq '^(smoke|gh release (create|edit))' "$calls"; then
        fail "$label: a later step ran: $(cat "$calls")"
    fi
    [ -z "$(git -C "$dir" ls-remote --tags origin v0.1.0)" ] || fail "$label: the tag was pushed"
    [ -z "$(git -C "$dir" tag -l v0.1.0)" ] || fail "$label: the local tag stayed"
}

dir="$(fixture wrong-password)"
printf 'one\ntwo\nthree\n' > "$tmp/wrong"
mkdir -p "$dir/archive"
cp "$tmp/test-build.apk" "$dir/archive/monkey-tasks-0.1.0.apk"
printf 'archive/\n' > "$dir/.gitignore"
git -C "$dir" add .gitignore
git -C "$dir" commit -qm "ignore the archive"
git -C "$dir" push -q origin main
write_receipt "$dir"
TYPED="$tmp/wrong" expect_failed "a wrong password" "$dir" \
    "no release signature" 0.1.0
not_released "a wrong password" "$dir"

dir="$(fixture stranger-key)"
fake_keystore "$tmp/stranger.p12" "$RELEASE_PASSWORD" "$STRANGER_CERT"
KEY_FILE="$tmp/stranger.p12" expect_failed "a stranger's key" "$dir" \
    "has the signer $STRANGER_CERT and not $RELEASE_CERT alone" 0.1.0
not_released "a stranger's key" "$dir"

dir="$(fixture swapped-signer)"
export FAKE_SIGNED="{\"v2\": [\"$PUBLIC_CERT\"], \"v3\": [\"$PUBLIC_CERT\"]}"
expect_failed "an APK the public key signed" "$dir" "so it is a test build" 0.1.0
unset FAKE_SIGNED
not_released "an APK the public key signed" "$dir"

apk=monkey-tasks-0.1.0.apk
export SWAPPED_TEST_BUILD="$tmp/test-build.apk" ANOTHER_RELEASE="$tmp/another-release.apk"
printf '{"v2": ["%s"], "v3": ["%s"], "lineage": [], "another": true}\n' \
    "$RELEASE_CERT" "$RELEASE_CERT" > "$ANOTHER_RELEASE"
signed_by_the_release_key() {
    [ "$(jq -c '[.v2, .v3]' "$1")" = "[[\"$RELEASE_CERT\"],[\"$RELEASE_CERT\"]]" ]
}

nothing_published() {
    local label="$1" dir="$2"
    if grep -q '^gh release create' "$calls"; then
        fail "$label: a release was made: $(cat "$calls")"
    fi
    [ -z "$(git -C "$dir" ls-remote --tags origin v0.1.0)" ] || fail "$label: the tag was pushed"
    [ -z "$(git -C "$dir" tag -l v0.1.0)" ] || fail "$label: the local tag stayed"
}

dir="$(fixture swapped-in-the-smoke)"
export DURING_THE_SMOKE='cp "$SWAPPED_TEST_BUILD" "$1"; (cd "${1%/*}" && sha256sum "${1##*/}" > "$1.sha256")'
expect_failed "a test build swapped in during the smoke" "$dir" \
    "so it is a test build; nothing was pushed and no release was made" 0.1.0
nothing_published "a test build swapped in during the smoke" "$dir"

dir="$(fixture swapped-in-a-rehearsal)"
expect_failed "a test build swapped in during a rehearsal" "$dir" \
    "so it is a test build; nothing was pushed" 0.1.0 --no-publish

dir="$(fixture another-release-in-the-smoke)"
export DURING_THE_SMOKE='cp "$ANOTHER_RELEASE" "$1"'
expect_failed "another signed APK swapped in during the smoke" "$dir" \
    "the APK changed after this run signed it" 0.1.0
nothing_published "another signed APK swapped in during the smoke" "$dir"

dir="$(fixture archive-swapped)"
export DURING_THE_SMOKE='echo wrong > "$1.sha256"; for file in archive/*.apk*; do echo wrong > "$file"; done'
expect_ok "a changed archive and a changed checksum" "$dir" 0.1.0
unset DURING_THE_SMOKE
for folder in "$published" "$dir/archive"; do
    (cd "$folder" && sha256sum -c "$apk.sha256" >/dev/null 2>&1) ||
        fail "a changed archive: $folder holds a wrong APK or checksum"
    signed_by_the_release_key "$folder/$apk" ||
        fail "a changed archive: $folder holds another APK"
done

dir="$(fixture swapped-before-the-checksum)"
mkdir "$tmp/early"
cat > "$tmp/early/sha256sum" <<'EOF'
#!/usr/bin/env bash
case "${1:-}" in
    */.signed.*/*.apk) cp "$SWAPPED_TEST_BUILD" "$1" ;;
esac
exec "$REAL_SHA256SUM" "$@"
EOF
chmod +x "$tmp/early/sha256sum"
REAL_SHA256SUM="$(command -v sha256sum)"
export REAL_SHA256SUM
PATH="$tmp/early:$PATH" expect_failed "a test build swapped in before the first checksum" \
    "$dir" "so it is a test build" 0.1.0
nothing_published "a test build swapped in before the first checksum" "$dir"

during_the_push() {
    local dir="$1" command="$2" hook
    hook="$tmp/origin-$(basename "$dir").git/hooks/post-receive"
    mkdir -p "${hook%/*}"
    printf '#!/bin/sh\ncd "%s/archive"\n%s\n' "$dir" "$command" > "$hook"
    chmod +x "$hook"
}

dir="$(fixture archive-swapped-in-the-push)"
during_the_push "$dir" "cp '$SWAPPED_TEST_BUILD' $apk"
expect_ok "an archive swapped during the push" "$dir" 0.1.0
signed_by_the_release_key "$published/$apk" ||
    fail "an archive swapped during the push was published"

dir="$(fixture checksum-swapped-in-the-push)"
during_the_push "$dir" 'for file in .signed.*/*.sha256; do echo wrong > "$file"; done'
expect_ok "a checksum swapped during the push" "$dir" 0.1.0
(cd "$published" && sha256sum -c "$apk.sha256" >/dev/null 2>&1) ||
    fail "a checksum swapped during the push was published"

dir="$(fixture swapped-in-the-push)"
during_the_push "$dir" "cp '$SWAPPED_TEST_BUILD' .signed.*/$apk"
expect_failed "a test build swapped in during the push" "$dir" \
    "Delete it: git push origin :refs/tags/v0.1.0; git tag -d v0.1.0" 0.1.0
if grep -q '^gh release create' "$calls"; then
    fail "a test build swapped in during the push was published"
fi

stays_a_draft() {
    local label="$1" dir="$2" line
    [ "$(cat "$published.state")" = draft ] || fail "$label: the release is $(cat "$published.state")"
    for line in "v0.1.0 is not published" "1. Do not publish the draft" \
        "gh release delete v0.1.0 --yes --cleanup-tag" "$dir/archive/download."; do
        case "$err" in
            *"$line"*) ;;
            *) fail "$label: stderr does not say '$line': $err" ;;
        esac
    done
    if grep -Eq '^gh release (edit|delete)' "$calls"; then
        fail "$label: the script changed the release: $(cat "$calls")"
    fi
    [ -n "$(find "$dir/archive" -path "*/download.*/$apk")" ] || fail "$label: the download is gone"
    case "$out" in
        *"0.1.0 is live at v0.1.0"*) fail "$label: it also says that all is well: $out" ;;
    esac
}

dir="$(fixture swapped-in-the-upload)"
export DURING_THE_UPLOAD='cp "$SWAPPED_TEST_BUILD" *.apk; sha256sum *.apk > monkey-tasks-0.1.0.apk.sha256'
expect_failed "a test build swapped in during the upload" "$dir" \
    "signer: release-signing: the public debug key signed $apk, so it is a test build" 0.1.0
stays_a_draft "a test build swapped in during the upload" "$dir"

expect_refused "a second run over a draft that stayed" "$dir" \
    "an earlier run left a draft for v0.1.0" 0.1.0
git -C "$dir" push -q origin :refs/tags/v0.1.0
git -C "$dir" tag -d v0.1.0 >/dev/null
expect_refused "a second run over a draft with no tag" "$dir" \
    "gh release delete v0.1.0 --yes --cleanup-tag" 0.1.0

dir="$(fixture another-release-in-the-upload)"
export DURING_THE_UPLOAD='cp "$ANOTHER_RELEASE" *.apk; sha256sum *.apk > monkey-tasks-0.1.0.apk.sha256'
expect_failed "another signed APK swapped in during the upload" "$dir" \
    "downloaded sha256: $(sha256sum "$ANOTHER_RELEASE" | awk '{print $1}')" 0.1.0
stays_a_draft "another signed APK swapped in during the upload" "$dir"

dir="$(fixture checksum-swapped-in-the-upload)"
export DURING_THE_UPLOAD='echo "wrong  apk" > monkey-tasks-0.1.0.apk.sha256'
expect_failed "a checksum swapped in during the upload" "$dir" \
    "$apk.sha256 lists: wrong" 0.1.0
stays_a_draft "a checksum swapped in during the upload" "$dir"

dir="$(fixture tools-changed-in-the-upload)"
cp "$FAKE_TOOLS/lib/apksigner.jar" "$tmp/jar"
export DURING_THE_UPLOAD="echo changed > '$FAKE_TOOLS/lib/apksigner.jar'"
expect_failed "a draft whose signer cannot be read" "$dir" \
    "signer: release-signing: apksigner" 0.1.0
unset DURING_THE_UPLOAD
cp "$tmp/jar" "$FAKE_TOOLS/lib/apksigner.jar"
stays_a_draft "a draft whose signer cannot be read" "$dir"

dir="$(fixture upload-fails)"
GH_CREATE_FAILS=1 expect_failed "an upload that fails" "$dir" \
    "Delete the draft if there is one: gh release delete v0.1.0 --yes. Then delete the tag: git push origin :refs/tags/v0.1.0" 0.1.0
if grep -q '^gh release edit' "$calls"; then
    fail "an upload that fails was published"
fi

dir="$(fixture publish-fails)"
GH_PUBLISH_FAILS=1 expect_failed "a checked draft that GitHub does not publish" "$dir" \
    "Then publish it: gh release edit v0.1.0 --draft=false --verify-tag" 0.1.0
case "$out" in
    *"is live"*) fail "a draft that GitHub does not publish: it says live: $out" ;;
esac

dir="$(fixture github-is-down)"
GH_IS_DOWN=1 expect_refused "no answer about a release" "$dir" \
    "could not ask GitHub about a release for v0.1.0: error connecting" 0.1.0

dir="$(fixture hidden-changes)"
git -C "$dir" update-index --skip-worktree scripts/release-signing.sh
git -C "$dir" update-index --assume-unchanged README.md
printf 'More words.\n' >> "$dir/README.md"
expect_refused "changes that git is told to ignore" "$dir" \
    "git is told to ignore changes to README.md scripts/release-signing.sh;" 0.1.0

dir="$(fixture smoke-fails)"
SMOKE_RC=1 expect_failed "a failing smoke" "$dir" "nothing was pushed" \
    0.1.0 --no-publish
case "$err" in
    *"the smoke failed"*) ;;
    *) fail "a failing smoke: stderr misses the smoke: $err" ;;
esac
[ -z "$(git -C "$dir" tag -l v0.1.0)" ] || fail "a failing smoke left the tag"
if grep -q 'gh release create' "$calls"; then
    fail "a failing smoke published: $(cat "$calls")"
fi

dir="$(fixture smoke-fail-line)"
SMOKE_FAILS=1 expect_failed "a FAIL line with exit 0" "$dir" "FAIL line" \
    0.1.0 --no-publish
if grep -q 'gh release create' "$calls"; then
    fail "a FAIL line published: $(cat "$calls")"
fi

dir="$(fixture release-smoke-fails)"
SMOKE_RC=1 expect_failed "a failing smoke in a release" "$dir" \
    "nothing was pushed" 0.1.0
if grep -q 'gh release create' "$calls"; then
    fail "a failing smoke made a release: $(cat "$calls")"
fi
[ -z "$(git -C "$dir" tag -l v0.1.0)" ] ||
    fail "a failing smoke left the local tag"
[ -z "$(git -C "$dir" ls-remote --tags origin v0.1.0)" ] ||
    fail "a failing smoke pushed the tag"

dir="$(fixture stale-main)"
printf 'A local commit.\n' >> "$dir/README.md"
git -C "$dir" commit -qam "a local commit"
write_receipt "$dir"
expect_refused "HEAD ahead of origin" "$dir" "HEAD is not origin/main" 0.1.0

dir="$(fixture remote-tag)"
git -C "$dir" tag -a v0.1.0 -m "elsewhere"
git -C "$dir" push -q origin v0.1.0
git -C "$dir" tag -d v0.1.0 >/dev/null
expect_refused "a tag on origin" "$dir" "already exists on origin" 0.1.0

dir="$(fixture rehearse)"
expect_ok "the rehearsal" "$dir" 0.1.0 --no-publish
case "$out" in
    *"rehearsal done"*) ;;
    *) fail "the rehearsal: no closing line: $out" ;;
esac
for file in "monkey-tasks-0.1.0.apk" "monkey-tasks-0.1.0.apk.sha256" \
    "release-notes.md" "BUILT_FROM" "smoke.log"; do
    [ -s "$dir/archive/$file" ] || fail "the rehearsal left no archive/$file"
done
[ -z "$(git -C "$dir" tag -l v0.1.0)" ] || fail "the rehearsal left the tag"
grep -q '^build ' "$calls" || fail "the rehearsal ran no build"
grep -q '^smoke ' "$calls" || fail "the rehearsal ran no smoke"
grep -q '^smoke monkey-tasks-verify ' "$calls" ||
    fail "the rehearsal's smoke ran on another AVD: $(grep '^smoke ' "$calls")"
if grep -q 'gh release create' "$calls"; then
    fail "the rehearsal published: $(cat "$calls")"
fi
signed_by_the_release_key "$dir/archive/monkey-tasks-0.1.0.apk" ||
    fail "the rehearsal's APK is not signed with the release key"
grep -q "$RELEASE_CERT" "$dir/archive/release-notes.md" ||
    fail "the notes do not name the certificate"
case "$out$err$(cat "$calls")" in
    *"$RELEASE_PASSWORD"*) fail "the password shows on a command line or on screen" ;;
esac

dir="$(fixture rehearse-branch)"
git -C "$dir" checkout -qb side
expect_ok "a rehearsal on a branch" "$dir" 0.1.0 --no-publish
expect_refused "a release on a branch" "$dir" "checkout main" 0.1.0
git -C "$dir" checkout -q main

dir="$(fixture publish)"
origin="$tmp/origin-publish.git"
expect_ok "a published release" "$dir" 0.1.0

case "$out" in
    *"is live at v0.1.0"*) ;;
    *) fail "a published release: no closing line: $out" ;;
esac
[ "$(grep -oE '^gh release (create|download|edit)' "$calls" | tr '\n' ' ')" = \
    "gh release create gh release download gh release edit " ] ||
    fail "a published release: not a draft, a check and then a release: $(cat "$calls")"
grep -q '^gh release create v0.1.0 --draft --verify-tag' "$calls" || fail "the release did not start as a draft"
[ "$(cat "$published.state")" = live ] || fail "a published release is still a draft"
[ -n "$(git -C "$origin" rev-parse -q --verify refs/tags/v0.1.0)" ] ||
    fail "the tag did not reach origin"
case "$out" in
    *"the APK in the draft has the checksum of this run, and it is signed by $RELEASE_CERT"*) ;;
    *) fail "a published release: no signer of the download: $out" ;;
esac
cmp -s "$published/$apk" "$dir/archive/$apk" ||
    fail "the published APK is not the archived one"
[ -z "$(find "$dir/archive" -name 'download.*' -o -name '.signed.*')" ] ||
    fail "a published release left work folders"
expect_refused "the same version again" "$dir" "v0.1.0 is already published" 0.1.0

dir="$(fixture download-fails)"
GH_DOWNLOAD_CORRUPT=1 expect_failed "a failed download check" "$dir" \
    "is not published" 0.1.0
stays_a_draft "a failed download check" "$dir"
case "$err" in
    *"expected sha256:"*) ;;
    *) fail "a failed download check: stderr misses the expected sum: $err" ;;
esac
case "$err" in
    *"downloaded sha256:"*) ;;
    *) fail "a failed download check: stderr misses the downloaded sum: $err" ;;
esac

[ -n "$(git -C "$dir" ls-remote --tags origin v0.1.0)" ] ||
    fail "the release tag is not on origin"
grep -q '^gh release create' "$calls" ||
    fail "the failed check ran without a release"

printf 'release script: ok (%d cases)\n' "$assertions"

