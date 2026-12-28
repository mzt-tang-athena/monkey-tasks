#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

kills=${1:-10}
fields=${2:-capture note task_name task_note}
package=dev.monkey.monkeytasks
fail=0
if ! timeout 30 adb wait-for-device; then
  echo "fail: $SERIAL did not answer, so nothing was checked" >&2
  exit 1
fi
run=$("$drive" new-run)
echo "run: $run"
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null

report() {
  if "${@:2}"; then
    echo "ok: $1"
  else
    echo "fail: $1" >&2
    fail=1
  fi
}

start_app() { adb shell monkey -p "$package" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }

shows() { "$drive" has "$1" >/dev/null 2>&1; }
task_open() { shows "close the task" || shows "done with the note"; }
sheet_open() { shows "send task" || shows "save note" || task_open; }
start_empty() {
  adb shell am force-stop "$package"
  sleep 1
  start_app
  local deadline=$((SECONDS + 90))
  until sheet_open || shows "add task" || shows "add note"; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
  if sheet_open; then
    adb shell input keycombination CTRL_LEFT A
    adb shell input keyevent DEL
    "$drive" key BACK
    "$drive" keyboard down 10 >/dev/null 2>&1
    sheet_open && "$drive" key BACK
    sleep 1
  fi
}

open_capture() {
  "$drive" tap Lists >/dev/null && "$drive" tap "add task" >/dev/null && "$drive" keyboard up 30 >/dev/null
}
open_note() {
  "$drive" tap "Inbox Notes" >/dev/null && "$drive" tap "add note" >/dev/null && "$drive" keyboard up 30 >/dev/null
}
put_task() {
  adb shell "mkdir -p '$VAULT_DIR/Dock' && printf -- '---\nkind: \"[[tasks]]\"\ncreated: %s\ndue: %s\n---\n' '$(adb shell date +%FT%T | tr -d '\r')' '$(adb shell date +%F | tr -d '\r')' > '$VAULT_DIR/Dock/$1.md'"
}
open_task() {
  target="target$(date +%H%M%S)"
  put_task "$target"
  force_stop >/dev/null
  "$drive" wait "~task-row:" 60 >/dev/null && "$drive" scroll-to "task-row:$target" >/dev/null &&
    "$drive" tap "task-row:$target" >/dev/null && "$drive" wait "Task name" 20 >/dev/null
}
open_task_name() {
  open_task && "$drive" tap "Task name" >/dev/null && "$drive" keyboard up 30 >/dev/null &&
    adb shell input keycombination CTRL_LEFT A
}
open_task_note() {
  open_task && "$drive" tap "add note" >/dev/null && "$drive" keyboard up 30 >/dev/null
}
send_task_name() {
  "$drive" key BACK
  "$drive" keyboard down 10 >/dev/null 2>&1
  if task_open; then "$drive" key BACK; fi
}
send_task_note() { "$drive" tap "done with the note" >/dev/null; }
send_capture() { "$drive" tap "send task" >/dev/null; }
send_note() { "$drive" tap "save note" >/dev/null; }

change_font_size() { adb shell settings put system font_scale 1.15; }
kill_in_background() {
  "$drive" key HOME >/dev/null
  sleep 2
  adb shell am kill "$package"
  sleep 2
  [[ -z $(adb shell pidof "$package") ]] || echo "the app is still running" >&2
  start_app
}
force_stop() {
  adb shell am force-stop "$package"
  start_app
}

saved() { adb shell "grep -rlF '$1' '$VAULT_DIR'; ls -R '$VAULT_DIR' | grep -F '$1'" 2>/dev/null | grep -c .; }
never_saved() { [[ $(saved "$1") == 0 ]]; }
is_saved() {
  local deadline=$((SECONDS + 20))
  until (($(saved "$1") > 0)); do ((SECONDS < deadline)) || return 1; sleep 1; done
}
draft_gone() {
  local deadline=$((SECONDS + 10))
  while adb shell "ls /data/data/$package/files" | grep -q "^monkey-tasks-draft-"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.2
  done
}
shown() { "$drive" wait "~$1" 25 >/dev/null 2>&1; }
sheet_closed() {
  "$drive" wait "add task" 45 >/dev/null 2>&1 || return 1
  sleep 3
  ! sheet_open
}

