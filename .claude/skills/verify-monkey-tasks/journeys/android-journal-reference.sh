#!/usr/bin/env bash
# Native check on the emulator: the Journal's @ finds a reference.
# Add opens a line with @ typed and the list showing. Typing oat keeps
# the keyboard up and filters the list, and a pick writes [[oatmeal]] in
# place of the typed text. The line then saves with #food. A line with
# no food link saves with no tag.
#
# The daily note is read after each close, so the write is proved on the
# device, not on the screen. The frames catch the list above the
# keyboard.
#
# Run it on an instance from android-launch.sh with the vault granted:
#
#   journeys/android-journal-reference.sh
#
# Evidence lands in a new run folder: the page, the list open, the
# filtered list, the pick, and the note after each write.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

# The emulator carries a host keyboard, so the soft IME stays hidden
# unless it is asked to show beside a hardware one.
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null
# One key per character at a fast typist's pace. The field must take
# every key; the note stays the proof of what landed.
typed() {
  local text=${1//\'/\'\\\'\'}
  adb shell "printf %s '$text' | while IFS= read -r -n1 c; do
    [ \"\$c\" = ' ' ] && c=%s
    input text \"\$c\"
    sleep ${PACE:-0.1}
  done"
}

fail=0
day=$(adb shell date +%F | tr -d '\r')
note="Journal/Daily/$day.md"
stamp=$(date +%H%M%S)
food="[[oatmeal]] with milk $stamp"
plain="Walked to the river $stamp"
run=$("$drive" new-run)
echo "run: $run"
echo "day: $day"

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
"$drive" shot "01-page" >/dev/null
"$drive" note "$note" before >/dev/null

# Add opens a new line with @ typed. The frames catch the list and the
# keyboard rising together, so the list sits above the keyboard.
"$drive" frames "02-list-open" 2 tap "add entry" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the keyboard did not settle up" >&2; exit 1; }
"$drive" wait "insert reference oatmeal" 20 >/dev/null || {
  echo "the bare @ did not list the references" >&2
  fail=1
}
"$drive" shot "02-list-open" >/dev/null
"$drive" dump "02-list-open" >/dev/null

# The field keeps focus and the keyboard stays up while the list opens.
if awk '/content-desc="journal line"/ && /focused="true"/ { found = 1 } END { exit !found }' "$run/02-list-open.xml"; then
  echo "02-list-open: keyboard up, the field still focused"
else
  echo "fail: the field lost focus when the list opened" >&2
  fail=1
fi

# Typing filters the list. The field is not readable in the dump, so the
# note is the proof of the text; the row's presence proves the filter.
typed "oat"
# The bare @ already showed oatmeal, so wait for the filter itself: the
# other row goes, and the last key lands before the tap. A tap while a
# key is still in flight leaves that character after the link.
"$drive" gone "insert reference chinese-steamed-eggs" 10 >/dev/null || {
  echo "fail: the list did not filter to oatmeal" >&2
  fail=1
}
"$drive" wait "insert reference oatmeal" 10 >/dev/null || {
  echo "typing oat lost the list" >&2
  fail=1
}
sleep 0.5
"$drive" keyboard up 5 >/dev/null || {
  echo "fail: the keyboard went down while typing" >&2
  fail=1
}
"$drive" shot "03-oat" >/dev/null
"$drive" dump "03-oat" >/dev/null

# A pick writes [[oatmeal]] in place of @oat and keeps the field focused.
"$drive" tap "insert reference oatmeal" >/dev/null
"$drive" keyboard up 10 >/dev/null || {
  echo "fail: the keyboard went down on the pick" >&2
  fail=1
}
"$drive" shot "04-picked" >/dev/null
"$drive" dump "04-picked" >/dev/null
if awk '/content-desc="journal line"/ && /focused="true"/ { found = 1 } END { exit !found }' "$run/04-picked.xml"; then
  echo "04-picked: the field still focused"
else
  echo "fail: the field lost focus on the pick" >&2
  fail=1
fi

# Keep typing at the same pace, then put the keyboard down. The close
# saves the line with #food. The pick's controlled text and caret settle
# for a moment first, as a finger leaving the list does.
sleep 1
typed " with milk $stamp"
"$drive" shot "05-typed" >/dev/null
"$drive" frames "06-keyboard-down" 2 key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null || { echo "the keyboard did not settle down" >&2; exit 1; }
sleep 1
"$drive" shot "06-closed" >/dev/null
"$drive" note "$note" after-food >/dev/null

# A plain line has no food link, so it saves with no tag.
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the plain line did not open" >&2; exit 1; }
typed "$plain"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "07-plain" >/dev/null
"$drive" note "$note" after-plain >/dev/null

check() {
  if grep -qF -- "$2" "$run/note-$1.md"; then
    echo "$1: $2"
  else
    echo "fail: note-$1.md does not hold '$2'" >&2
    fail=1
  fi
}
absent() {
  if grep -qF -- "$2" "$run/note-$1.md"; then
    echo "fail: note-$1.md still holds '$2'" >&2
    fail=1
  else
    echo "$1: no '$2'"
  fi
}

check after-food "- $food #food"
absent after-food "@oat"
absent after-food "[[oatmeal]]oat"
check after-plain "- $plain"
if grep -qxF -- "- $plain #food" "$run/note-after-plain.md"; then
  echo "fail: the plain line got #food" >&2
  fail=1
else
  echo "after-plain: the plain line has no #food"
fi

# Add's bare @ never lands as a line of its own.
if grep -qxF -- "- @" "$run/note-after-plain.md"; then
  echo "fail: Add's @ was written as a line" >&2
  fail=1
else
  echo "after-plain: Add's @ wrote nothing"
fi

# Each written block carries a time the session fixed.
for file in after-food after-plain; do
  time=$(grep -B1 -F -- "- $([ "$file" = after-food ] && echo "$food" || echo "$plain")" "$run/note-$file.md" | head -1 | tr -d '\r')
  if [[ $time =~ ^[0-9]{1,2}:[0-9]{2}$ ]]; then
    echo "$file block time: $time"
  else
    echo "fail: $file block time reads '$time'" >&2
    fail=1
  fi
done

if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: @oat lists, the pick writes [[oatmeal]], #food lands, a plain line stays plain"
echo "evidence: $run"
