#!/usr/bin/env bash
# Release smoke for monkey-tasks on the emulator. Launch, drive and
# cleanup run inside this one script, under one heavy slot and one flock,
# so the lock and the emulator leave together.
# Usage: android-release-smoke.sh <apk> [--background]
. "$(dirname "$0")/android-port.sh" || exit 1
. "$(dirname "$0")/heavy.sh" android-release-smoke "$@" || exit 1
set -u
cd "$(dirname "$0")/../../../.." || exit 1
export ANDROID_VERIFY_PORT=$EMU_PORT
export PATH=$HOME/Android/Sdk/platform-tools:$PATH
SERIAL=emulator-$ANDROID_VERIFY_PORT
S=.claude/skills/verify-monkey-tasks/scripts
D=$S/android-drive.sh
COLOR=$S/android-color.mjs
APK=${1:?apk}
VAULT=/sdcard/Documents/obsidian-vault
PKG=dev.monkey.monkeytasks
cleanup() {
  echo "== cleanup"
  adb -s $SERIAL shell settings put system font_scale 1.0 >/dev/null 2>&1
  adb -s $SERIAL shell settings put secure show_ime_with_hard_keyboard 0 >/dev/null 2>&1
  adb -s $SERIAL shell cmd overlay enable com.android.internal.systemui.navbar.gestural >/dev/null 2>&1
  $S/android-cleanup.sh 2>&1 | tail -1
  adb kill-server >/dev/null 2>&1
}
trap cleanup EXIT
step() { echo "== $*"; }
smoke_fails=0
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; smoke_fails=$((smoke_fails + 1)); }
# Typing reads the field back, so a lost key is a FAIL here, with the two
# strings on the helper's own line, instead of a missing note later.
typed() {
  if $D type "$1" >/dev/null; then
    pass "typed '$1'"
  else
    fail "typing '$1' did not read back, both strings are above"
  fi
}
finish() {
  if [ "$smoke_fails" -eq 0 ]; then
    echo "smoke: pass"
    exit 0
  fi
  echo "smoke: fail ($smoke_fails failed check(s))"
  exit 1
}
alive() {
  if adb -s $SERIAL shell pidof $PKG >/dev/null 2>&1; then pass "app alive after $1"; else fail "app died after $1"; fi
}
note() { adb -s $SERIAL shell "cat '$VAULT/$1'" 2>/dev/null; }
. "$S/smoke-wait.sh"
note_has() {
  local path=$1
  shift
  note "$path" | grep "$@" >/dev/null
}
task_count() { adb -s $SERIAL shell "ls $VAULT/Tasks/ | wc -l" | tr -d '\r'; }
ticked_note_deleted() {
  [ "$(task_count)" -lt "$1" ] && adb -s $SERIAL shell "[ ! -e '$VAULT/$2' ]"
}
inbox_holds() { adb -s $SERIAL shell "grep -l '$1' $VAULT/Inbox/*" 2>/dev/null | grep . >/dev/null; }
tick_time() {
  local logged written
  logged=$(adb -s $SERIAL logcat -v epoch -d -s ReactNativeJS:I | awk -v line="breadcrumb tick $1" 'index($0, line) { at = $1 } END { print at }')
  written=$(adb -s $SERIAL shell "date -r '$VAULT/$2' +%s.%3N" 2>/dev/null | tr -d '\r')
  if [ -n "$logged" ] && [ -n "$written" ]; then
    awk -v a="$logged" -v b="$written" 'BEGIN { printf "INFO: the tick reached the file %.2fs after the app logged it\n", b - a }'
  else
    echo "INFO: the tick's time to the file is unknown"
  fi
}

step "launch"
launch_out=$(FRESH=1 $S/android-launch.sh "$APK" 2>&1) && launch_rc=0 || launch_rc=$?
printf '%s\n' "$launch_out" | tail -2
if [ "$launch_rc" != 0 ]; then
  fail "launch did not reach a task row"
  finish
fi
RUN=$($D run)
echo "run=$RUN"
$D wait "~task-row:" 60 >/dev/null && pass "task rows show" || fail "no task rows"
$D shot s01-lists >/dev/null
$D dump s01-lists >/dev/null
grep -q 'desc="Lists"' "$RUN/s01-lists.txt" && grep -q 'desc="Planner"' "$RUN/s01-lists.txt" && grep -q 'desc="Journal"' "$RUN/s01-lists.txt" \
  && pass "bar names Lists, Planner and Journal" || fail "bar tab names"
