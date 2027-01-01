#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"

fields="reference list task_note full_note new_task capture_reference inbox_note evergreen command journal_line stock"
texts="composed cleared_by_user cleared_by_save cleared_by_another_device"
checks=${*:-$fields $texts}
late_ms=${LATE_MS:-1000}
turns=${TURNS:-1}
keyboard=dev.monkey.latekeyboard
stock=com.google.android.settings.intelligence
target="$VAULT_DIR/Dock/first-letters.md"
note="$VAULT_DIR/Inbox/first-letters.md"
daily="$VAULT_DIR/Journal/Daily/$(adb shell date +%F | tr -d '\r').md"
adb shell "test ! -f '$daily' || cp '$daily' /data/local/tmp/first-letters-daily"
own_keyboard=$(adb shell settings get secure default_input_method | tr -d '\r')

"$here/../scripts/android-late-keyboard.sh" "$run/late-keyboard.apk" >/dev/null || exit 1
adb install -r "$run/late-keyboard.apk" >/dev/null || { echo "fail: the late keyboard did not install" >&2; exit 1; }
leave() {
  adb shell ime set "$own_keyboard" >/dev/null
  adb uninstall "$keyboard" >/dev/null
  adb shell am force-stop "$package"
  forget_typing
  adb shell "rm -f '$target' '$note' '$daily'; find '$VAULT_DIR' -name 'First letters sent*' -delete
    test ! -f /data/local/tmp/first-letters-daily || mv /data/local/tmp/first-letters-daily '$daily'"
}
forget_typing() {
  adb shell "rm -f /data/data/$package/files/monkey-tasks-draft-* /data/data/$package/files/monkey-tasks-journal-line-*"
}
trap leave EXIT

order() { grep -q 'result=1' < <(adb shell am broadcast -a "$keyboard.$1" "${@:2}"); }
within() {
  local deadline=$((SECONDS + $1))
  until "${@:2}"; do ((SECONDS < deadline)) || return 1; sleep 0.2; done
}
keyboard_listed() { grep -qxF "$keyboard/.LateKeyboard" < <(adb shell ime list -a -s | tr -d '\r'); }
connections() { adb logcat -d -v raw -s LateKeyboard; }
connected() { grep -qE "^start handled, $1 type [1-9]" < <(connections); }
starts() { connections | grep -c "^start $1"; }
all_starts_handled() { [[ $(starts asked) == "$(starts handled)" ]]; }
field_text() { "$drive" peek >/dev/null; node "$UI" "$UIXML" focused; }
field_holds() { [[ $(field_text) == "$1" ]]; }

put_task() {
  adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-10-20\ntitle: First letters\ndue: %s\n---\n$1' \$(date +%F) > '$target'"
}
put_note() {
  adb shell "printf -- '---\nkind: \"[[resources]]\"\ncreated: 2026-10-20T03:04\n---\n$1' > '$note'"
}
start_fresh() {
  adb shell am force-stop "$package"
  forget_typing
  put_task "${1:-}"
  start_app
  "$drive" wait "~task-row:" 60 >/dev/null
}
tap() { "$drive" tap "$1" >/dev/null; }
open_task() {
  "$drive" scroll-to "task-row:First letters" >/dev/null && tap "task-row:First letters" &&
    "$drive" wait "Task name" 20 >/dev/null
}
pick_a_list() {
  local step
  for step in 1 2 3 4; do
    shows "link a reference" && return 0
    tap "~target list:" || return 1
  done
  shows "link a reference"
}
reach() {
  case $1 in
    reference | list | task_note) start_fresh && open_task ;;
    full_note) start_fresh '\nwalk\n' && open_task ;;
    capture_reference) start_fresh && tap "add task" && pick_a_list ;;
    inbox_note) start_fresh && tap "Inbox Notes" ;;
    evergreen) start_fresh && tap Planner && tap Week ;;
    journal_line) start_fresh && tap Journal && "$drive" wait "Tap to write" 20 >/dev/null ;;
    stock) adb shell am force-stop "$stock" ;;
    *) start_fresh ;;
  esac
}
open() {
  case $1 in
    reference | capture_reference) tap "link a reference" ;;
    list) tap "~change list" ;;
    task_note) tap "add note" ;;
    full_note) tap "edit note" ;;
    new_task) tap "add task" ;;
    inbox_note) tap "add note" ;;
    evergreen) tap "new evergreen" ;;
    command) "$drive" swipe add-button 0 120 200 >/dev/null ;;
    journal_line) tap "Tap to write" ;;
    stock) adb shell am start -a android.settings.APP_SEARCH_SETTINGS >/dev/null ;;
  esac
}
opens() { adb logcat -c && open "$1" && within 30 connected "$package" && sleep 1; }
composed() {
  reach new_task && opens new_task || return 1
  order COMPOSE --es text teh && order CORRECT --es text "'the '" && order COMPOSE --es text dog &&
    within 5 field_holds "the dog"
}
cleared_by_user() {
  reach new_task && opens new_task || return 1
  order TYPE --es text walk && within 5 field_holds walk || return 1
  order ERASE --ei letters 4 && sleep 1 && order TYPE --es text run && within 5 field_holds run
}
cleared_by_save() {
  reach new_task && opens new_task || return 1
  order COMPOSE --es text "'First letters sent'" && within 5 field_holds "First letters sent" || return 1
  tap "send task" && "$drive" gone "send task" 20 >/dev/null || return 1
  opens new_task && order TYPE --es text run && within 5 field_holds run
}
cleared_by_another_device() {
  put_note walk
  start_fresh && tap "Inbox Notes" && "$drive" scroll-to "note-card:first-letters.md" >/dev/null &&
    tap "note-card:first-letters.md" && "$drive" wait "note body" 25 >/dev/null || return 1
  adb logcat -c
  tap "note body" && within 30 connected "$package" && sleep 1 || return 1
  order TYPE --es text er && within 5 field_holds walker || return 1
  put_note ""
  tap "save note" && "$drive" wait "This note changed" 20 >/dev/null || return 1
  tap "reload the note, discarding the draft" && "$drive" gone walker 20 >/dev/null || return 1
  tap "note body" && "$drive" keyboard up 30 >/dev/null && sleep 1 && within 30 all_starts_handled || return 1
  order TYPE --es text run && within 5 field_holds run
}

