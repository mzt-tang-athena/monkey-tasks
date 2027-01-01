#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
git init -q "$tmp"
mkdir "$tmp/scripts" "$tmp/hooks"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

fixture() {
    printf '#!/usr/bin/env %s\nset -euo pipefail\n%s\n' "$2" "${3//@/|}" >"$tmp/$1"
    git -C "$tmp" add "$1"
}

check() {
    rc=0
    out="$(node "$here/check-pipes.mjs" "$tmp" 2>&1)" || rc=$?
}

refuses() {
    fixture case.sh bash "$1"
    check
    [[ $rc -eq 1 && $out == *"case.sh:$2: a pipe into"* ]] ||
        fail "not refused at line $2 (exit $rc): $1: $out"
}

allows() {
    fixture case.sh bash "$1"
    check
    [ "$rc" -eq 0 ] || fail "refused: $1: $out"
}

refuses 'adb logcat -d @ grep -q x' 3
refuses 'git log @ grep -Fxq x' 3
refuses 'git log @ grep -E -m1 x' 3
refuses 'git log @ grep --quiet x' 3
refuses 'git log @ grep --max-count=1 x' 3
refuses 'git log @ grep x >/dev/null' 3
refuses 'git log @ grep x 1>/dev/null' 3
refuses 'git log @ grep x &>/dev/null' 3
refuses 'git log @& grep -q x' 3
refuses 'git log @ LC_ALL=C grep -q x' 3
refuses 'git log @ command grep -q x' 3
refuses 'git log @ timeout 5 grep -q x' 3
refuses 'git log @ { head -1; }' 3
refuses 'git log @ /usr/bin/head -c 9' 3
refuses 'x="$(ls @ head -n 1)"' 3
refuses $'git log @\n    grep -q x' 3
refuses $'git log \\\n    @ head -1' 4
refuses $'git log @\n    # why\n    head -1' 3
refuses "git worktree list @ awk '/^worktree / {print \$2; exit}'" 3
refuses $'ls @ awk \'\n    /x/ {\n        print\n        exit\n    }\'' 3
refuses 'git log @ sed 1q' 3
refuses "git log @ sed -n '/x/{p;q}'" 3
refuses "git log @ sed '/x/q'" 3
refuses 'git log @ grep x @ cat >/dev/null' 3
refuses $'set +o pipefail\ngit log @ grep x @ cat >/dev/null' 4
refuses 'git log @ grep x @ cat &>/dev/null' 3
refuses 'git log @ grep x @ cat >/dev/null 2>&1' 3
[[ $out == *"grep -q x < <(command)"* ]] || fail "the message does not name the form to use: $out"

allows 'grep -q x <<<"$(git log)"'
allows 'grep -q x < <(git log)'
allows 'git log @ cat >out'
allows 'cat x >/dev/null'
allows 'git log @ grep x 2>/dev/null'
allows 'git log @ grep -c x'
allows 'git log @ grep -- -q'
allows 'git log @ sed -n 1p'
allows "git log @ sed 's/a/q/'"
allows "git log @ awk 'END { exit !NR }'"
allows "git log @ awk '{ print }'"
allows 'git log @ tail -1'
allows 'true @@ grep -q x file'
allows '# git log @ head -1'
allows 'grep -m1 x file'

rm "$tmp/case.sh"
git -C "$tmp" rm -q --cached case.sh
fixture hooks/pre-push bash 'git log @ head -1'
check
[[ $rc -eq 1 && $out == *"hooks/pre-push:3:"* ]] || fail "a bash hook was not read: $out"
fixture hooks/pre-push sh 'git log @ head -1'
check
[ "$rc" -eq 0 ] || fail "a POSIX sh script has no pipefail: $out"

fixture scripts/owned.sh bash 'git log @ head -1'
check
[ "$rc" -eq 1 ] || fail "the script was not read before the template listed it: $out"
echo scripts/owned.sh >"$tmp/scripts/template-files.txt"
check
[ "$rc" -eq 0 ] || fail "a template-owned script was judged here: $out"

echo "test-check-pipes: ok"