for field in $fields; do
  for change in change_font_size kill_in_background force_stop; do
    adb shell settings put system font_scale 1.0
    start_empty
    word="draft$field$(date +%H%M%S)"
    if ! "open_$field"; then
      report "$field opens" false
      continue
    fi
    adb shell input text "$word"
    sleep 1
    "$change" >/dev/null
    sleep 5
    report "$field after $change: the text is on screen" shown "$word"
    "$drive" shot "$field-$change" >/dev/null
    report "$field after $change: no note was written" never_saved "$word"
    if shows "~$word" && "send_$field"; then
      report "$field after $change: a tap saves it" is_saved "$word"
      report "$field after $change: the draft goes once it is saved" draft_gone
      force_stop
      report "$field after $change: the next start opens no sheet" sheet_closed
    fi
  done
done
adb shell settings put system font_scale 1.0

for field in capture note; do
  start_empty
  word="midsave$field$(date +%H%M%S)"
  "open_$field" || { report "$field opens" false; continue; }
  adb shell input text "$word"
  sleep 1
  "send_$field"
  force_stop >/dev/null
  sleep 5
  on_screen=no
  sheet_open && shows "~$word" && on_screen=yes
  echo "$field killed as it saves: $(saved "$word") matches in the vault, sheet with the text: $on_screen"
  report "$field killed as it saves: the text is not lost" test "$on_screen$(saved "$word")" != no0
done

start_empty
word="fromtoday$(date +%H%M%S)"
"$drive" tap Lists >/dev/null
"$drive" tap Today >/dev/null
"$drive" tap "add task" >/dev/null && "$drive" keyboard up 30 >/dev/null
adb shell input text "$word"
sleep 1
"$drive" key BACK
"$drive" keyboard down 10 >/dev/null 2>&1
sheet_open && "$drive" key BACK
sleep 1
"$drive" tap Main >/dev/null
sleep 1
"$drive" tap "add task" >/dev/null
sleep 2
report "typed on Today, added on Main: the pill says Today" shows "target list: Today"
"$drive" shot today-from-main >/dev/null
send_capture
report "typed on Today, added on Main: it saves" is_saved "$word"
due_today() {
  local deadline=$((SECONDS + 10)) today
  today=$(adb shell date +%F | tr -d '\r')
  until adb shell "cat '$VAULT_DIR'/*/$word.md" | grep -q "^due: $today"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}
report "typed on Today, added on Main: it is due today" due_today
logged() { adb logcat -d -s ReactNativeJS | grep -F "$word"; }
unlogged() { ! logged; }
report "the app logged nothing the user typed" unlogged

start_empty
word="behindalink$(date +%H%M%S)"
open_note
adb shell input text "$word"
sleep 1
adb shell am force-stop "$package"
adb shell am start -W -a android.intent.action.VIEW -d "monkeytasks:///settings" "$package" >/dev/null 2>&1
"$drive" wait "Settings" 45 >/dev/null 2>&1
sleep 2
link_won() { shows "Settings" && ! sheet_open; }
report "a link wins over a waiting note" link_won
"$drive" shot link-start >/dev/null
force_stop
report "the note waits for the next plain start" shown "$word"

adb shell settings put system font_scale 1.0
start_empty
word="lost$(date +%H%M%S)"
open_task_name
adb shell input text "$word"
sleep 1
adb shell am force-stop "$package"
adb shell rm "$VAULT_DIR/Dock/$target.md"
start_app
report "a task deleted elsewhere: the toast offers its text" shown "$word"
"$drive" shot task-gone >/dev/null
"$drive" tap "copy the unsaved text" >/dev/null
report "a task deleted elsewhere: a copy ends the draft" draft_gone
report "a task deleted elsewhere: no note was written" never_saved "$word"

