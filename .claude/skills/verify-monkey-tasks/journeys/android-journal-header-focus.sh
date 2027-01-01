#!/usr/bin/env bash
# Native check on the emulator: the Journal header takes no focus, so
# Android draws no default focus ring around it. Ticket
# 20261207-journal-header-focus-ring.
#
# It opens the Journal by touch. The screen tree must read the header
# before the day's title, as TalkBack reads it. The header node must be
# neither focusable nor clickable. It then presses Tab, which leaves
# touch mode, and Android focuses the first view that takes focus. That
# view must not hold the header's food count. The shot after the Tab is
# the acceptance frame: a ring may sit on a page control there, never
# on the header. Last, a tap on the header must still close an open
# line, since the header's tap is now a gesture, not a press.
#
# The focus check finds the header by its food count, which every build
# has, so a build from before the fix fails it.
#
# Run it on an instance from android-launch.sh with the vault granted:
#
#   journeys/android-journal-header-focus.sh
#
# Evidence lands in a new run folder: a shot and a screen dump per step.
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

fail=0
day=$(adb shell date +%F | tr -d '\r')
day_title=$(date -d "$day" "+%A %-d")
run=$("$drive" new-run)
echo "run: $run"
echo "day title: $day_title"

bad() { echo "fail: $*" >&2; fail=1; }

# One node's open tag from a dump, picked by a pattern on its attributes.
tag_of() { grep -o "<node [^>]*$2[^>]*>" "$1" | sed -n 1p; }
attr_of() { grep -o " $2=\"[^\"]*\"" <<<"$1" | sed -n 1p | cut -d'"' -f2; }
# "left top right bottom" from a bounds attribute.
edges() { tr -c '0-9-' ' ' <<<"$1" | xargs; }
# Exit 0 when box $1 lies inside box $2.
inside() {
  local a b
  read -r -a a <<<"$(edges "$1")"
  read -r -a b <<<"$(edges "$2")"
  ((a[0] >= b[0] && a[1] >= b[1] && a[2] <= b[2] && a[3] <= b[3]))
}

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
sleep 1
"$drive" shot open >/dev/null
"$drive" dump open >/dev/null

stat=$(attr_of "$(tag_of "$run/open.xml" 'content-desc="food today[^"]*"')" bounds)
[[ -n $stat ]] || bad "no food count on the page"
header=$(tag_of "$run/open.xml" 'resource-id="[^"]*journal-header"')
if [[ -z $header ]]; then
  bad "no journal-header node on the page"
else
  echo "header: $(attr_of "$header" bounds) focusable=$(attr_of "$header" focusable) clickable=$(attr_of "$header" clickable)"
  [[ $(attr_of "$header" focusable) == false ]] || bad "the header is focusable"
  [[ $(attr_of "$header" clickable) == false ]] || bad "the header is a press target"
fi

# The header reads first: its food count comes before the day's title.
stat_at=$(grep -n "food today" "$run/open.txt" | sed -n 1p | cut -d: -f1)
title_at=$(grep -n "\"$day_title\"" "$run/open.txt" | sed -n 1p | cut -d: -f1)
if [[ -n $stat_at && -n $title_at && $stat_at -lt $title_at ]]; then
  echo "order: the food count (line $stat_at) reads before '$day_title' (line $title_at)"
else
  bad "the food count does not read before '$day_title'"
fi

"$drive" key TAB >/dev/null
sleep 1
"$drive" shot keyboard-focus >/dev/null
"$drive" dump keyboard-focus >/dev/null
focused=$(tag_of "$run/keyboard-focus.xml" 'focused="true"')
if [[ -z $focused ]]; then
  bad "no view holds focus after Tab, so the check proved nothing"
else
  at=$(attr_of "$focused" bounds)
  echo "keyboard focus: $at desc='$(attr_of "$focused" content-desc)' text='$(attr_of "$focused" text)'"
  if [[ -n $stat ]] && inside "$stat" "$at"; then
    bad "the focused view holds the header's food count"
  fi
fi

"$drive" tap "Tap to write" >/dev/null
"$drive" keyboard up >/dev/null || bad "the keyboard did not rise"
"$drive" wait "journal line" 10 >/dev/null || bad "no open line"
"$drive" shot line-open >/dev/null
"$drive" tap "~food today" >/dev/null
if "$drive" gone "journal line" 5 >/dev/null; then
  echo "header tap: the open line closed"
else
  bad "a tap on the header left the line open"
fi
"$drive" shot header-tapped >/dev/null
"$drive" log >/dev/null
if ((fail)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: the header takes no focus, reads first and closes a line"
echo "evidence: $run"
