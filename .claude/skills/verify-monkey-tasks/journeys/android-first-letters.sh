#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"

fields=${*:-reference list task_note new_task capture_reference inbox_note evergreen command stock}
late_ms=${LATE_MS:-1000}
turns=${TURNS:-1}
keyboard=dev.monkey.latekeyboard
stock=com.google.android.settings.intelligence
target="$VAULT_DIR/Dock/first-letters.md"
own_keyboard=$(adb shell settings get secure default_input_method | tr -d '\r')

"$here/../scripts/android-late-keyboard.sh" "$run/late-keyboard.apk" >/dev/null || exit 1
adb install -r "$run/late-keyboard.apk" >/dev/null || { echo "fail: the late keyboard did not install" >&2; exit 1; }
leave() {
  adb shell ime set "$own_keyboard" >/dev/null
  adb uninstall "$keyboard" >/dev/null
  adb shell am force-stop "$package"
  adb shell "rm -f '$target' /data/data/$package/files/monkey-tasks-draft-*"
}
trap leave EXIT
adb shell "ime enable $keyboard/.LateKeyboard; ime set $keyboard/.LateKeyboard" >/dev/null

order() { adb shell am broadcast -a "$keyboard.$1" "${@:2}" | grep -q 'result=1'; }
within() {
  local deadline=$((SECONDS + $1))
  until "${@:2}"; do ((SECONDS < deadline)) || return 1; sleep 0.2; done
}
connections() { adb logcat -d -v raw -s LateKeyboard; }
connected() { connections | grep -qE '^start handled, .* type [1-9]'; }
field_text() { "$drive" peek >/dev/null; node "$UI" "$UIXML" focused; }
field_holds() { [[ $(field_text) == "$1" ]]; }

start_fresh() {
  adb shell am force-stop "$package"
  adb shell "rm -f /data/data/$package/files/monkey-tasks-draft-*"
  adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-10-20\ntitle: First letters\ndue: %s\n---\n' \$(date +%F) > '$target'"
  start_app
  "$drive" wait "~task-row:" 60 >/dev/null
}
tap() { "$drive" tap "$1" >/dev/null; }
open_task() {
  "$drive" scroll-to "task-row:First letters" >/dev/null && tap "task-row:First letters" &&
    "$drive" wait "Task name" 20 >/dev/null
}
reach() {
  case $1 in
    reference | list | task_note) start_fresh && open_task ;;
    capture_reference) start_fresh && tap "add task" && tap "~target list:" ;;
    inbox_note) start_fresh && tap "Inbox Notes" ;;
    evergreen) start_fresh && tap Planner && tap Week ;;
    stock) adb shell am force-stop "$stock" ;;
    *) start_fresh ;;
  esac
}
open() {
  case $1 in
    reference | capture_reference) tap "link a reference" ;;
    list) tap "~change list" ;;
    task_note) tap "add note" ;;
    new_task) tap "add task" ;;
    inbox_note) tap "add note" ;;
    evergreen) tap "new evergreen" ;;
    command) "$drive" swipe add-button 0 120 200 >/dev/null ;;
    stock) adb shell am start -a android.settings.APP_SEARCH_SETTINGS >/dev/null ;;
  esac
}
takes_letters() {
  local field=$1 late=$2 turn=$3 name
  name="$field, keyboard $late ms late, turn $turn"
  if ! { order LATE --ei ms 0 && reach "$field" && order LATE --ei ms "$late"; }; then
    report "$name: the way to the field" false
    return
  fi
  adb logcat -c
  open "$field" && within 30 connected
  report "$name: the field opens and the keyboard connects" test $? = 0
  sleep 1
  order TYPE --es text walk
  within 5 field_holds walk
  report "$name: the field holds the letters" test $? = 0
  "$drive" shot "$field-$late-$turn" >/dev/null
  connections | sed 's/^/  /'
}

if ! within 30 order LATE --ei ms 0; then
  echo "fail: the late keyboard did not start" >&2
  exit 1
fi
for field in $fields; do
  for ((turn = 1; turn <= turns; turn++)); do
    takes_letters "$field" 0 "$turn"
    takes_letters "$field" "$late_ms" "$turn"
  done
done

echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: a field that opens with the keyboard takes every letter"