grep -q 'desc="Inbox Notes"' "$RUN/s01-lists.txt" && pass "bar names Inbox Notes" || echo "INFO: no Inbox Notes tab"

step "tick a task"
ticked="Tasks/Groceries milk, eggs, oats.md"
$D tap "task-row:Groceries: milk, eggs, oats>>~Groceries" >/dev/null
expect_file "tick wrote completed" "tick did not write completed" note_has "$ticked" "^completed: "
tick_time "Groceries: milk, eggs, oats" "$ticked"
alive "tick"

step "open Completed and delete all completed"
# Today leads the tabs, and a tick leaves Today, so Completed lives on
# Main. The undated "Call Mum" row below is on Main too.
$D tap Main >/dev/null && sleep 1
$D scroll-to "~Completed" >/dev/null 2>&1
$D tap "~Completed" >/dev/null && sleep 1
$D scroll-to "task-row:Groceries: milk, eggs, oats" >/dev/null 2>&1 && pass "Completed opens and shows the tick" || fail "Completed did not open"
$D shot s02-completed >/dev/null
before=$(task_count)
$D tap "list menu" >/dev/null && sleep 1
$D tap "Delete all completed tasks" >/dev/null && sleep 1
$D shot s03-confirm >/dev/null
$D tap "Delete" >/dev/null
expect_file "delete removed done notes" "delete removed nothing" ticked_note_deleted "$before" "$ticked"
echo "task notes: $before before, $(task_count) after"
alive "delete"

step "task sheet opens, drag closes it"
$D scroll-to "task-row:Call Mum" up >/dev/null 2>&1
set -- $($D bounds "task-row:Call Mum") 0 0
$D tap "@600,$2" >/dev/null && sleep 2
$D wait sheet-handle 10 >/dev/null && pass "sheet opens" || fail "sheet did not open"
$D shot s04-sheet >/dev/null
set -- $($D bounds sheet-handle) 0 0
$D swipe "@540,$2" 0 400 250 >/dev/null && sleep 2
alive "sheet drag"
$D has "change list, Main" && fail "sheet still open" || pass "drag closed the sheet"
$D shot s05-sheet-closed >/dev/null

step "journal line and food line"
# 1.5 writes where it sits: a tap opens a line, Return saves it and the
# keyboard going down saves the rest. A line that links a food note
# through @ saves with #food. The seed holds References/oatmeal.md.
adb -s $SERIAL shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null 2>&1
$D tap Journal >/dev/null
day=$(adb -s $SERIAL shell date +%F | tr -d '\r')
stamp=$(date +%H%M%S)
line="Release smoke entry $stamp"
food="[[oatmeal]] with milk $stamp"
if $D wait "Tap to write" 20 >/dev/null; then
  pass "the Journal page opens"
  $D tap "Tap to write" >/dev/null
  $D keyboard up 30 >/dev/null && pass "a tap on the page raises the keyboard" || fail "the journal keyboard did not rise"
  typed "$line"
  $D key ENTER >/dev/null
  $D keyboard up 5 >/dev/null && pass "Return keeps the keyboard up" || fail "the keyboard went down after Return"
  $D key BACK >/dev/null
  $D keyboard down 20 >/dev/null || fail "the journal keyboard did not go down"
  expect_file "journal entry written" "journal entry missing" note_has "Journal/Daily/$day.md" -xF -- "- $line"
  $D shot s06-journal >/dev/null
  $D wait "add entry" 10 >/dev/null && $D tap "add entry" >/dev/null || fail "no add entry on the Journal"
  if $D wait "insert reference oatmeal" 20 >/dev/null; then
    pass "Add opens the reference list"
    typed "oat"
    $D gone "insert reference chinese-steamed-eggs" 10 >/dev/null || fail "the list did not filter to oatmeal"
    $D tap "insert reference oatmeal" >/dev/null
    typed " with milk $stamp"
    $D key BACK >/dev/null
    $D keyboard down 20 >/dev/null || fail "the food keyboard did not go down"
    expect_file "food line written with #food" "food entry missing" note_has "Journal/Daily/$day.md" -xF -- "- $food #food"
  else
    fail "Add listed no references"
  fi
  note "Journal/Daily/$day.md" | tail -2 | grep -q '!\[\[daily.base\]\]' && pass "embed stays last" || fail "embed moved"
  $D shot s06b-journal-food >/dev/null