keeps_text() {
  local case=$1 late=$2 turn=$3
  order LATE --ei ms "$late" && "$case"
  report "$case, keyboard $late ms late, turn $turn: the field holds the right text" test $? = 0
  "$drive" shot "$case-$late-$turn" >/dev/null
  echo "  field: $(field_text | tr '\n' '|' | cut -c1-60)"
}
waited_ms() { sed -nE "/^start handled, $1 type [1-9]/{s/.* after ([0-9]+) ms.*/\1/p;q;}"; }
restarts() { grep -c "^restart handled, $1 type" || true; }
takes_letters() {
  local field=$1 late=$2 turn=$3 app=$package name text=walk heard waited
  [[ $field != stock ]] || app=$stock
  [[ $field != full_note ]] || text=walkwalk
  name="$field, keyboard $late ms late, turn $turn"
  if ! { order LATE --ei ms 0 && reach "$field" && order LATE --ei ms "$late"; }; then
    report "$name: the way to the field" false
    return
  fi
  adb logcat -c
  if ! { open "$field" && within 30 connected "$app"; }; then
    report "$name: the field opens and the keyboard connects" false
    return
  fi
  sleep 1
  "$drive" keyboard up 5 >/dev/null
  report "$name: the keyboard shows" test $? = 0
  order TYPE --es text walk
  within 5 field_holds "$text"
  report "$name: the field holds the letters" test $? = 0
  "$drive" shot "$field-$late-$turn" >/dev/null
  heard=$(connections)
  waited=$(waited_ms "$app" <<<"$heard")
  report "$name: the keyboard started ${waited:-?} ms after it was asked" test "${waited:-0}" -ge "$late"
  report "$name: nothing restarted the keyboard" test "$(restarts "$app" <<<"$heard")" = 0
  sed 's/^/  /' <<<"$heard"
}

if ! within 30 keyboard_listed; then
  echo "fail: Android did not list the late keyboard in 30 s" >&2
  exit 1
fi
adb shell "ime enable $keyboard/.LateKeyboard && ime set $keyboard/.LateKeyboard" >/dev/null ||
  { echo "fail: Android did not switch to the late keyboard" >&2; exit 1; }
if ! within 30 order LATE --ei ms 0; then
  echo "fail: the late keyboard did not start" >&2
  exit 1
fi
for check in $checks; do
  for ((turn = 1; turn <= turns; turn++)); do
    way=takes_letters
    [[ " $texts " != *" $check "* ]] || way=keeps_text
    "$way" "$check" 0 "$turn"
    "$way" "$check" "$late_ms" "$turn"
  done
done

echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: a field that opens with the keyboard takes every letter"
