#!/usr/bin/env bash
# Native check on the emulator: every vault write runs in one lane, so a
# reminder press and a tap on one task never write at once, per runtime
# path (ADR 20261210-how-the-app-writes-the-vault, step 1).
#
# Each phase seeds a repeating task due in three minutes, waits for its
# reminder, presses Done, and checks one next note and one numbered lane
# sequence in the app log. The log line is `breadcrumb lane #N ...`; a
# press caller leaves `breadcrumb press listener` or `press headless`.
#
#   open    the app is in front. Press Done, then tick the row in Lists
#           at once. The `_layout.tsx` listener runs the press.
#   back    the app sits behind the launcher. Press Done. The headless
#           task and the live listener each get the press, and it acts
#           once. Bring the app forward and tick the row at once.
#   killed  the app is killed. Press Done and wait for the headless host
#           to enter the lane, then open the app. The screen takes the
#           host over and its first read shows the changed note.
#
# Needs an instance from android-launch.sh. The vault keeps its probe
# notes, so a second run starts from a clean tray.
#
#   journeys/android-one-lane.sh
#
# Evidence lands in a new run folder: a shot at each step, the app log
# with the lane sequence, and the notes before and after each press.
set -euo pipefail
drive="$(dirname "$0")/../scripts/android-drive.sh"
press="$(dirname "$0")/../scripts/android-press.sh"
source "$(dirname "$0")/../scripts/android-env.sh"

tasks="$VAULT_DIR/Tasks"
run=$("$drive" new-run)
tag=$(adb shell date +%H%M | tr -d '\r')
for key in window_animation_scale transition_animation_scale animator_duration_scale; do
  adb shell settings put global "$key" 0
done
trap 'animations 1' EXIT

fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }
device_date() { adb shell date -d "@$1" +%Y-%m-%dT%H:%M | tr -d '\r'; }
note_text() { adb shell "cat '$tasks/$1.md'" | tr -d '\r'; }
note_exists() { adb shell "test -f '$tasks/$1.md' && echo yes || echo no" | tr -d '\r'; }
note_count() { adb shell ls "$tasks" | tr -d '\r' | grep -c "^$1" || true; }
in_tray() { adb shell dumpsys notification --noredact | grep -c "NotificationRecord(.*${1// /%2520}.md:" || true; }

start_app() {
  collapse_shade
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
}

# Open the app and tap the row in one device-side turn. The window takes
# about 0.6 s to accept a touch, and an adb round trip between the two
# would put the tap past the press's first read.
start_and_tap() {
  local at=$1 x y
  read -r x y _ <"$at"
  collapse_shade
  adb shell "monkey -p $PKG -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; sleep 0.6; input tap $x $y"
}

home_app() {
  adb shell cmd statusbar collapse
  adb shell input keyevent HOME
  sleep 2
  adb shell dumpsys activity activities | grep -q "topResumedActivity.*nexuslauncher" ||
    fail "the launcher never came to the front"
}

kill_app() {
  home_app
  adb shell am kill "$PKG"
  sleep 2
  [[ -z "$(adb shell pidof "$PKG" | tr -d '\r')" ]] || fail "the app survived am kill"
}

grab_log() {
  "$drive" log "$1" >/dev/null
  echo "$run/$1.log"
}

# The lane's numbered breadcrumbs in this phase's log, one per job.
lane_lines() { grep -o 'breadcrumb lane #[0-9]*' "$1" || true; }

expect_sequence() {
  local log=$1 jobs=$2 phase=$3 got
  got=$(lane_lines "$log" | wc -l | tr -d ' ')
  [[ "$got" -eq "$jobs" ]] || fail "$phase left $got lane jobs, wanted $jobs"
  local last=0 n
  while read -r n; do
    [[ -n "$n" ]] || continue
    ((n == last + 1)) || fail "$phase's lane numbers jump: $n after $last"
    last=$n
  done < <(lane_lines "$log" | sed 's/.*#//')
}

seed() {
  local name=$1 file="$run/seed-$1.md"
  local due
  due=$(device_date $(( $(adb shell date +%s | tr -d '\r') + 180 )))
  {
    printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-25\ntitle: %s\ndue: %s\nrecurrence: FREQ=DAILY\n' "$name" "$due"
    printf 'reminders:\n  - %s\n---\nProbe body.\n' "$due"
  } >"$file"
  adb push "$file" "$tasks/$name.md" >/dev/null
  echo "$due"
}

# The row's tick target, found before the shade covers the app, so the
# tap lands without waiting for a dump. On Today a press on the row's
# circle ticks it (android-today-tick.sh does the same). The row can sit
# at the list's end, under the bottom bar's margin, so this takes the
# first point it can reach rather than insisting on scroll-to's clearance.
row_point() {
  local name=$1 x y
  "$drive" wait "task-row:$name" 30 >/dev/null || fail "no row for $name"
  read -r x y _ < <("$drive" bounds "$name") || fail "no tick target on $name"
  if (( y > 2090 )); then
    adb shell input swipe 540 1900 540 1500 300
    sleep 0.5
    read -r x y _ < <("$drive" bounds "$name") || true
  fi
  printf '%s %s\n' "$x" "$y" >"$run/tick-$name.txt"
  echo "$run/tick-$name.txt"
}

