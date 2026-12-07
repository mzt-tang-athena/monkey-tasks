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
# The journey writes nothing. It taps a tick open and closes the sheet,
# and it reads the daily note before and after to prove that.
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
note="Journal/Daily/$day.md"
run=$("$drive" new-run)
echo "run: $run"
echo "day: $day"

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
        exit
      }
    }' | sed -E 's/^\[[0-9]+,([0-9]+)\]$/\1/'
}

title=$(top_y "Tuesday 8" "$run/01-both.xml")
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

if ((fail > 0)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: both kinds of tick, in place, and a tap opens the task"
echo "evidence: $run"