else
  fail "the Journal page did not open"
fi
adb -s $SERIAL shell settings put secure show_ime_with_hard_keyboard 0 >/dev/null 2>&1
alive "journal"

step "inbox notes"
if $D tap "Inbox Notes" >/dev/null 2>&1; then
  sleep 2
  $D dump s07a-inbox >/dev/null
  cards=$(grep -c 'note-card:' "$RUN/s07a-inbox.txt")
  echo "note cards on screen: $cards"
  [ "$cards" -gt 0 ] && pass "inbox lists notes" || fail "inbox shows no notes"
  $D shot s07a-inbox >/dev/null
  n0=$(adb -s $SERIAL shell "ls $VAULT/Inbox/ | wc -l" | tr -d '\r')
  $D tap "add note" >/dev/null && sleep 1
  $D tap "note text" >/dev/null 2>&1
  typed "Release smoke note"
  $D shot s07b-composer >/dev/null
  $D tap "save note" >/dev/null
  expect_file "captured note lands in Inbox/" "captured note missing" inbox_holds "Release smoke note"
  n1=$(adb -s $SERIAL shell "ls $VAULT/Inbox/ | wc -l" | tr -d '\r')
  echo "inbox notes: $n0 before, $n1 after"
  $D shot s07c-inbox-after >/dev/null
  captured=$(adb -s $SERIAL shell "grep -l 'Release smoke note' $VAULT/Inbox/*" 2>/dev/null | tr -d '\r' | head -1)
  captured=${captured##*/}
  if $D tap "note-card:$captured" >/dev/null && $D wait "note body" 20 >/dev/null; then
    pass "a tap on a card opens the note"
    $D tap "note body" >/dev/null
    typed " and edit $stamp"
    $D shot s07d-note >/dev/null
    $D tap "save note" >/dev/null
    $D wait "add note" 20 >/dev/null && pass "save goes back to the Inbox" || fail "save did not go back to the Inbox"
    note "Inbox/$captured" | grep -qF "Release smoke note and edit $stamp" && pass "the note file holds the old and the typed text" || fail "the note file does not hold the old and the typed text"
  else
    fail "a tap on a card did not open the note"
    $D shot s07d-note >/dev/null
    $D tap "cancel editing" >/dev/null 2>&1 || true
  fi
  alive "inbox"
else
  echo "SKIP: no Inbox Notes tab in this build"
fi

step "a font size change keeps the tabs working"
recreate_with_font_scale() {
  adb -s $SERIAL logcat -b events -c >/dev/null 2>&1
  adb -s $SERIAL shell settings put system font_scale "$1" >/dev/null
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    adb -s $SERIAL logcat -b events -d 2>/dev/null | grep wm_on_create_called | grep -q "$PKG.MainActivity" && return 0
    sleep 1
  done
  return 1
}
journal_opens_after_font_scale() {
  recreate_with_font_scale "$1" || { fail "font size $1 did not recreate the activity"; return 1; }
  $D wait "~task-row:" 60 >/dev/null || { fail "no task row after font size $1"; return 1; }
  $D tap Journal >/dev/null
  $D wait "Tap to write" 20 >/dev/null || { fail "the Journal tab did not open after font size $1"; return 1; }
}
adb -s $SERIAL shell settings put system font_scale 1.0 >/dev/null
$D restart >/dev/null 2>&1
tabs_survive_relaunches=yes
for scale in 1.15 1.0 1.15 1.0 1.15 1.0; do
  journal_opens_after_font_scale $scale || { tabs_survive_relaunches=no; break; }
done
$D shot s07d-font-size >/dev/null
if [ "$tabs_survive_relaunches" = yes ]; then
  pass "the Journal tab opens after each of 6 font size changes"
else
  adb -s $SERIAL shell settings put system font_scale 1.0 >/dev/null
  $D restart >/dev/null 2>&1
fi
alive "font size change"

step "a typed capture survives a font size change"
draft="Release smoke draft $(date +%H%M%S)"
$D tap Lists >/dev/null && $D wait "~task-row:" 60 >/dev/null
$D tap "add task" >/dev/null && $D wait "send task" 10 >/dev/null
typed "$draft"
recreate_with_font_scale 1.15 || fail "font size 1.15 did not recreate the activity"
$D wait "send task" 60 >/dev/null && $D wait "~$draft" 10 >/dev/null \
  && pass "the capture came back with its text" || fail "the capture text is gone"
$D shot s07e-draft >/dev/null
$D tap "send task" >/dev/null
sent=$SECONDS
until landed=$(adb -s $SERIAL shell "ls '$VAULT/Dock/'" 2>/dev/null | grep -F -- "$draft") \
  || [ $((SECONDS - sent)) -ge 20 ]; do sleep 1; done
[ -n "$landed" ] && pass "the capture saved within $((SECONDS - sent)) s" \
  || fail "the capture did not save in $((SECONDS - sent)) s"
recreate_with_font_scale 1.0 || fail "font size 1.0 did not recreate the activity"
$D wait "~task-row:" 60 >/dev/null
$D has "send task" >/dev/null 2>&1 && fail "a sent capture came back" || pass "a sent capture stays gone"
alive "typed capture"

step "backups leave the draft files out"
aapt=$(ls -d "$HOME"/Android/Sdk/build-tools/*/aapt2 | sort -V | tail -1)
for rules in secure_store_backup_rules secure_store_data_extraction_rules; do
  file=$("$aapt" dump resources "$APK" 2>/dev/null | grep -A1 "xml/$rules\$" | sed -n 's/.*(file) \([^ ]*\) .*/\1/p')
  domains=$("$aapt" dump xmltree --file "$file" "$APK" 2>/dev/null \
    | grep -o 'domain="[^"]*"' | sort -u)
  [ "$domains" = 'domain="sharedpref"' ] \
    && pass "$rules names shared preferences only" || fail "$rules names '${domains:-nothing}'"
done

step "planner day split reaches both edges"
$D tap Planner >/dev/null && sleep 2
$D wait "resize timeline" 10 >/dev/null && pass "split grip shows" || fail "no split grip"
set -- $($D bounds "resize timeline") 0 0; y0=$2
$D swipe "resize timeline" 0 -2000 600 >/dev/null && sleep 1
set -- $($D bounds "resize timeline") 0 0; yup=$2
$D swipe "resize timeline" 0 2000 600 >/dev/null && sleep 1
set -- $($D bounds "resize timeline") 0 0; ydown=$2
echo "grip y: start $y0, after up $yup, after down $ydown"
[ "$yup" -lt "$y0" ] && [ "$ydown" -gt "$y0" ] && pass "split travels both ways" || fail "split did not travel"
$D shot s07-planner >/dev/null
alive "split drag"

step "theme switch"
# Settings sits in the command pane since #168, so the planner's gear tap
# finds nothing. Open the pane from the bar's Add button, which the
# operator's 2026-11-24 design gives every tab, and take its own Settings
# row. Every tap looks its node up on the current screen, so a handle the
# app has lost fails this step once instead of passing.
if $D swipe "add task" 0 200 300 >/dev/null && $D wait command-search 20 >/dev/null; then
  pass "the Add button's swipe down opens the command pane"
  if $D tap Settings >/dev/null && $D wait settings-screen 20 >/dev/null; then
    pass "the pane's Settings row opens Settings"
    $D shot s08-settings >/dev/null
    if $D scroll-to Midnight >/dev/null 2>&1 && $D tap Midnight >/dev/null; then
      pass "the picker takes Midnight"
      sleep 1
      $D shot s08-midnight >/dev/null
      $D dump s08-midnight >/dev/null
      before=$(node "$COLOR" "$RUN/s08-settings.png" | awk '{print $NF}')
      after=$(node "$COLOR" "$RUN/s08-midnight.png" | awk '{print $NF}')
      echo "mean luma: settings $before, midnight $after"
      if [ "$after" -lt $((before - 60)) ]; then
        pass "the theme repainted the screen: luma $before to $after"
      else
        fail "the theme repainted nothing: luma $before to $after"
      fi
    else
      fail "the picker lists no Midnight"
    fi
    $D tap back >/dev/null && sleep 1
    $D shot s09-planner-midnight >/dev/null
  else
    fail "the pane's Settings row opens no Settings"
  fi
else
  fail "the Add button's swipe opens no command pane"
fi
alive "theme switch"

step "the Add button's swipe down opens the command pane"
$D tap Lists >/dev/null && sleep 1
$D wait "~task-row:" 60 >/dev/null
# 1.3 moves the opener to the bar's Add button: a swipe down on it opens
# the pane, and the bar's empty middle carries nothing. The finger stops
# at the window's edge, so the swipe is short and the button's own commit
# (24pt) is what it must clear.
$D swipe "add task" 0 200 300 >/dev/null
if $D wait command-search 10 >/dev/null 2>&1; then
  pass "a swipe down on the Add button opens the pane"
else
  fail "the Add button's swipe down opened no pane"
fi
$D shot s10-pane >/dev/null
$D dump s10-pane >/dev/null
commands=$(grep -c 'id="command:' "$RUN/s10-pane.txt")
echo "command rows on screen: $commands"
[ "$commands" -gt 0 ] && pass "the pane lists commands" || fail "the pane lists no commands"
$D tap "close commands" >/dev/null 2>&1 || $D key BACK >/dev/null 2>&1
$D gone command-search 10 >/dev/null && pass "the pane closes" || fail "the pane stayed open"
alive "command pane"

step "the task editor clears three-button navigation"
nav_mode() { adb -s $SERIAL shell settings get secure navigation_mode 2>/dev/null | tr -d '\r'; }
set_nav() {
  adb -s $SERIAL shell cmd overlay enable "com.android.internal.systemui.navbar.$1" >/dev/null 2>&1
  adb -s $SERIAL shell cmd overlay disable "com.android.internal.systemui.navbar.$2" >/dev/null 2>&1
  for _ in 1 2 3 4 5 6 7 8 9 10; do
    [ "$(nav_mode)" = "$3" ] && return 0
    sleep 1
  done
  return 1
}
set_nav threebutton gestural 0 && pass "three-button navigation on" || fail "three-button navigation did not take"
$D restart >/dev/null 2>&1
$D wait "~task-row:" 60 >/dev/null
$D tap "~task-row:" >/dev/null && pass "a row picked from the screen opens the editor" || fail "no row on screen to open"
$D wait sheet-handle 20 >/dev/null && pass "the editor shows" || fail "the editor did not show"
sleep 1
$D shot s11-editor-three-button >/dev/null
$D dump s11-editor-three-button >/dev/null
read -r _ _ _ _ _ sheet_bottom < <($D bounds sheet-dock 2>/dev/null)
read -r _ _ _ nav_top _ _ < <($D bounds navigationBarBackground 2>/dev/null)
echo "editor bottom ${sheet_bottom:-none}, nav bar top ${nav_top:-none}"
if [ -n "$sheet_bottom" ] && [ -n "$nav_top" ] && [ "$sheet_bottom" -lt "$nav_top" ]; then
  pass "the editor clears the nav bar by $((nav_top - sheet_bottom))px"
else
  fail "the editor sits under the nav bar, or a bound is missing"
fi
alive "three-button editor"
$D key BACK >/dev/null
sleep 1
set_nav gestural threebutton 2 && pass "gesture navigation back on" || fail "gesture navigation did not come back"

step "log"
$D log s12-log >/dev/null
n=$(grep -E "FATAL EXCEPTION" -A1 "$RUN/s12-log.log" 2>/dev/null | grep -c "$PKG")
[ "$n" = 0 ] && pass "no app crash in the log" || fail "$n app crashes in the log"

step "the editor keyboard journey"
J=.claude/skills/verify-monkey-tasks/journeys/android-editor-keyboard.sh
keyboard_out=$($J 1 2>&1) && keyboard_rc=0 || keyboard_rc=$?
printf '%s\n' "$keyboard_out" | tail -8
[ "$keyboard_rc" = 0 ] && pass "the keyboard journey passed" || fail "the keyboard journey failed"
keyboard_run=$(printf '%s\n' "$keyboard_out" | sed -n 's/^evidence: //p' | tail -1)

step "done $RUN"
echo "keyboard run=${keyboard_run:-none}"
finish
