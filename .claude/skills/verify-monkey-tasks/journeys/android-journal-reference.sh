#!/usr/bin/env bash
# Native check on the emulator: the Journal's @ finds a reference.
# Add opens a line with @ typed and the list showing. Typing oat keeps
# the keyboard up and filters the list, and a pick writes [[oatmeal]] in
# place of the typed text. The line then saves with #food. A line with
# no food link saves with no tag.
#
# A pick in the middle of a line keeps the text after it. A tap on
# another block while a line is open counts Return against the block now
# showing. Two lines typed in one minute keep the order they were typed.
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
# The page writes to the device's day, read at each close. A run that
# crosses midnight writes the next day's note, so each read asks again.
note_now() { echo "Journal/Daily/$(adb shell date +%F | tr -d '\r').md"; }
stamp=$(date +%H%M%S)
food="[[oatmeal]] with milk $stamp"
plain="Walked to the river $stamp"
nomatch="@zzz nothing $stamp"
tapA="First of two $stamp"
tapB="Second of two $stamp"
switch=" and back $stamp"
midpick="ate [[oatmeal]]! $stamp today"
refs_before=$(adb shell "ls '$VAULT_DIR/References' 2>/dev/null | wc -l" | tr -d '\r ')
run=$("$drive" new-run)
echo "run: $run"
echo "day: $day"

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || {
  "$drive" dump "01-page" >/dev/null 2>&1 || true
  echo "the page did not open" >&2
  exit 1
}
"$drive" shot "01-page" >/dev/null
"$drive" note "$(note_now)" before >/dev/null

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
"$drive" keyboard up 5 >/dev/null || {
  echo "fail: the keyboard went down while typing" >&2
  fail=1
}
"$drive" shot "03-oat" >/dev/null
"$drive" dump "03-oat" >/dev/null

# A pick writes [[oatmeal]] in place of @oat and keeps the field focused.
# Typing starts at once, one key every tenth of a second, as a person does
# after a tap. The pick's caret needs no pause, so the journey takes none:
# no wait sits between the tap and the first key.
"$drive" tap "insert reference oatmeal" >/dev/null
typed " with milk $stamp"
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

# Put the keyboard down. The close saves the line with #food.
"$drive" frames "06-keyboard-down" 2 key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null || { echo "the keyboard did not settle down" >&2; exit 1; }
sleep 1
"$drive" shot "06-closed" >/dev/null
"$drive" note "$(note_now)" after-food >/dev/null

# A plain line has no food link, so it saves with no tag.
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the plain line did not open" >&2; exit 1; }
typed "$plain"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "07-plain" >/dev/null
"$drive" note "$(note_now)" after-plain >/dev/null

# A query that matches nothing closes the list, and the line keeps its
# text: no link is written and no note is made.
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the no-match line did not open" >&2; exit 1; }
typed "@zzz"
"$drive" gone "insert reference oatmeal" 10 >/dev/null || {
  echo "fail: the list stayed open with no match" >&2
  fail=1
}
typed " nothing $stamp"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "08-nomatch" >/dev/null
"$drive" note "$(note_now)" after-nomatch >/dev/null
refs_after=$(adb shell "ls '$VAULT_DIR/References' 2>/dev/null | wc -l" | tr -d '\r ')
if [ "$refs_after" = "$refs_before" ]; then
  echo "after-nomatch: the References folder still holds $refs_after notes"
else
  echo "fail: the no-match line made a note ($refs_before -> $refs_after)" >&2
  fail=1
fi

# The page scrolls while the keyboard settles, so wait for a line to
# hold still before tapping it.
settled() {
  local handle=$1 first next
  first=$("$drive" bounds "$handle") || return 1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    sleep 0.5
    next=$("$drive" bounds "$handle") || return 1
    [[ $first == "$next" ]] && return 0
    first=$next
  done
  return 1
}

# A write is async, so wait for the note to hold the line. This proves
# the save happened before the keyboard went down, not on the close.
wait_note() {
  local path=$1 text=$2
  for _ in $(seq 1 30); do
    if adb exec-out cat "$VAULT_DIR/$path" 2>/dev/null | grep -F -- "$text" | cat >/dev/null; then
      return 0
    fi
    sleep 0.5
  done
  return 1
}

# Two lines in one block, for the tap-while-open step.
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the two-line block did not open" >&2; exit 1; }
typed "$tapA"
"$drive" key ENTER >/dev/null
typed "$tapB"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" note "$(note_now)" after-tapblock >/dev/null

