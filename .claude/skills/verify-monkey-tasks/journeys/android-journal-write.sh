#!/usr/bin/env bash
# Native check on the emulator: the Journal page writes where it sits.
# A tap opens a line under a live clock, typing fixes the time, Return
# adds a bullet under it and leaves the keyboard up, and the keyboard
# going down saves the rest. A tap on an old line edits it, and emptying
# that line deletes it.
#
# The daily note is read after every step, so each write is proved on
# the device, not on the screen.
#
# Run it on an instance from android-launch.sh with the vault granted:
#
#   journeys/android-journal-write.sh
#
# Evidence lands in a new run folder: the page before, the keyboard
# rising and falling frame by frame, and the note after each write.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

# The emulator carries a host keyboard, so the soft IME stays hidden
# unless it is asked to show beside a hardware one.
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null
# One key per character, on a slow pause. The controlled field can drop
# or move a character when keys arrive faster than its own write-back:
# at 0.1 s it did, at 0.4 s three lines in a row came through clean. The
# note stays the proof of what landed.
typed() {
  local text=${1//\'/\'\\\'\'}
  adb shell "printf %s '$text' | while IFS= read -r -n1 c; do
    [ \"\$c\" = ' ' ] && c=%s
    input text \"\$c\"
    sleep 0.4
  done"
}

fail=0
day=$(adb shell date +%F | tr -d '\r')
note="Journal/Daily/$day.md"
# Each run writes its own lines, so a note that already holds an earlier
# run's block still proves this run.
stamp=$(date +%H%M%S)
line1="Read two chapters $stamp"
line2="Made soup $stamp"
line3="$line2 and bread"
mid="Wrote mid $stamp"
caret1="Caret base $stamp"
caret2="Caret next $stamp"
outside="Wrote this in Obsidian $stamp"
tail="Wrote after $stamp"
run=$("$drive" new-run)
echo "run: $run"
echo "day: $day"

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
"$drive" shot "01-page" >/dev/null
"$drive" note "$note" before >/dev/null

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

# A merge keeps the caret on the operator's own line. Write a line in
# Obsidian under the app, so the next Return stops; the Return after it
# merges that line in, and the line typed after must land below it.
tmp=$(mktemp)
wait_note() {
  local line=$1 i
  for ((i = 0; i < 30; i++)); do
    adb pull "$VAULT_DIR/$note" "$tmp" >/dev/null 2>&1 || true
    grep -qxF -- "$line" "$tmp" && return 0
    sleep 0.5
  done
  return 1
}
"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the caret block did not open" >&2; exit 1; }
typed "$caret1"
"$drive" key ENTER >/dev/null
wait_note "- $caret1" || { echo "the first caret line did not land" >&2; exit 1; }
"$drive" dump "02a-caret" >/dev/null
if ! awk '/content-desc="journal line"/ && /focused="true"/ { found = 1 } END { exit !found }' "$run/02a-caret.xml"; then
  echo "fail: the field lost focus after the first line" >&2
  exit 1
fi
sleep 2
typed "$caret2"
# The note gains a line under the app, after the first bullet.
sed -i "/^- $caret1\$/a - $outside" "$tmp"
adb push "$tmp" "$VAULT_DIR/$note" >/dev/null
"$drive" key ENTER >/dev/null
# The toast means the page read the note again, so the next Return
# merges the line the other app wrote.
"$drive" wait "~Your note changed" 15 >/dev/null || { echo "the save did not stop" >&2; exit 1; }
"$drive" key ENTER >/dev/null
wait_note "- $caret2" || { echo "the merge did not land" >&2; exit 1; }
typed "$tail"
"$drive" shot "02b-merge" >/dev/null
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" note "$note" after-caret >/dev/null
rm -f "$tmp"
settled "Tap to write" || { echo "the page never settled on the hint" >&2; exit 1; }

# A tap raises the keyboard on a new bottom line. The frames catch the
# page opening and the keyboard rising.
"$drive" frames "keyboard-up" 2 tap "Tap to write" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the keyboard did not settle up" >&2; exit 1; }
"$drive" shot "02-open" >/dev/null
"$drive" dump "02-open" >/dev/null

typed "$line1"
"$drive" key ENTER >/dev/null

# Return saves the line and the keyboard stays up: the IME is still
# drawn and the page's field still holds focus, so the next bullet is
# typed without a tap. Read from the input method and the screen tree,
# not from a picture.
"$drive" keyboard up 5 >/dev/null || {
  echo "fail: the keyboard went down after Return" >&2
  fail=1
}
"$drive" dump "03-return" >/dev/null
if awk '/content-desc="journal line"/ && /focused="true"/ { found = 1 } END { exit !found }' "$run/03-return.xml"; then
  echo "03-return: keyboard up, the field still focused"
else
  echo "fail: the field lost focus after Return" >&2
  fail=1
fi

sleep 0.5
typed "$line2"
"$drive" shot "03-typed" >/dev/null

# Return already saved the first line. The keyboard going down saves the
# rest, and the frames catch it leaving.
"$drive" frames "keyboard-down" 2 key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null || { echo "the keyboard did not settle down" >&2; exit 1; }
sleep 1
"$drive" shot "04-closed" >/dev/null
"$drive" note "$note" after-first >/dev/null

# Return in the middle of a block adds a bullet there. The field keeps
# the blank line Return made, so the typed line lands between the two.
settled "$line1" || { echo "the page never settled on $line1" >&2; exit 1; }
"$drive" tap "$line1" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the mid-block edit did not raise the keyboard" >&2; exit 1; }
"$drive" key ENTER >/dev/null
sleep 0.5
typed "$mid"
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "04b-mid" >/dev/null
"$drive" note "$note" after-mid >/dev/null

settled "$line2" || { echo "the page never settled on $line2" >&2; exit 1; }
"$drive" tap "$line2" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the edit did not raise the keyboard" >&2; exit 1; }
"$drive" shot "05-edit" >/dev/null
typed " and bread"
"$drive" shot "06-edited" >/dev/null
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "07-edited-saved" >/dev/null
"$drive" note "$note" after-edit >/dev/null

# Emptying a line deletes it, and the block keeps its time.
settled "$line3" || { echo "the page never settled on $line3" >&2; exit 1; }
"$drive" tap "$line3" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the second edit did not raise the keyboard" >&2; exit 1; }
# One DEL per character, so the field is empty when the keys stop and
# the note is the proof that the whole line went.
for ((i = 0; i < ${#line3}; i++)); do
  "$drive" key DEL >/dev/null
  sleep 0.1
done
"$drive" shot "08-emptied" >/dev/null
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
sleep 1
"$drive" shot "09-empty-saved" >/dev/null
"$drive" note "$note" after-empty >/dev/null
"$drive" log >/dev/null 2>&1 || true

check() {
  if grep -qF -- "$2" "$run/note-$1.md"; then
    echo "$1: $2"
  else
    echo "fail: note-$1.md does not hold '$2'" >&2
    fail=1
  fi
}
absent() {
  if grep -qxF -- "$2" "$run/note-$1.md"; then
    echo "fail: note-$1.md still holds '$2'" >&2
    fail=1
  else
    echo "$1: no '$2'"
  fi
}

order() {
  local file=$1 a b c
  a=$(grep -nF -- "$2" "$run/note-$file.md" | head -1 | cut -d: -f1)
  b=$(grep -nF -- "$3" "$run/note-$file.md" | head -1 | cut -d: -f1)
  c=$(grep -nF -- "$4" "$run/note-$file.md" | head -1 | cut -d: -f1)
  if [[ -n $a && -n $b && -n $c ]] && ((a < b && b < c)); then
    echo "$file: '$2', '$3', '$4' in order"
  else
    echo "fail: $file: '$2', '$3', '$4' not in order" >&2
    fail=1
  fi
}

check after-caret "- $caret1"
check after-caret "- $caret2"
check after-caret "- $outside"
check after-caret "- $tail"
order after-caret "- $caret2" "- $outside" "- $tail"
check after-first "- $line1"
check after-first "- $line2"
check after-mid "- $line1"
check after-mid "- $mid"
check after-mid "- $line2"
order after-mid "- $line1" "- $mid" "- $line2"
check after-edit "- $line3"
absent after-edit "- $line2"
check after-empty "- $line1"
check after-empty "- $mid"
absent after-empty "- $line3"

# A short delete would leave a prefix of the line, which the exact check
# above cannot see. The main block is the last one in the note, so
# counting its bullets proves the whole line went and the others stayed.
last_block=$(awk '/^[0-9]+:[0-9][0-9]$/ { start = NR } { line[NR] = $0 }
  END { for (i = start; i <= NR; i++) print line[i] }' "$run/note-after-empty.md")
bullets=$(printf '%s\n' "$last_block" | grep -c '^- ')
if [[ $bullets == 2 ]]; then
  echo "after-empty: the block holds its first and mid lines"
else
  echo "fail: the block holds $bullets bullets, not 2" >&2
  fail=1
fi

# The first block carries the time the session fixed, and the edit and
# the deletion kept it.
time=$(grep -B1 -F -- "- $line1" "$run/note-after-empty.md" | head -1 | tr -d '\r')
if [[ $time =~ ^[0-9]{1,2}:[0-9]{2}$ ]]; then
  echo "block time: $time"
else
  echo "fail: the block's time line reads '$time'" >&2
  fail=1
fi

if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: tap, Return mid-block, merge, keyboard down, edit and empty"
echo "evidence: $run"
