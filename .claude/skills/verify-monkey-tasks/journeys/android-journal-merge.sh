#!/usr/bin/env bash
# Native check on the emulator: the Journal's merge while a line is open.
# Another app writes the same daily note under the page, and a save has
# to keep every line it wrote.
#
# Part one fires an Obsidian write and a keystroke together, then saves
# twice and types again. The note must hold every line at the end: the
# operator's, Obsidian's, and the one typed after the merge.
#
# Part two makes a blank line with a Return mid-block, then merges a line
# Obsidian wrote into the same block. The field keeps the blank line and
# the caret on it, so the next key starts a bullet of its own.
#
# Part three adds a block above the open line. Nothing above the line
# may move, and the page takes the note's order once the line closes.
#
# The journey writes the daily note. The trap puts the original back, so
# the next run starts from the same vault.
#
# Run it on an instance from android-launch.sh with the vault granted:
#
#   journeys/android-journal-merge.sh
#
# Evidence lands in a new run folder: the page, the field after each
# merge, and the daily note after each step.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

fail=0
day=$(adb shell date +%F | tr -d '\r')
note="Journal/Daily/$day.md"
run=$("$drive" new-run)
work=$(mktemp -d)
echo "run: $run"
echo "day: $day"

if adb shell test -f "$VAULT_DIR/$note"; then
  adb exec-out cat "$VAULT_DIR/$note" >"$work/original.md"
  had_note=1
else
  had_note=0