# A tap on another block while a line is open counts Return against the
# block now showing. Open the two-line block, tap the one-line no-match
# block just above it, type and send Return: the note holds the line
# before the keyboard goes down. The tap moves the one field, so typing
# starts at once with no wait for the keyboard or for focus.
settled "$tapB" || { echo "the page never settled on $tapB" >&2; exit 1; }
"$drive" tap "$tapB" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the two-line edit did not open" >&2; exit 1; }
settled "$nomatch" || { echo "the page never settled on $nomatch" >&2; exit 1; }
"$drive" tap "$nomatch" >/dev/null
typed "$switch"
"$drive" key ENTER >/dev/null
wait_note "$(note_now)" "$switch" || {
  echo "fail: Return did not save the line before the keyboard went down" >&2
  fail=1
}
"$drive" dump "after-switch-tap" >/dev/null
if awk '/content-desc="journal line"/ && /focused="true"/ { found = 1 } END { exit !found }' "$run/after-switch-tap.xml"; then
  echo "tap-switch: the field still focused"
else
  echo "fail: the field lost focus on the tap-switch" >&2
  fail=1
fi
"$drive" note "$(note_now)" after-switch >/dev/null
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1

# A pick in the middle of a line keeps the text after it. Type the line,
# step the caret back onto the mention, and pick. Typing starts at once,
# with no sleep between the tap and the key.
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the mid-line pick did not open" >&2; exit 1; }
typed "ate @oat today"
for _ in 1 2 3 4 5 6; do adb shell input keyevent 21 >/dev/null; done
"$drive" wait "insert reference oatmeal" 10 >/dev/null || {
  echo "the list did not open mid-line" >&2
  fail=1
}
"$drive" tap "insert reference oatmeal" >/dev/null
typed "! $stamp"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
wait_note "$(note_now)" "- $midpick #food" || true
sleep 0.5
"$drive" note "$(note_now)" after-midpick >/dev/null

check() {
  if grep -qF -- "$2" "$run/note-$1.md"; then
    echo "$1: $2"
  else
    echo "fail: note-$1.md does not hold '$2'" >&2
    fail=1
  fi
}
# One line above another, in the order typed.
pair_order() {
  local file=$1 a b
  a=$(grep -nF -- "$2" "$run/note-$file.md" | sed -n 1p | cut -d: -f1)
  b=$(grep -nF -- "$3" "$run/note-$file.md" | sed -n 1p | cut -d: -f1)
  if [[ -n $a && -n $b ]] && ((a < b)); then
    echo "$file: '$2' above '$3'"
  else
    echo "fail: $file: '$2' not above '$3'" >&2
    fail=1
  fi
}
# The note holds every earlier run too, so a check on what this run
# wrote reads only its own lines.
run_lines() {
  grep -F -- "$stamp" "$run/note-$1.md"
}
absent_run() {
  if run_lines "$1" | grep -F -- "$2" | cat >/dev/null; then
    echo "fail: this run's $1 lines hold '$2'" >&2
    fail=1
  else
    echo "$1: this run's lines hold no '$2'"
  fi
}

check after-food "- $food #food"
absent_run after-food "@oat"
absent_run after-food "[[oatmeal]]oat"
check after-plain "- $plain"
check after-nomatch "- $nomatch"
# Lines typed in one minute keep the order they were typed.
pair_order after-plain "- $food #food" "- $plain"
check after-switch "- $nomatch$switch"
check after-midpick "- $midpick #food"
if grep -qxF -- "- $nomatch #food" "$run/note-after-nomatch.md"; then
  echo "fail: the no-match line got #food" >&2
  fail=1
else
  echo "after-nomatch: the no-match line has no #food"
fi
if run_lines after-nomatch | grep -F -- "[[zzz" | cat >/dev/null; then
  echo "fail: the no-match line wrote a link" >&2
  fail=1
else
  echo "after-nomatch: the no-match line wrote no link"
fi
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
for pair in "after-food:$food" "after-plain:$plain"; do
  file=${pair%%:*}
  text=${pair#*:}
  time=$(grep -B1 -F -- "- $text" "$run/note-$file.md" | sed -n 1p | tr -d '\r')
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
echo "pass: @oat lists, the pick writes [[oatmeal]], #food lands, a plain line stays plain, a no-match line keeps its text, a mid-line pick keeps its line, a tap-while-open saves on Return, one minute keeps typed order"
echo "evidence: $run"
