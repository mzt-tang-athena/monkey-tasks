#!/usr/bin/env bash
# Native check on the emulator: drag the day split's grabber to both
# limits by touch, and read the pane heights from the screen tree at
# each one. Each pane keeps one 44pt row (motion.split.minPane), so the
# timeline is 44pt at the top limit and the list is 44pt at the bottom
# one. It drags the grabber back to where it found it, so the journey
# can run again. Needs an instance from android-launch.sh.
#
#   journeys/android-day-split-range.sh
#
# Evidence lands in a new run folder: a shot and a screen tree at each
# limit (top-limit, bottom-limit) and at the start and end, and
# panes.txt with each pane's height in px and pt.
set -euo pipefail
here="$(dirname "$0")"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"
grip="~resize timeline"
toggle="~task source:"
floor=44

density=$(adb shell wm density | tr -d '\r' | grep -oE '[0-9]+$' | tail -1)

pane_px() {
  local at top bottom
  at=$(node "$UI" "$1" find "$2") || { echo "no $2 in $1" >&2; exit 1; }
  read -r _ _ _ top _ bottom <<<"$at"
  echo $((bottom - top))
}

measure() {
  local name=$1 xml top bottom
  "$drive" shot "$name" >/dev/null
  xml=$("$drive" dump "$name")
  top=$(pane_px "$xml" day-split:top)
  bottom=$(pane_px "$xml" day-split:bottom)
  awk -v n="$name" -v t="$top" -v b="$bottom" -v d="$density" 'BEGIN {
    printf "%s: top %d px (%.1f pt), bottom %d px (%.1f pt)\n", n, t, t * 160 / d, b, b * 160 / d
  }' | tee -a "$run/panes.txt"
}

at_floor() {
  local name=$1 pane=$2 px
  px=$(pane_px "$run/$name.xml" "day-split:$pane")
  if ! awk -v px="$px" -v d="$density" -v f="$floor" 'BEGIN {
    pt = px * 160 / d; exit !(pt >= f - 1 && pt <= f + 1)
  }'; then
    echo "the $pane pane is $px px at density $density at the $name, not ${floor}pt" >&2
    echo "evidence: $run" >&2
    exit 1
  fi
}

grip_y() { "$drive" bounds "$grip" | awk '{ print $2 }'; }

run=$("$drive" new-run)
echo "density: $density dpi" >"$run/panes.txt"
"$drive" tap Planner >/dev/null
"$drive" tap Day >/dev/null
"$drive" wait "$grip" 20 >/dev/null
# The hide persists, so a run may start with the task half hidden.
if ! "$drive" has "$toggle"; then
  "$drive" tap "$grip" >/dev/null
fi
"$drive" wait "$toggle" 20 >/dev/null
# The split paints once before its layout report. Let it settle.
sleep 1
start=$(grip_y)
measure start

"$drive" swipe "$grip" 0 -"$SCREEN_H" 600 >/dev/null
sleep 1
measure top-limit
at_floor top-limit top

"$drive" swipe "$grip" 0 "$SCREEN_H" 600 >/dev/null
sleep 1
measure bottom-limit
at_floor bottom-limit bottom

back=$((start - $(grip_y)))
if ((back < -20 || back > 20)); then
  "$drive" swipe "$grip" 0 "$back" 600 >/dev/null
  sleep 1
fi
measure end
"$drive" log >/dev/null
echo "pass: the day split reached a ${floor}pt top pane and a ${floor}pt bottom pane by touch"
echo "evidence: $run"