tap_at() {
  local at
  read -r at <"$1"
  read -r x y _ <<<"$at"
  adb shell input tap "$x" "$y"
}

# A tap sent while the shade closes is dropped, and the app regains the
# focus before the panel is gone. Wait for the panel's window to report
# itself hidden, then tap.
wait_panel_gone() {
  local limit=$((SECONDS + 10)) visible
  while :; do
    visible=$(adb shell dumpsys window windows |
      grep -A 30 'Window{.*NotificationShade}' |
      grep -m1 'isVisible=' | tr -d '\r')
    [[ -z "$visible" || "$visible" == *"isVisible=false"* ]] && return 0
    ((SECONDS < limit)) || fail "the notification shade never closed"
    sleep 0.1
  done
}

# The shade's close animation is long enough to swallow the tap, so the
# run turns window animation off and back on at the end.
animations() {
  local scale=$1 key
  for key in window_animation_scale transition_animation_scale animator_duration_scale; do
    adb shell settings put global "$key" "$scale"
  done
}

# How many notes the vault holds as done, to catch a tap that lands on
# another row.
completed_count() {
  adb shell "grep -l '^completed:' $tasks/*.md 2>/dev/null | wc -l" | tr -d '\r '
}

begin_phase() {
  local name=$1
  adb logcat -c
  adb shell "rm -f $tasks/Probe*"
  seed "$name" >/dev/null
  "$drive" restart >/dev/null
  "$drive" tap Today >/dev/null
  if ! "$drive" wait "task-row:$name" 30 >/dev/null; then
    "$drive" dump "no-row-$name" >/dev/null 2>&1 || true
    fail "the app shows no row for $name"
  fi
  sleep 6
  "$drive" shot "$name-before" >/dev/null
}

wait_reminder() {
  local name=$1 limit=$((SECONDS + 420))
  until [[ $(in_tray "$name") -gt 0 ]]; do
    ((SECONDS < limit)) || fail "no reminder for $name"
    sleep 5
  done
}

# One press done, and the repeat's one next note.
check_next_note() {
  local name=$1 phase=$2 next limit=$((SECONDS + 240))
  until [[ "$(note_text "$name")" == *completed:* ]]; do
    ((SECONDS < limit)) || fail "$phase never completed $name"
    sleep 2
  done
  next=$(adb shell ls "$tasks" | tr -d '\r' | grep "^$name " | head -1)
  [[ -n "$next" ]] || fail "$phase made no next note"
  "$drive" note "Tasks/$name.md" "$phase-done" >/dev/null
  "$drive" note "Tasks/$next" "$phase-next" >/dev/null
  grep -q '^completed:' "$run/note-$phase-done.md" || fail "$phase did not complete $name"
  grep -q "^recurrence previous: \"\?\[\[$name\]\]\"\?$" "$run/note-$phase-next.md" ||
    fail "$phase's next note does not link back to $name"
}

# The app opened mid-press: its first read must already show the tick.
check_completed_row() {
  local name=$1 phase=$2 found=""
  # The screen opened during the press, so the app's first read is the
  # one under test: it must already hold the tick. The row's checkbox
  # says checked, wherever its section scrolled to.
  "$drive" wait "~task-row:" 120 >/dev/null || fail "$phase's app never drew a row"
  "$drive" tap Main >/dev/null
  for try in 1 2 3; do
    if "$drive" scroll-to "task-row:$name" down >/dev/null 2>&1; then
      found=1
      break
    fi
    "$drive" scroll-to "~COMPLETED" down >/dev/null ||
      fail "$phase's list never showed Completed"
    "$drive" tap "~COMPLETED" >/dev/null
  done
  [[ -n "$found" ]] || fail "$phase's first read did not show $name"
  "$drive" dump "$phase-state" >/dev/null
  if ! grep -o "<node[^>]*CheckBox[^>]*content-desc=\"$name\"[^>]*>" \
    "$run/$phase-state.xml" | grep -q 'checked="true"'; then
    fail "$phase's first read showed $name as open"
  fi
  "$drive" shot "$phase-completed" >/dev/null
}

# Phase 1: a screen in front. The listener runs the press, and the tap
# lands in the same second.
open_name="Probe Lane Open $tag"
begin_phase "$open_name"
tick=$(row_point "$open_name")
score=$(completed_count)
wait_reminder "$open_name"
"$press" "$open_name" Done open >/dev/null || fail "could not press Done on $open_name"
adb shell cmd statusbar collapse
wait_panel_gone
tap_at "$tick"
check_next_note "$open_name" open
[[ $(completed_count) -eq $((score + 1)) ]] ||
  fail "the open tap marked another note done"