start_empty
word="ticked$(date +%H%M%S)"
open_task_name
adb shell input text "$word"
sleep 1
"$drive" tap "mark done" >/dev/null
report "a tick saves the name typed before it" is_saved "$word"
done_with_name() {
  local deadline=$((SECONDS + 10))
  until adb shell "cat '$VAULT_DIR/Dock/$word.md'" | grep -q "^completed:"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}
report "a tick lands on the renamed task" done_with_name

elsewhere=2030-01-02
from_another_device() {
  adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-10-20\ndue: $elsewhere\n---\n%s\n' '$1' > '$VAULT_DIR/Dock/$target.md'"
}
file_has() {
  local deadline=$((SECONDS + 15))
  until adb shell "cat '$VAULT_DIR/Dock/$1.md'" 2>/dev/null | tr -d '\r' | grep -q "$2"; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}

start_empty
word="keepstick$(date +%H%M%S)"
open_task_name
from_another_device ""
adb shell input text "$word"
sleep 1
"$drive" tap "mark done" >/dev/null
report "a due date from another device, then a tick: the name saves" is_saved "$word"
report "a due date from another device, then a tick: it is done" file_has "$word" "^completed:"
report "a due date from another device, then a tick: the date stays" file_has "$word" "^due: $elsewhere"

start_empty
word="keepssave$(date +%H%M%S)"
open_task_name
from_another_device ""
adb shell input text "$word"
sleep 1
send_task_name
report "a due date from another device, then a save: the name saves" is_saved "$word"
report "a due date from another device, then a save: the date stays" file_has "$word" "^due: $elsewhere"

start_empty
word="keepsmine$(date +%H%M%S)"
open_task_note
from_another_device "Their note."
adb shell input text "$word"
sleep 1
"$drive" tap "done with the note" >/dev/null
report "a note and a date from another device: the save shows mine" shown "Mine: $word"
report "a note and a date from another device: the save shows theirs" shown "Theirs: Their note."
report "a note and a date from another device: their note stays" file_has "$target" "Their note."
"$drive" shot clash-asks >/dev/null
"$drive" tap "~keep mine" >/dev/null
report "a note and a date from another device: Keep mine writes the note" file_has "$target" "$word"
report "a note and a date from another device: Keep mine keeps the date" file_has "$target" "^due: $elsewhere"

start_empty
word="takestheirs$(date +%H%M%S)"
open_task_note
from_another_device "Their note."
adb shell input text "$word"
sleep 1
"$drive" tap "done with the note" >/dev/null
report "Use theirs: the save asks" shown "Theirs: Their note."
"$drive" tap "~use theirs" >/dev/null
report "Use theirs: the draft goes" draft_gone
report "Use theirs: their note stays" file_has "$target" "Their note."
force_stop
report "Use theirs: the next start opens no sheet" sheet_closed
report "Use theirs: the typed text is nowhere in the vault" never_saved "$word"

keys=abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvwxyz
kept=0
whole=0
for n in $(seq 1 "$kills"); do
  start_empty
  open_capture
  stamp="k$(date +%H%M%S)"
  adb shell input text "$stamp"
  sleep 0.5
  adb shell "input text $keys & sleep 0.$((n % 10))$((n * 7 % 10)); am force-stop $package"
  start_app
  "$drive" wait "~$stamp" 25 >/dev/null 2>&1
  text=$("$drive" text "~$stamp" 5 2>/dev/null)
  text=${text%$'\r'}
  echo "kill $n while typing: '${text:-nothing}'"
  [[ -n $text ]] && kept=$((kept + 1))
  [[ -n $text && "$stamp$keys" == "$text"* ]] && whole=$((whole + 1))
done
"$drive" shot kill-while-typing >/dev/null
start_empty
report "$kept of $kills kills while typing kept a text" test "$kept" = "$kills"
report "$whole of $kills came back as the keys typed so far" test "$whole" = "$kills"

echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: typed text comes back after a new activity and after a kill"