fi
restore_vault() {
  # A save can land after the last step, so the app stops first.
  adb shell am force-stop dev.monkey.monkeytasks >/dev/null 2>&1 || true
  if ((had_note == 1)); then
    adb push "$work/original.md" "$VAULT_DIR/$note" >/dev/null 2>&1 || true
  else
    adb shell "rm -f '$VAULT_DIR/$note'" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap restore_vault EXIT

# The emulator carries a host keyboard, so the soft IME stays hidden
# unless it is asked to show beside a hardware one.
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null

# One key per character, at a fast typist's pace.
typed() {
  local text=${1//\'/\'\\\'\'}
  adb shell "printf %s '$text' | while IFS= read -r -n1 c; do
    [ \"\$c\" = ' ' ] && c=%s
    input text \"\$c\"
    sleep 0.1
  done"
}

# The page scrolls while the keyboard settles, so wait for a row to hold
# still before tapping it.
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

# The top y of the node whose text or name is `want`.
top_y() {
  local want=$1 file=$2
  sed 's/>/>\n/g' "$file" | awk -v want="$want" '
    index($0, "text=\"" want "\"") || index($0, "content-desc=\"" want "\"") {
      if (match($0, /bounds="\[[0-9]+,[0-9]+\]/)) {
        print substr($0, RSTART + 8, RLENGTH - 8)
      }
    }' | sed -n 1p | sed -E 's/^\[[0-9]+,([0-9]+)\]$/\1/'
}

# The open field's top, from a dump, or empty.
field_y() {
  sed 's/>/>\n/g' "$1" | awk '
    index($0, "content-desc=\"journal line\"") {
      if (match($0, /bounds="\[[0-9]+,[0-9]+\]/)) {
        print substr($0, RSTART + 8, RLENGTH - 8)
      }
    }' | sed -n 1p | sed -E 's/^\[[0-9]+,([0-9]+)\]$/\1/'
}

# The open field's text, from a dump, with its line breaks back.
field_text() {
  sed 's/>/>\n/g' "$1" | awk '
    index($0, "content-desc=\"journal line\"") {
      if (match($0, /text="[^"]*"/)) {
        print substr($0, RSTART + 6, RLENGTH - 7)
      }
    }' | sed -n 1p | sed 's/&#10;/\n/g'
}

# The open field's text, read now.
field_now() {
  "$drive" dump "probe" >/dev/null
  field_text "$run/probe.xml"
}

# Wait for the open field to hold `want`.
field_holds() {
  local want=$1 deadline=$((SECONDS + 20))
  until grep -qF -- "$want" < <(field_now); do
    ((SECONDS < deadline)) || return 1
    sleep 0.3
  done
}

# Wait for the page to show the node `want`.
page_holds() {
  local want=$1 deadline=$((SECONDS + 20))
  until {
    "$drive" dump "probe" >/dev/null
    [[ -n $(top_y "$want" "$run/probe.xml") ]]
  }; do
    ((SECONDS < deadline)) || return 1
    sleep 0.3
  done
}

# The save has landed once the note holds the line.
note_holds() {
  local deadline=$((SECONDS + 20))
  until grep -qF -- "$1" < <(adb exec-out cat "$VAULT_DIR/$note"); do
    ((SECONDS < deadline)) || return 1
    sleep 0.3
  done
}

# The note with `line` written under `after`, as another app would.
outside() {
  local after=$1 line=$2
  adb exec-out cat "$VAULT_DIR/$note" >"$work/now.md"
  awk -v after="$after" -v line="$line" '
    { print }
    $0 == after { print line }' "$work/now.md" >"$work/outside.md"
  adb push "$work/outside.md" "$VAULT_DIR/$note" >/dev/null 2>&1
}

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
"$drive" shot "01-page" >/dev/null

# Part one: an Obsidian write and a keystroke fired together.
settled "~Plan the weekend hike" || { echo "the last line never settled" >&2; exit 1; }
"$drive" tap "~Plan the weekend hike" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the line did not open" >&2; exit 1; }
typed " today"
"$drive" dump "01-open" >/dev/null
# The write and the key race, as they do when Obsidian saves while the
# operator types.
outside "- Plan the weekend hike" "- Wrote this in Obsidian" &
adb shell input text x
wait
"$drive" key ENTER >/dev/null
"$drive" wait "~Your note changed in another app." 20 >/dev/null || {
  echo "fail: the save did not stop on the write under it" >&2
  fail=1
}
"$drive" dump "02-stale" >/dev/null
"$drive" shot "02-stale" >/dev/null
"$drive" key ENTER >/dev/null
"$drive" wait "~Note may have changed. Retry saves" 20 >/dev/null || {
  echo "fail: the save did not ask before it took a line out" >&2
  fail=1
}
"$drive" shot "03-asked" >/dev/null
"$drive" note "$note" before-retry >/dev/null
if grep -qF -- "todayx" "$run/note-before-retry.md"; then
  echo "fail: the save changed the line before the tap on Retry" >&2
  fail=1
fi
"$drive" tap "retry the line" >/dev/null
note_holds "- Plan the weekend hike todayx" || { echo "fail: the merge never landed" >&2; fail=1; }
"$drive" dump "03-merged" >/dev/null
"$drive" shot "03-merged" >/dev/null
# A key right after the merge goes on the operator's own line.
adb shell input text y
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
note_holds "- y" || { echo "fail: the key after the merge never saved" >&2; fail=1; }
"$drive" shot "04-closed" >/dev/null
"$drive" note "$note" after-merge >/dev/null

if grep -qF -- "- Wrote this in Obsidian" "$run/note-after-merge.md"; then
  echo "merge: Obsidian's line survived the save"
else
  echo "fail: the save dropped the line Obsidian wrote" >&2
  fail=1
fi
if grep -qF -- "- Plan the weekend hike todayx" "$run/note-after-merge.md"; then
  echo "merge: the operator's line kept the key typed with the write"
else
  echo "fail: the operator's line lost the key typed with the write" >&2
  fail=1
fi
if grep -qF -- "- y" "$run/note-after-merge.md"; then
  echo "merge: the key after the merge went on its own line"
else
  echo "fail: the key after the merge did not land on its own line" >&2
  fail=1
fi

# Part two: a line inside a block, then a merge above it.
settled "~Woke up early, before the alarm" || { echo "the first block never settled" >&2; exit 1; }
"$drive" tap "~Woke up early, before the alarm" >/dev/null
"$drive" keyboard up 30 >/dev/null || { echo "the first block did not open" >&2; fail=1; }
"$drive" key ENTER >/dev/null
# The operator's own line sits on the blank line Return made, inside the
# block.
typed "Z"
"$drive" dump "05-blank" >/dev/null
"$drive" shot "05-blank" >/dev/null
# Obsidian writes a line above the operator's, and the file lands, so the
# Return stops on it and the page reads the note again.
outside "- Woke up early, before the alarm" "- Wrote mid-block"
"$drive" key ENTER >/dev/null
"$drive" wait "~Your note changed in another app." 20 >/dev/null || {
  echo "fail: the mid-block save did not stop on the write" >&2
  fail=1
}
"$drive" key ENTER >/dev/null
page_holds "Wrote mid-block" || { echo "fail: the other app's line never showed" >&2; fail=1; }
"$drive" dump "06-mid-merged" >/dev/null
"$drive" shot "06-mid-merged" >/dev/null
# The field keeps the session's lines, so the caret stays where the
# Return left it. The next key lands there, not inside the other app's
# line, which shows as a row beside the field.
adb shell input text Y
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
note_holds "- Y" || {
  echo "fail: the key after the merge never saved" >&2
  fail=1
}
"$drive" note "$note" after-mid >/dev/null
sed -n '/^8:05/,/^12:40/p' "$run/note-after-mid.md" | sed 's/^/  /'

if grep -qF -- "- Wrote mid-block" "$run/note-after-mid.md"; then
  echo "mid-block: Obsidian's line survived the merge"
else
  echo "fail: the merge dropped Obsidian's line" >&2
  fail=1
fi
if grep -qF -- "- Y" "$run/note-after-mid.md"; then
  echo "mid-block: the key after the merge started its own line"
else
  echo "fail: the key after the merge did not land at the caret" >&2
  fail=1
fi
text=$(field_text "$run/06-mid-merged.xml")
if [[ $text == *"Woke up early, before the alarm"*"Z"*"Walked to the bakery and back"* && $text != *"Wrote mid-block"* ]]; then
  echo "mid-block: the field kept the session's lines, and only those"
else
  echo "fail: the field reads '$text' after the merge" >&2
  fail=1
fi

# Part three: another app adds a block above the open line.
settled "~Plan the weekend hike" || { echo "the last line never settled again" >&2; exit 1; }
"$drive" tap "~Plan the weekend hike" >/dev/null
"$drive" wait "journal line" 20 >/dev/null || { echo "the line did not open again" >&2; fail=1; }
"$drive" keyboard up 30 >/dev/null || echo "note: the keyboard stayed down for the join"
# The save must write, so the Return has something to plan.
typed " today"
"$drive" dump "07-before-join" >/dev/null
before_y=$(field_y "$run/07-before-join.xml")
before_row=$(top_y "18:08" "$run/07-before-join.xml")
# A block above the line, as Obsidian writes one. The file lands first,
# so the Return stops on it and the page reads the note again.
adb exec-out cat "$VAULT_DIR/$note" >"$work/now.md"
awk '$0 == "8:05" && !done { printf "7:00\n- Zero\n\n"; done = 1 } { print }' \
  "$work/now.md" >"$work/joined.md"
adb push "$work/joined.md" "$VAULT_DIR/$note" >/dev/null 2>&1
"$drive" key ENTER >/dev/null
"$drive" wait "~Your note changed in another app." 20 >/dev/null || {
  echo "fail: the save did not stop on the block added above" >&2
  fail=1
}
page_holds "7:00" || { echo "fail: the page never read the block added above" >&2; fail=1; }
"$drive" dump "08-after-join" >/dev/null
"$drive" shot "08-after-join" >/dev/null
after_y=$(field_y "$run/08-after-join.xml")
after_row=$(top_y "18:08" "$run/08-after-join.xml")
if [[ -n $before_y && -n $before_row && -n $after_y && -n $after_row ]] \
  && ((before_y - before_row == after_y - after_row)); then
  echo "join: the open line held $((after_y - after_row)) px under 18:08 while a block joined above"
else
  echo "fail: the open line moved from '$((before_y - before_row))' to '$((after_y - after_row))' under 18:08" >&2
  fail=1
fi
# The block another app added joins the end of the page while the line
# is open, so it never pushes the line down.
zero_open=$(top_y "7:00" "$run/08-after-join.xml")
if [[ -n $zero_open ]] && ((zero_open > after_y)); then
  echo "join: the block added above reads below the open line, at $zero_open"
else
  echo "fail: 7:00 reads at '$zero_open' with the line at '$after_y'" >&2
  fail=1
fi
# The page takes the note's order once the line closes.
"$drive" key BACK >/dev/null
"$drive" keyboard down 20 >/dev/null
"$drive" gone "journal line" 20 >/dev/null || { echo "fail: the line never closed" >&2; fail=1; }
"$drive" scroll-to "~8:05" up >/dev/null 2>&1 || true
"$drive" dump "09-settled" >/dev/null
"$drive" shot "09-settled" >/dev/null
zero=$(top_y "7:00" "$run/09-settled.xml")
first=$(top_y "8:05" "$run/09-settled.xml")
if [[ -n $zero && -n $first ]] && ((zero < first)); then
  echo "settled: the block added above reads above the day's first"
else
  echo "fail: 7:00 reads at '$zero' and 8:05 at '$first'" >&2
  fail=1
fi
"$drive" note "$note" after-join >/dev/null

"$drive" log >/dev/null 2>&1 || true
if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: a merge keeps every line, the caret, and the open line's place"
echo "evidence: $run"
