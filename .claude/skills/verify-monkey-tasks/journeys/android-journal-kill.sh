#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

fail=0
package=dev.monkey.monkeytasks
if ! timeout 30 adb wait-for-device || ! day=$(adb shell date +%F); then
  echo "fail: $SERIAL did not answer, so nothing was checked" >&2
  exit 1
fi
day=${day%$'\r'}
note="Journal/Daily/$day.md"
stamp=$(date +%H%M%S)
failed="Failed line $stamp"
outside="Desktop line $stamp"
unsaved="Unsaved keys $stamp"
run=$("$drive" new-run)
work=$(mktemp -d)
echo "run: $run"
echo "day: $day"

had_note=0
if adb shell test -f "$VAULT_DIR/$note"; then
  adb exec-out cat "$VAULT_DIR/$note" >"$work/original.md"
  had_note=1
fi
restore_vault() {
  adb shell am force-stop "$package" >/dev/null 2>&1 || true
  if ((had_note == 1)); then
    adb push "$work/original.md" "$VAULT_DIR/$note" >/dev/null 2>&1 || true
  else
    adb shell "rm -f '$VAULT_DIR/$note'" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap restore_vault EXIT

adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null

report() {
  if "${@:2}"; then
    echo "ok: $1"
  else
    echo "fail: $1" >&2
    fail=1
  fi
}

note_count() {
  adb exec-out cat "$VAULT_DIR/$note" | tr -d '\r' | grep -cxF -- "- $1"
}

lands_once() {
  local deadline=$((SECONDS + 60))
  until [[ $(note_count "$1") == 1 ]]; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
  sleep 5
  [[ $(note_count "$1") == 1 ]]
}

never_saved() {
  [[ $(note_count "$1") == 0 ]]
}

type_line() {
  "$drive" tap "Tap to write" >/dev/null
  "$drive" keyboard up 30 >/dev/null || return 1
  adb shell input text "${1// /%s}"
  sleep 1
}

open_journal() {
  "$drive" tap "Journal" >/dev/null
  "$drive" wait "Tap to write" 30 >/dev/null
}

"$drive" restart >/dev/null 2>&1
adb shell mkdir -p "$VAULT_DIR/Journal/Daily"
printf '8:05\n- Woke up early\n' >"$work/start.md"
adb push "$work/start.md" "$VAULT_DIR/$note" >/dev/null 2>&1
"$drive" restart >/dev/null 2>&1
open_journal || { echo "the page did not open" >&2; exit 1; }
"$drive" wait "Woke up early" 20 >/dev/null || { echo "the page did not read the note" >&2; exit 1; }

type_line "$failed" || { echo "the line did not open" >&2; exit 1; }
printf '8:05\n- Woke up early\n\n8:30\n- %s\n' "$outside" >"$work/outside.md"
adb push "$work/outside.md" "$VAULT_DIR/$note" >/dev/null 2>&1
"$drive" key BACK >/dev/null
report "the save stops on the other app's write" \
  "$drive" wait "~Your note changed in another app." 20 >/dev/null
"$drive" shot "01-failed" >/dev/null
"$drive" tap "dismiss the failure" >/dev/null
"$drive" gone "~Your note changed in another app." 20 >/dev/null
"$drive" note "$note" 01-before-the-stop >/dev/null
report "the failed line waits, unsaved" never_saved "$failed"

"$drive" restart >/dev/null 2>&1
report "the failed line lands once with the Journal tab unopened" lands_once "$failed"
report "the other app's line stays" lands_once "$outside"
"$drive" note "$note" 02-after-the-stop >/dev/null
open_journal
report "the page shows the line" "$drive" wait "$failed" 20 >/dev/null
"$drive" shot "02-reopened" >/dev/null

type_line "$unsaved" || { echo "the second line did not open" >&2; exit 1; }
"$drive" shot "03-typed" >/dev/null
adb shell am force-stop "$package"
"$drive" note "$note" 03-killed-while-typing >/dev/null
report "the typed keys had not saved" never_saved "$unsaved"
"$drive" restart >/dev/null 2>&1
report "the typed keys land once" lands_once "$unsaved"
report "the first line is still there once" lands_once "$failed"
"$drive" note "$note" 04-after-the-kill

"$drive" restart >/dev/null 2>&1
sleep 5
report "one more start adds nothing" lands_once "$unsaved"
cmp -s <(adb exec-out cat "$VAULT_DIR/$note") "$run/note-04-after-the-kill.md"
report "the note is the same byte for byte" test "$?" = 0
"$drive" log >/dev/null 2>&1 || true

if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: a failed line and unsaved keys outlive a force-stop"
echo "evidence: $run"
