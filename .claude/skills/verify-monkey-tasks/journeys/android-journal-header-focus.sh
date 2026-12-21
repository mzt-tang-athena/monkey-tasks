#!/usr/bin/env bash
# Native check on the emulator: the Journal header takes no focus, so
# Android draws no default focus ring around it. Ticket
# 20261207-journal-header-focus-ring.
#
# It opens the Journal by touch and keeps a shot. It then presses Tab,
# which leaves touch mode, and Android gives focus to the first view
# that takes it. That view must sit in the page, not in the header. The
# screen tree must read the header first, as TalkBack does: the food
# count comes before the page's "Tap to write".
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
run=$("$drive" new-run)
echo "run: $run"

bad() { echo "fail: $*" >&2; fail=1; }

# One node's open tag from a dump, picked by a pattern on its attributes.
tag_of() { grep -o "<node [^>]*$2[^>]*>" "$1" | head -1; }
attr_of() { grep -o " $2=\"[^\"]*\"" <<<"$1" | head -1 | cut -d'"' -f2; }

"$drive" restart >/dev/null 2>&1
"$drive" wait "~task-row:" 60 >/dev/null || { echo "no task row" >&2; exit 1; }
"$drive" tap "Journal" >/dev/null
"$drive" wait "Tap to write" 20 >/dev/null || { echo "the page did not open" >&2; exit 1; }
sleep 1
"$drive" shot open >/dev/null
"$drive" dump open >/dev/null

header=$(tag_of "$run/open.xml" 'resource-id="[^"]*journal-header"')
if [[ -z $header ]]; then
  bad "no journal-header node on the page"
else
  box=$(attr_of "$header" bounds)
  echo "header: $box focusable=$(attr_of "$header" focusable) clickable=$(attr_of "$header" clickable)"
  [[ $(attr_of "$header" focusable) == false ]] || bad "the header is focusable"
  [[ $(attr_of "$header" clickable) == false ]] || bad "the header is a press target"
fi

# The header reads first: its food count is listed before the page.
stat_at=$(grep -n "food today" "$run/open.txt" | head -1 | cut -d: -f1)
write_at=$(grep -n '"Tap to write"' "$run/open.txt" | head -1 | cut -d: -f1)
if [[ -n $stat_at && -n $write_at && $stat_at -lt $write_at ]]; then
  echo "order: the food count (line $stat_at) reads before Tap to write (line $write_at)"
else
  bad "the food count does not read before Tap to write"
fi

"$drive" key TAB >/dev/null
sleep 1
"$drive" shot keyboard-focus >/dev/null
"$drive" dump keyboard-focus >/dev/null
focused=$(tag_of "$run/keyboard-focus.xml" 'focused="true"')
if [[ -z $focused ]]; then
  echo "keyboard focus: no view holds focus"
else
  at=$(attr_of "$focused" bounds)
  echo "keyboard focus: $at desc='$(attr_of "$focused" content-desc)' text='$(attr_of "$focused" text)'"
  [[ -n ${box:-} && $at == "$box" ]] && bad "the header took keyboard focus"
fi

"$drive" tap "~food today" >/dev/null
"$drive" log >/dev/null
if ((fail)); then
  echo "evidence: $run" >&2
  exit 1
fi
echo "pass: the header takes no focus and reads first"
echo "evidence: $run"
