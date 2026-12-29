#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")/../scripts" && pwd)"
drive="$here/android-drive.sh"
press="$here/android-press.sh"
source "$here/android-env.sh"

tasks="$VAULT_DIR/Tasks"
fail=0
if ! timeout 30 adb wait-for-device; then
  echo "fail: $SERIAL did not answer, so nothing was checked" >&2
  exit 1
fi
run=$("$drive" new-run)
echo "run: $run"
tag=$(adb shell date +%H%M | tr -d '\r')
repeat="Probe Repeat $tag"
quest="Probe Quest $tag"
typed="Renamed$tag"

report() {
  if "${@:2}"; then
    echo "ok: $1"
  else
    echo "fail: $1" >&2
    fail=1
  fi
}
stop() {
  echo "fail: $1" >&2
  echo "evidence: $run" >&2
  exit 1
}
device_date() { adb shell date -d "@$1" +%Y-%m-%dT%H:%M | tr -d '\r'; }
note_text() { adb shell "cat '$tasks/$1.md'" 2>/dev/null | tr -d '\r'; }
file_has() {
  local deadline=$((SECONDS + 20))
  until note_text "$1" | grep -q "$2"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}
file_lacks() { ! note_text "$1" | grep -q "$2"; }
notes_of() { adb shell "ls '$tasks'" | tr -d '\r' | grep -F "$1"; }
open_notes_of() {
  local name count=0
  while IFS= read -r name; do
    file_lacks "${name%.md}" "^completed:" && count=$((count + 1))
  done < <(notes_of "$1")
  echo "$count"
}
one_open_note() { [[ $(open_notes_of "$1") == 1 ]]; }
shown() { "$drive" wait "~$1" 25 >/dev/null 2>&1; }
banner_goes() {
  local deadline=$((SECONDS + 20))
  while "$drive" has "~Not saved." >/dev/null 2>&1; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
}
in_tray() { adb shell dumpsys notification --noredact | grep -q "NotificationRecord(.*${1// /%2520}.md:"; }
rings() {
  local deadline=$((SECONDS + 240))
  until in_tray "$1"; do
    ((SECONDS < deadline)) || return 1
    sleep 2
  done
}
scroll_to_row_or_list_end() {
  "$drive" scroll-to "task-row:$1" >/dev/null 2>&1 || "$drive" wait "task-row:$1" 5 >/dev/null
}
open_task() {
  scroll_to_row_or_list_end "$1" && "$drive" tap "task-row:$1" >/dev/null &&
    "$drive" wait "Task name" 20 >/dev/null
}
press_done() {
  "$press" "$1" Done "$2" || return 1
  adb shell cmd statusbar collapse
  sleep 2
}
tap_circle() {
  local label="mark not done"
  "$drive" has "mark done" >/dev/null 2>&1 && label="mark done"
  "$drive" tap "$label"
}

read_tomorrow() {
  tomorrow=$(phone_tomorrow)
  [[ $tomorrow =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]] ||
    stop "the phone gave no date for tomorrow, only '$tomorrow'"
}
pick_tomorrow() {
  local picked="" asked
  read_tomorrow
  until [[ $picked == "$tomorrow" ]]; do
    picked=$tomorrow
    "$drive" tap "Tomorrow" >/dev/null || return 1
    shown "Not saved."
    asked=$?
    read_tomorrow
  done
  return "$asked"
}

wait_out_midnight 900 || stop "the time left before midnight is unknown"
due=$(device_date $(($(adb shell date +%s | tr -d '\r') + 120)))
write_note() {
  local file="$run/seed-$1.md"
  printf -- '---\nkind: "[[%s]]"\ncreated: 2026-11-25\ntitle: %s\ndue: %s\nrecurrence: FREQ=WEEKLY\nreminders:\n  - %s\n---\nProbe body.\n' "$2" "$1" "$due" "$due" >"$file"
  adb push "$file" "$tasks/$1.md" >/dev/null
}
adb shell "mkdir -p '$tasks'; rm -f '$tasks'/Probe*"
write_note "$repeat" tasks
write_note "$quest" quests
"$drive" restart >/dev/null
"$drive" tap Today >/dev/null

open_task "$repeat" || stop "the app shows no row for $repeat"
echo "waiting for the reminders, due $due"
rings "$repeat" || stop "$repeat never rang"
rings "$quest" || stop "$quest never rang"

press_done "$repeat" repeat || stop "Done was not in the shade"
report "Done under an open sheet: the repeating task is done" file_has "$repeat" "^completed:"
report "Done under an open sheet: one next note is open" one_open_note "$repeat"
pressed=$(note_text "$repeat")
"$drive" tap "Task name" >/dev/null
"$drive" keyboard up 30 >/dev/null
adb shell input keycombination CTRL_LEFT A
adb shell input text "$typed"
sleep 1
tap_circle
report "a name, then the circle: the sheet asks" shown "Not saved."
report "a name, then the circle: the note is as Done left it" test "$(note_text "$repeat")" = "$pressed"
report "a name, then the circle: one note is open" one_open_note "$repeat"
"$drive" shot name-asks >/dev/null
"$drive" tap "retry save" >/dev/null
report "Retry: the name saves" file_has "$repeat" "^title: $typed"
report "Retry: the task stays done" file_has "$repeat" "^completed:"
report "Retry: one note is open" one_open_note "$repeat"
report "Retry: the banner goes" banner_goes
"$drive" shot name-saved >/dev/null
"$drive" key BACK
"$drive" keyboard down 10 >/dev/null 2>&1
if "$drive" has "close the task" >/dev/null 2>&1; then "$drive" tap "close the task" >/dev/null; fi

open_task "$quest" || stop "the app shows no row for $quest"
press_done "$quest" quest || stop "Done was not in the shade for the quest"
report "Done under an open sheet: the quest is done" file_has "$quest" "^completed:"
pressed=$(note_text "$quest")
"$drive" tap "change due date" >/dev/null
report "a date: the sheet asks" pick_tomorrow
report "a date: the note is as Done left it" test "$(note_text "$quest")" = "$pressed"
"$drive" shot date-asks >/dev/null
"$drive" tap "done with the date" >/dev/null
"$drive" tap "retry save" >/dev/null
report "Retry: the date goes onto the done quest" file_has "$quest" "^due: $tomorrow"
report "Retry: the quest stays done" file_has "$quest" "^completed:"
report "Retry: the next quest note is the one open note" one_open_note "$quest"

"$drive" log >/dev/null 2>&1
echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: a press on the reminder holds under an open sheet"
