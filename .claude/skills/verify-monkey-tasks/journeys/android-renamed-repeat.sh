#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")/../scripts" && pwd)"
drive="$here/android-drive.sh"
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
today=$(adb shell date +%F | tr -d '\r')
next_week=$(adb shell date -d "@$(($(adb shell date +%s | tr -d '\r') + 604800))" +%F | tr -d '\r')
plain="Probe Plain $tag"
edited="Probe Edited $tag"
reused="Probe Reused $tag"
renamed="Renamed$tag"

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
note_text() { adb shell "cat '$tasks/$1.md'" 2>/dev/null | tr -d '\r'; }
within() {
  local deadline=$((SECONDS + $1))
  until "${@:2}"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}
has_line() { note_text "$1" | grep -q "$2"; }
lacks_line() { ! has_line "$1" "$2"; }
in_order() { sort | paste -sd, -; }
notes_are() {
  [[ "$(adb shell "ls '$tasks'" | tr -d '\r' | grep -F "$1" | in_order)" == "$(tr , '\n' <<<"$2" | in_order)" ]]
}
shown() { "$drive" wait "~$1" 20 >/dev/null 2>&1; }
not_shown() { ! "$drive" has "~$1" >/dev/null 2>&1; }
open_row() {
  "$drive" scroll-to "task-row:$1" >/dev/null 2>&1 || "$drive" wait "task-row:$1" 5 >/dev/null
  "$drive" tap "task-row:$1" >/dev/null && "$drive" wait "Task name" 20 >/dev/null
}
open_done_row() {
  "$drive" restart >/dev/null
  "$drive" tap Main >/dev/null
  sleep 2
  if ! "$drive" has "task-row:$1"; then
    "$drive" scroll-to "~COMPLETED" down >/dev/null
    "$drive" tap "~COMPLETED" >/dev/null
  fi
  "$drive" scroll-to "task-row:$1" down >/dev/null
  "$drive" tap "task-row:$1" >/dev/null && "$drive" wait "Task name" 20 >/dev/null
}
write_note() {
  local file="$run/seed-$1.md"
  printf -- '---\nkind: "[[tasks]]"\ncreated: %s\ndue: %s\nrecurrence: FREQ=WEEKLY\n---\nProbe body.\n' "${2:-2026-11-25}" "$today" >"$file"
  adb push "$file" "$tasks/$1.md" >/dev/null
}
type_name() {
  "$drive" tap "Task name" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  adb shell input keycombination CTRL_LEFT A
  adb shell input text "$1"
  sleep 1
}

adb shell "mkdir -p '$tasks'; rm -f '$tasks'/Probe*"
write_note "$plain"
write_note "$edited"
write_note "$reused"
"$drive" restart >/dev/null
"$drive" tap Today >/dev/null

for name in "$plain" "$edited" "$reused"; do
  open_row "$name" || stop "the app shows no row for $name"
  "$drive" tap "mark done" >/dev/null
  report "$name: the tick makes one next note" within 20 notes_are "$name" "$name $next_week.md,$name.md"
  report "$name: the task is done" within 20 has_line "$name" "^completed:"
  "$drive" gone "Task name" 20 >/dev/null 2>&1
done
printf 'A line from another app.\n' >"$run/line.txt"
adb push "$run/line.txt" "/sdcard/verify-line.txt" >/dev/null
adb shell "cat /sdcard/verify-line.txt >>'$tasks/$edited $next_week.md'; rm /sdcard/verify-line.txt"

open_done_row "$plain" || stop "Completed shows no row for $plain"
type_name "$renamed"
"$drive" tap "mark not done" >/dev/null
report "a rename and an untick after a restart: the task opens" within 20 lacks_line "$plain" "^completed:"
report "a rename and an untick after a restart: the new name is its title" within 20 has_line "$plain" "^title: $renamed"
report "a rename and an untick after a restart: one note is left" within 20 notes_are "$plain" "$plain.md"
report "a rename and an untick after a restart: the app claims no edit" not_shown "next occurrence"
"$drive" shot renamed >/dev/null

open_done_row "$edited" || stop "Completed shows no row for $edited"
"$drive" tap "mark not done" >/dev/null
report "an edited next note: the app says so" shown "was edited"
report "an edited next note: both notes stay" notes_are "$edited" "$edited $next_week.md,$edited.md"
report "an edited next note: its line stays" has_line "$edited $next_week" "A line from another app."
"$drive" shot edited >/dev/null

write_note "$reused" "$(adb shell date +%FT%T | tr -d '\r')"
"$drive" restart >/dev/null
"$drive" tap Today >/dev/null
open_row "$reused" || stop "Today shows no row for the new $reused"
"$drive" tap "mark done" >/dev/null
report "a new task under a used name: its tick makes its own next note" within 20 \
  notes_are "$reused" "$reused $next_week 2.md,$reused $next_week.md,$reused.md"
open_done_row "$reused" || stop "Completed shows no row for $reused"
"$drive" tap "mark not done" >/dev/null
report "a new task under a used name: the untick takes only that note" within 20 \
  notes_are "$reused" "$reused $next_week.md,$reused.md"
report "a new task under a used name: the app claims no edit" not_shown "next occurrence"
"$drive" shot reused >/dev/null

adb shell "rm -f '$tasks'/Probe*"
"$drive" log >/dev/null 2>&1
echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: a renamed repeat keeps one open note, and an edited or unrelated one stays"
