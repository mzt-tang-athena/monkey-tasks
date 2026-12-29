#!/usr/bin/env bash
# Native check on the emulator: the Journal page logs today's ticks.
# The sample vault holds one tick with a time and one with a date
# alone, so one page shows both kinds. The frames catch the page and
# the tap that opens a task from its row.
#
# The page is read from the screen tree, so the order of the rows is
# proved on the device: the 18:08 tick sits between the 16:20 and 19:52
# blocks, and "Done today" sits under the day's title.
#
# A second part loads the vault with thousands of notes, so the task
# read lands after the page shows. It opens a line on that early page and
# proves the open field does not move when the log arrives, and that the
# log joins once the field closes, with no blank rule under its header.
#
# The journey writes only in its last step, and the trap restores the
# daily note. Before that it taps a tick open, closes the sheet, and
# opens and closes an empty line, reading the note before and after to
# prove nothing changed.
#
# Run it on an instance from android-launch.sh with the vault granted:
#
#   journeys/android-journal-done.sh
#
# Evidence lands in a new run folder: the page, the tap's frames, the
# task sheet, and the daily note.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

fail=0
day=$(adb shell date +%F | tr -d '\r')
day_title=$(date -d "$day" "+%A %-d")
note="Journal/Daily/$day.md"
run=$("$drive" new-run)
echo "run: $run"
echo "day: $day"
echo "day title: $day_title"

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
# Both kinds of row, from the sample vault's two completed tasks.
"$drive" wait "~Buy stamps, done today" 20 >/dev/null || { echo "no date-only tick" >&2; exit 1; }
"$drive" wait "~Water the fern, done" 20 >/dev/null || { echo "no timed tick" >&2; exit 1; }

"$drive" note "$note" before >/dev/null
"$drive" shot "01-both" >/dev/null
"$drive" dump "01-both" >/dev/null

# The frames show the whole page, then the tap on the tick. The row
# must hold still first: a press that lands while the page settles is
# the one a cold start can lose.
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

"$drive" frames "page" 2 shot "01b-page" >/dev/null
settled "~18:08 Water the fern, done" || { echo "the tick never settled" >&2; exit 1; }
"$drive" frames "open-task" 2 tap "~18:08 Water the fern, done" >/dev/null
"$drive" wait "mark not done" 20 >/dev/null || { echo "the tick did not open its task" >&2; fail=1; }
"$drive" shot "02-task" >/dev/null
"$drive" dump "02-task" >/dev/null

"$drive" key BACK >/dev/null
"$drive" wait "~Water the fern, done" 20 >/dev/null || { echo "the page did not come back" >&2; fail=1; }
"$drive" shot "03-back" >/dev/null
sleep 1
"$drive" note "$note" after >/dev/null
"$drive" log >/dev/null 2>&1 || true

