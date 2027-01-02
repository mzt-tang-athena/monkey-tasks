#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
sample="$tmp/app/src/lib/vault/sample"
journeys="$tmp/.claude/skills/verify-monkey-tasks/journeys"
mkdir -p "$sample/default/Dock" "$sample/default/Tasks" "$sample/board/Dock" "$journeys"
touch "$sample/default/Dock/Call Mum.md" "$sample/default/Tasks/Twice.md" "$sample/board/Dock/Twice.md"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

check() {
    printf '#!/usr/bin/env bash\n%s\n' "$1" >"$journeys/android-case.sh"
    rc=0
    out="$(node "$here/check-journey-notes.mjs" "$tmp" 2>&1)" || rc=$?
}

refuses() {
    check "$2"
    [[ $rc -eq 1 && $out == *"$1"* ]] || fail "not refused with '$1' (exit $rc): $2: $out"
}

allows() {
    check "$1"
    [[ $rc -eq 0 ]] || fail "refused: $1: $out"
}

named='note=$(sample_note "Call Mum")'

allows "$named"
allows $'task="Call Mum"\nnote=$(sample_note "$task")'
allows "$named"$'\n"$drive" note "Dock/Made here.md"'
allows "$named"$'\nadb push x "$VAULT_DIR/Journal/Daily/$day.md"'
allows "$named"$'\n# reads Tasks/Call Mum.md'

refuses 'holds no note named "Call Dad"' 'note=$(sample_note "Call Dad")'
refuses 'holds no note named "Call Dad"' $'task="Call Dad"\nnote=$(sample_note "$task")'
refuses 'more than one sample note' 'note=$(sample_note "Twice")'
refuses 'needs a name written in this file' 'note=$(sample_note "$1")'
refuses 'needs a name written in this file' 'note=$(sample_note $task)'
refuses 'android-case.sh:3: "Call Mum" is a sample note' "$named"$'\n"$drive" note "Tasks/Call Mum.md"'
refuses 'android-case.sh:3: "Call Mum" is a sample note' $'task="Call Mum"\n"$drive" note "Tasks/$task.md" before'
refuses 'android-case.sh:4: "Call Mum" is a sample note' $'notes="$VAULT_DIR/Tasks"\nedited="Call Mum"\nadb shell "cat \'$notes/${edited}.md\'"'
refuses 'this check read nothing' 'echo'

echo "check-journey-notes: every case passed"