log=$(grab_log open)
grep -q 'breadcrumb press listener' "$log" || fail "no listener caller in the open log"
grep -q 'breadcrumb press headless' "$log" && fail "a headless press ran with a screen in front"
grep -q 'breadcrumb lane' "$log" || fail "no lane job in the open log"
expect_sequence "$log" 2 open
"$drive" shot open-after >/dev/null

# Phase 2: the app in the background. Both the headless task and the
# live listener get the press; the claim file lets it act once.
back_name="Probe Lane Back $tag"
begin_phase "$back_name"
tick=$(row_point "$back_name")
score=$(completed_count)
home_app
wait_reminder "$back_name"
"$press" "$back_name" Done back >/dev/null || fail "could not press Done on $back_name"
start_and_tap "$tick"
sleep 1
"$drive" dump back-after-tap >/dev/null || true
"$drive" shot back-after-tap >/dev/null || true

# On this emulator a touch sent as the screen comes forward is dropped,
# and by the time the list takes input the press has landed and the row
# sits under Completed. So this run taps the row where it is: an open
# row is a tick, and a completed one is an untick that takes the press's
# next note back. A tick after it leaves one next note.
back_action=""
tap_in_list() {
  local name=$1
  "$drive" wait "~task-row:" 30 >/dev/null || fail "back's app never came forward"
  "$drive" tap Main >/dev/null
  if "$drive" scroll-to "task-row:$name" up >/dev/null; then
    back_action=tick
  else
    "$drive" scroll-to "~COMPLETED" down >/dev/null ||
      fail "back shows no Completed header"
    "$drive" has "task-row:$name" || "$drive" tap "~COMPLETED" >/dev/null
    "$drive" scroll-to "task-row:$name" down >/dev/null ||
      fail "no row for $name after the press"
    back_action=untick
  fi
  "$drive" tap "$name" >/dev/null || fail "no row for $name after the press"
}

if ! adb logcat -d | grep -q "breadcrumb tick $back_name"; then
  tap_in_list "$back_name"
  if [[ $back_action == untick ]]; then
    for _ in $(seq 1 20); do
      grep -q '^completed:' <<<"$(note_text "$back_name")" || break
      sleep 0.3
    done
  fi
fi
if ! grep -q '^completed:' <<<"$(note_text "$back_name")"; then
  "$drive" tap Today >/dev/null
  "$drive" wait "task-row:$back_name" 20 >/dev/null ||
    fail "no row to tick again for $back_name"
  "$drive" tap "$back_name" >/dev/null || fail "could not tick $back_name again"
fi
log=$(grab_log back-steps)
"$drive" dump back-after-tick >/dev/null || true
"$drive" shot back-after-tick >/dev/null || true
check_next_note "$back_name" back
[[ $(completed_count) -eq $((score + 1)) ]] ||
  fail "the background tap marked another note done"
grep -q 'breadcrumb press headless' "$log" || fail "no headless caller in the background log"
grep -q 'breadcrumb press listener' "$log" || fail "no listener caller in the background log"
# The press starts in the live host, and the task read it meets waits
# for the lane instead of reading mid-write.
grep -q 'breadcrumb read waited for the lane' "$log" ||
  fail "the background read never waited for the lane"
[[ $(grep -c 'breadcrumb lane .* press done' "$log") -eq 1 ]] ||
  fail "the background press ran more than one lane job"
jobs=$(lane_lines "$log" | wc -l | tr -d ' ')
(( jobs >= 2 )) || fail "the background tap never entered the lane"
expect_sequence "$log" "$jobs" back
"$drive" shot back-after >/dev/null

# Phase 3: the app killed. The headless host runs the press first, and
# the screen that opens takes it over. One write lands, and the first
# read shows the changed note. The app takes about two seconds to open,
# so that read lands after this press; the background phase is the one
# where a read meets the lane.
killed_name="Probe Lane Killed $tag"
begin_phase "$killed_name"
kill_app
wait_reminder "$killed_name"
"$press" "$killed_name" Done killed >/dev/null || fail "could not press Done on $killed_name"

# Open the app only after the headless host has entered the lane, so
# this is the path the ADR names. Opening at once starts a fresh main
# first, and the press runs through its listener instead.
live="$run/killed-live.log"
headless=$((SECONDS + 60))
# Read into a file: a piped grep -q can close the pipe early, and
# pipefail would then fail the loop on a line it just found.
until adb logcat -d -t 500 >"$live" 2>/dev/null &&
  grep -q 'breadcrumb lane .* press done' "$live"; do
  ((SECONDS < headless)) ||
    fail "the headless host never entered the lane for $killed_name"
  sleep 0.5
done
grep -q 'breadcrumb press headless' "$live" ||
  fail "the headless task never ran the killed press"

start_app
check_next_note "$killed_name" killed
log=$(grab_log killed)
grep -q 'breadcrumb press headless' "$log" || fail "no headless caller in the killed log"
# Opening the app can hand the same stored press to the listener. The
# claim file stops it, so the lane still holds one job for the press.
expect_sequence "$log" 1 killed
check_completed_row "$killed_name" killed

echo "pass: press and tick on one task per runtime path, one next note, one lane sequence"
echo "evidence: $run"
