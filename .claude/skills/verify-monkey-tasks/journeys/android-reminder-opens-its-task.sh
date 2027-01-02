#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"
source "$here/../scripts/android-reminders.sh"
parts=${*:-tick delete warm cold}

tag=$(adb shell date +%H%M | tr -d '\r')
no_keyboard() {
  grep -q "mInputShown=true" < <(adb shell dumpsys input_method) || return 0
  "$drive" key BACK >/dev/null
  "$drive" keyboard down 10 >/dev/null 2>&1
}
capture() {
  "$drive" tap "add task" >/dev/null && "$drive" keyboard up 30 >/dev/null
  adb shell input text "${1// /%s}"
  sleep 1
  "$drive" tap "send task" >/dev/null
  sleep 3
  no_keyboard
  shows "add task" || "$drive" key BACK >/dev/null
  sleep 1
}
path_of() { adb shell "find '$VAULT_DIR' -name '$1.md'" | tr -d '\r' | sed -n 1p; }
made() { [[ -n $(path_of "$1") ]]; }
gone() { ! made "$1"; }
is_done() { grep -q "^completed:" < <(adb shell "cat '$(path_of "$1")'"); }
is_open() { ! is_done "$1"; }
open_row() {
  "$drive" scroll-to "task-row:$1" >/dev/null 2>&1
  "$drive" tap "task-row:$1" >/dev/null && "$drive" wait "Task name" 20 >/dev/null
}
seed() {
  adb shell "mkdir -p '$VAULT_DIR/Dock'; printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-11-25\ndue: %s\n---\n\nProbe body.\n' '$2' > '$VAULT_DIR/Dock/$1.md'"
}
leave() {
  "$drive" key HOME >/dev/null
  sleep 2
  [[ $1 == cold ]] || return 0
  adb shell am kill "$package"
  sleep 2
  [[ -z $(adb shell pidof "$package") ]] || echo "the app is still running" >&2
}

open_early_after_restart() {
  capture "$early today"
  within 20 made "$early"
  "$drive" restart >/dev/null
  capture "$late today"
  within 20 made "$late"
  open_row "$early"
  "$drive" shot "$1-open" >/dev/null
}

delete_after_restart() {
  local early="Probe Unwanted $tag" late="Probe Wanted $tag"
  open_early_after_restart delete
  "$drive" tap "task menu" >/dev/null && "$drive" wait Delete 20 >/dev/null
  "$drive" tap Delete >/dev/null
  within 20 gone "$early"
  report "a delete after a restart: the task you deleted is gone" gone "$early"
  report "a delete after a restart: the other task is still there" made "$late"
}

tick_after_restart() {
  local early="Probe Early $tag" late="Probe Late $tag"
  open_early_after_restart tick
  "$drive" tap "mark done" >/dev/null
  within 20 is_done "$early"
  report "a tick after a restart: the task you ticked is done" is_done "$early"
  report "a tick after a restart: the other task stays open" is_open "$late"
}

reminders() {
  local heat=$1 now due clock name
  local seeded="Probe Seeded $heat $tag" made="Probe Made $heat $tag"
  local before="Probe Before $heat $tag" after="Probe After $heat $tag"
  now=$(adb shell date +%s | tr -d '\r')
  due=$(adb shell "date -d @$((now + 240)) +%Y-%m-%dT%H:%M" | tr -d '\r')
  clock=$(adb shell "date -d @$((now + 240)) +%I:%M%p" | tr -d '\r')
  seed "$seeded" "$due"
  seed "$before" "$due"
  "$drive" restart >/dev/null
  capture "$made today $clock"
  within 20 made "$made"
  open_row "$before"
  "$drive" tap "Task name" >/dev/null && "$drive" keyboard up 30 >/dev/null
  adb shell input keycombination CTRL_LEFT A
  adb shell input text "${after// /%s}"
  sleep 1
  no_keyboard
  shows "close the task" && "$drive" tap "close the task" >/dev/null
  within 20 made "$after" || echo "the rename did not land" >&2
  shown "Rename changes the note file" && "$drive" tap OK >/dev/null
  echo "waiting for the $heat reminders, due $due"
  for name in "$seeded" "$made" "$after"; do
    leave "$heat"
    within 300 in_tray "$name" || echo "$name never rang" >&2
    tap_reminder "$name" || echo "no $name in the shade" >&2
    report "$heat: the reminder opens $name" opens "$name"
    "$drive" shot "opened-${name// /-}" >/dev/null
  done
}

adb shell "find '$VAULT_DIR' -name 'Probe *.md' -delete"
"$drive" restart >/dev/null
"$drive" tap Today >/dev/null
for part in $parts; do
  case $part in
    tick) tick_after_restart ;;
    delete) delete_after_restart ;;
    warm | cold) reminders "$part" ;;
    *) echo "a part is tick, delete, warm or cold" >&2; exit 2 ;;
  esac
done

"$drive" log >/dev/null 2>&1
echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: a tick and a reminder reach their own task"