# The top y of the first node whose text or name holds `want`.
# The dump is one long line, so each node goes on its own first.
top_y() {
  local want=$1 file=$2
  sed 's/>/>\n/g' "$file" | awk -v want="$want" '
    index($0, "text=\"" want "\"") || index($0, "content-desc=\"" want "\"") {
      if (match($0, /bounds="\[[0-9]+,[0-9]+\]/)) {
        print substr($0, RSTART + 8, RLENGTH - 8)
      }
    }' | sed -n 1p | sed -E 's/^\[[0-9]+,([0-9]+)\]$/\1/'
}

title=$(top_y "$day_title" "$run/01-both.xml")
group=$(top_y "DONE TODAY" "$run/01-both.xml")
dated=$(top_y "Buy stamps, done today" "$run/01-both.xml")
first=$(top_y "8:05" "$run/01-both.xml")
before=$(top_y "16:20" "$run/01-both.xml")
tick=$(top_y "18:08 Water the fern, done" "$run/01-both.xml")
after=$(top_y "19:52" "$run/01-both.xml")

for pair in title group dated first before tick after; do
  eval "value=\$$pair"
  if [[ -z $value ]]; then
    echo "fail: no '$pair' row on the page" >&2
    fail=1
  fi
done

if ((fail == 0)); then
  if ((title < group && group < dated && dated < first)); then
    echo "done today: under the title, above the first block"
  else
    echo "fail: Done today reads at $group, not between $title and $first" >&2
    fail=1
  fi
  if ((before < tick && tick < after)); then
    echo "18:08: between 16:20 at $before and 19:52 at $after"
  else
    echo "fail: 18:08 reads at $tick, not between $before and $after" >&2
    fail=1
  fi
fi

if cmp -s "$run/note-before.md" "$run/note-after.md"; then
  echo "note: unchanged by the tap and the close"
else
  echo "fail: the daily note changed" >&2
  fail=1
fi

# The log reads the task store, which can land after the note. A vault
# of thousands of notes slows the store, so the page shows and takes a
# tap before the log arrives. The open field must not move when the log
# does: the page holds the log until the session ends. The day is a
# short one, because a long page sticks to its end and hides a move.
work=$(mktemp -d)
mkdir -p "$work/Dock"
# The part rewrites the day's note and adds notes of its own. It keeps
# the note first, and the trap puts everything back, so the next run
# starts from the same vault.
if adb shell test -f "$VAULT_DIR/$note"; then
  adb exec-out cat "$VAULT_DIR/$note" >"$work/original.md"
  had_note=1
else
  had_note=0
fi
restore_vault() {
  adb shell "rm -f $VAULT_DIR/Dock/Bulk-* '$VAULT_DIR/Dock/Mail the card.md' '$VAULT_DIR/Dock/Pay the rates.md' '$VAULT_DIR/Dock/Post the parcel.md'" >/dev/null 2>&1 || true
  if ((had_note == 1)); then
    adb push "$work/original.md" "$VAULT_DIR/$note" >/dev/null 2>&1 || true
  else
    adb shell "rm -f '$VAULT_DIR/$note'" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap restore_vault EXIT
for i in $(seq 1 3000); do
  printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-01\n---\n\nBulk %s\n' "$i" >"$work/Dock/Bulk-$i.md"
done
# Two more ticks with a date alone make a group of three rows. A tick at
# 21:30 ends the page, so the line under it can be checked.
tick_note() {
  printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-01\ncompleted: %s\n---\n' "$2" >"$work/Dock/$1.md"
}
tick_note "Mail the card" "$day"
tick_note "Pay the rates" "$day"
tick_note "Post the parcel" "${day}T21:30"
adb push "$work/Dock" "$VAULT_DIR/" >/dev/null
# A short day, so the page has no scroll to hide a move: a log that
# joins above the field would push it down the screen.
printf '9:00\n- One line\n' >"$work/short.md"
adb push "$work/short.md" "$VAULT_DIR/$note" >/dev/null
"$drive" note "$note" late-before >/dev/null

# The journal line's top, from a dump, or empty.
field_y() {
  sed 's/>/>\n/g' "$1" | awk '
    index($0, "content-desc=\"journal line\"") {
      if (match($0, /bounds="\[[0-9]+,[0-9]+\]/)) {
        print substr($0, RSTART + 8, RLENGTH - 8)
      }
    }' | sed -n 1p | sed -E 's/^\[[0-9]+,([0-9]+)\]$/\1/'
}
shows_group() { grep -q 'text="DONE TODAY"' "$1"; }

"$drive" frames "late-log" 3 cold-field 12 >/dev/null
"$drive" dump "late-open" >/dev/null
if shows_group "$run/cold-field-tap.xml"; then
  echo "fail: the task read landed before the tap, so nothing was proved" >&2
  fail=1
fi
open_y=$(field_y "$run/late-open.xml")
if [[ -z $open_y ]]; then
  echo "fail: no open field after the tap" >&2
  fail=1
fi
if shows_group "$run/late-open.xml"; then
  echo "fail: the log joined the page under an open field" >&2
  fail=1
fi
# The store of this many notes lands well after the page, so a log that
# joined under the field would show by now.
sleep "${LATE_WAIT:-45}"
"$drive" dump "late-open-later" >/dev/null
"$drive" shot "late-open" >/dev/null
later_y=$(field_y "$run/late-open-later.xml")
if shows_group "$run/late-open-later.xml"; then
  echo "fail: the log joined the page under an open field, later" >&2
  fail=1
fi
if [[ $open_y == "$later_y" ]]; then
  echo "open field: held at $open_y while the task read landed"
else
  echo "fail: the open field moved from $open_y to $later_y" >&2
  fail=1
fi

"$drive" key BACK >/dev/null
"$drive" wait "DONE TODAY" 30 >/dev/null || { echo "the log never joined after the field closed" >&2; fail=1; }
"$drive" shot "late-closed" >/dev/null
"$drive" dump "late-closed" >/dev/null
group_y=$(top_y "DONE TODAY" "$run/late-closed.xml")
dated_y=$(top_y "Buy stamps, done today" "$run/late-closed.xml")
if [[ -n $group_y && -n $dated_y ]]; then
  gap=$((dated_y - group_y))
  if ((gap > 100)); then
    echo "fail: a blank rule sits under Done today: its row is $gap px below" >&2
    fail=1
  else
    echo "done today: its first row sits on the next rule ($gap px below)"
  fi
fi
post_y=$(top_y "21:30 Post the parcel, done" "$run/late-closed.xml")
blank_y=$(top_y "Tap to write" "$run/late-closed.xml")
if [[ -n $post_y && -n $blank_y ]]; then
  under=$((blank_y - post_y))
  if ((under >= 140 && under <= 156)); then
    echo "tap to write: one blank rule under the last tick ($under px from its top)"
  else
    echo "fail: Tap to write sits $under px under the last tick, not one blank rule" >&2
    fail=1
  fi
else
  echo "fail: no last tick or no Tap to write on the page" >&2
  fail=1
fi

# A done row on a phone reaches 8 dp past its box where the page has a
# blank rule, and stops at the edge it shares with the next row. The
# web build ignores the slop, so the device proves it with taps just
# inside and just outside the reach.
density=$(adb shell wm density | tr -d '\r' | grep -oE '[0-9]+$' | tail -1)
slop=$((density * 8 / 160))
inside=$((slop * 7 / 10))
outside=$((slop * 16 / 10))
width_x=540

# Tap `y` and report which task the sheet opened, or empty for none.
opened_by() {
  adb shell input tap "$width_x" "$1"
  sleep 1.5
  local got=""
  if "$drive" has "Task name" >/dev/null 2>&1; then
    got=$("$drive" text "Task name" 5 2>/dev/null || true)
    "$drive" key BACK >/dev/null
    sleep 1
  fi
  echo "$got"
}
expect_opened() {
  local what=$1 y=$2 want=$3 got
  got=$(opened_by "$y")
  if [[ $got == "$want" ]]; then
    echo "reach: $what opens '${want:-nothing}'"
  else
    echo "fail: $what opened '$got', not '${want:-nothing}'" >&2
    fail=1
  fi
}
edges() {
  local handle=$1 top bottom
  read -r _ _ _ top _ bottom < <("$drive" bounds "$handle")
  echo "$top $bottom"
}
read -r buy_top buy_bottom < <(edges "~Buy stamps, done today")
read -r _ pay_bottom < <(edges "~Pay the rates, done today")
read -r water_top _ < <(edges "~18:08 Water the fern, done")
read -r _ post_bottom < <(edges "~21:30 Post the parcel, done")
expect_opened "inside the group's top edge" $((buy_top - inside)) "Buy stamps"
expect_opened "outside the group's top edge" $((buy_top - outside)) ""
expect_opened "the first row's lower edge" $((buy_bottom - 3)) "Buy stamps"
expect_opened "the next row's upper edge" $((buy_bottom + 3)) "Mail the card"
expect_opened "inside the group's bottom edge" $((pay_bottom + inside)) "Pay the rates"
expect_opened "outside the group's bottom edge" $((pay_bottom + outside)) ""
expect_opened "inside a timed row's top edge" $((water_top - inside)) "Water the fern"
expect_opened "inside the last row's bottom edge" $((post_bottom + inside)) "Post the parcel"
expect_opened "outside the last row's bottom edge" $((post_bottom + outside)) ""
"$drive" shot "reach-after" >/dev/null

# The line that opens under the last tick starts a new block, so it sits
# one blank rule down too, and does not read as part of the tick.
"$drive" tap "Tap to write" >/dev/null
"$drive" wait "journal line" 20 >/dev/null || { echo "no line opened under the last tick" >&2; fail=1; }
"$drive" dump "new-line" >/dev/null
"$drive" shot "new-line" >/dev/null
line_y=$(field_y "$run/new-line.xml")
post_now=$(top_y "21:30 Post the parcel, done" "$run/new-line.xml")
if [[ -n $line_y && -n $post_now ]] && ((line_y - post_now >= 140 && line_y - post_now <= 156)); then
  echo "new line: one blank rule under the last tick ($((line_y - post_now)) px from its top)"
else
  echo "fail: the new line sits at '$line_y' under a tick at '$post_now'" >&2
  fail=1
fi
"$drive" key BACK >/dev/null
sleep 1

"$drive" note "$note" late-after >/dev/null
if cmp -s "$run/note-late-before.md" "$run/note-late-after.md"; then
  echo "note: unchanged by the open and the close"
else
  echo "fail: the daily note changed" >&2
  fail=1
fi

# While a line is open, nothing above it moves. The line opens under
# the last tick at 10:09, and a Return lands a 10:09 block that the
# note's order would put before both ticks. The page keeps the order it
# had until the line closes, so the line and the ticks stay the same
# distance apart after every landed save. Positions are read between
# rows, because the page scrolls as it grows.
#
# This step writes lines. The note is restored on exit.
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null
typed() {
  local text=${1//\'/\'\\\'\'}
  adb shell "printf %s '$text' | while IFS= read -r -n1 c; do
    [ \"\$c\" = ' ' ] && c=%s
    input text \"\$c\"
    sleep 0.1
  done"
}
# The distances from the line to the last tick, and between the ticks.
marks() {
  "$drive" dump "$1" >/dev/null
  local f p w
  f=$(field_y "$run/$1.xml")
  p=$(top_y "21:30 Post the parcel, done" "$run/$1.xml")
  w=$(top_y "18:08 Water the fern, done" "$run/$1.xml")
  if [[ -z $f || -z $p || -z $w ]]; then
    echo "missing"
  else
    echo "$((f - p)) $((p - w))"
  fi
}
# The save has landed once the note holds the line.
note_holds() {
  local deadline=$((SECONDS + 20))
  until adb exec-out cat "$VAULT_DIR/$note" | grep -- "- $1" | cat >/dev/null; do
    ((SECONDS < deadline)) || return 1
    sleep 0.3
  done
}

"$drive" tap "Tap to write" >/dev/null
"$drive" wait "journal line" 20 >/dev/null || { echo "no line opened for the Returns" >&2; fail=1; }
"$drive" keyboard up 30 >/dev/null || { echo "the keyboard did not settle up" >&2; fail=1; }
held_start=$(marks "held-start")
held_ok=1
check_held() {
  local at
  at=$(marks "$1")
  if [[ $at == "$held_start" && $at != missing ]]; then
    echo "held: $1 reads '$at' as it opened"
  else
    echo "fail: $1 reads '$at', not '$held_start'" >&2
    fail=1
    held_ok=0
  fi
}
line_top=$(field_y "$run/held-start.xml")
adb shell input tap 540 $((line_top + 4))
sleep 1
if "$drive" has "Task name" >/dev/null 2>&1; then
  echo "fail: a tap on the open line's top edge opened a task" >&2
  fail=1
  "$drive" key BACK >/dev/null
else
  echo "reach: a tap on the open line's top edge stays with the line"
fi
typed "Read"
check_held "held-typed"
"$drive" key ENTER >/dev/null
note_holds "Read" || { echo "fail: the first Return never landed" >&2; fail=1; }
check_held "held-return-1"
typed "Cook"
check_held "held-typed-2"
"$drive" key ENTER >/dev/null
note_holds "Cook" || { echo "fail: the second Return never landed" >&2; fail=1; }
check_held "held-return-2"
"$drive" shot "held-return-2" >/dev/null
"$drive" key BACK >/dev/null
sleep 1
"$drive" shot "settled" >/dev/null

if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: both kinds of tick, in place, a tap opens the task, and an open line holds the page still"
echo "evidence: $run"
