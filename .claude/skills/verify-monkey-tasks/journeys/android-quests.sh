#!/usr/bin/env bash
# Native check on the emulator: quests in the planner and Today, the
# Kind chip round trip, the Quests switch, and a timed quest that never
# rings. Needs an instance from android-launch.sh.
#
# It seeds four quests beside the sample tasks, keeps frames of Week,
# Month, Day and Today at 360dp, turns a task into a quest, back to a
# task and then a deed, runs vault-check on each written note, hides the
# quests in Settings and checks the month cell's accessible name.
#
# The last check pushes a quest due two minutes out with no reminders,
# waits three minutes, and asserts the notification tray holds none.
#
#   journeys/android-quests.sh
#
# Evidence lands in a new run folder: shots and frame grids, the note
# after each kind switch, and the vault-check output.
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
source "$here/android-env.sh"
repo="$(cd "$(dirname "$0")/../../../.." && pwd)"
vault="$VAULT_DIR"
quests="$vault/Dock"
tasks="$vault/Tasks"

run=$("$drive" new-run)
fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }
in_tray() {
  adb shell dumpsys notification --noredact |
    grep -c "NotificationRecord(.*${1// /%2520}.md:" || true
}

seed_quest() {
  local name=$1 due=$2 file="$run/seed-${1// /-}.md"
  printf -- '---\nkind: "[[quests]]"\ncreated: 2026-10-01\ndue: %s\nrecurrence: FREQ=WEEKLY\n---\n' "$due" >"$file"
  adb push "$file" "$quests/$name.md" >/dev/null
}

adb shell "mkdir -p '$quests'"
seed_quest "Figure drawing" "2026-10-26T19:00"
seed_quest "Board game night" "2026-10-27T20:00"
seed_quest "Pottery drop-in" "2026-10-29T17:00"
seed_quest "Open studio" "2026-10-30T10:00"
seed_quest "Climbing social" "2026-10-31T09:00"
"$drive" restart >/dev/null

# 360dp: the Pixel 7 runs at 420dpi, so 480dpi gives a 360dp window.
adb shell wm density 480 >/dev/null
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null

"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" frames week-quests 1.2 true >/dev/null
"$drive" shot week-360 >/dev/null
"$drive" has "week-quest-ring:2026-10-26" || fail "Monday leaves no quest ring"
"$drive" has "week-quest-mark:Climbing social" || fail "Saturday draws no quest chip"
"$drive" dump week-360 >/dev/null

"$drive" tap Month >/dev/null
"$drive" wait "month-title" 20 >/dev/null
"$drive" shot month-360 >/dev/null
"$drive" dump month-360 >/dev/null
grep -q "3 tasks, 1 quest" "$run/month-360.xml" ||
  fail "the month cell does not count tasks and quests apart"

adb shell wm density reset >/dev/null
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null

"$drive" tap Day >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null
"$drive" tap "Thu 29" >/dev/null
"$drive" wait "optional-group" 20 >/dev/null
"$drive" has "task-row:Pottery drop-in" || fail "the picked day shows no quest"
"$drive" frames day-optional 1.2 true >/dev/null
"$drive" shot day-optional >/dev/null

"$drive" tap Today >/dev/null
"$drive" wait "task-row:Figure drawing" 20 >/dev/null
"$drive" frames today-optional 1.2 true >/dev/null
"$drive" shot today-optional >/dev/null

# The Kind chip: a task with a due becomes a quest, then a task, then
# a deed. Each write is checked with the contracts binary.
check_note() {
  local name=$1 out="$run/vault-check-${2}.txt" tmp
  tmp=$(mktemp -d)
  note "$tasks/$name.md" >"$run/note-$2.md"
  node "$repo/contracts/packages/schemas/dist/vault-check-bin.js" \
    --stdin --path "Dock/$name.md" --vault "$tmp" --block \
    <"$run/note-$2.md" >"$out" 2>&1 || {
    cat "$out" >&2
    fail "vault-check refused $2"
  }
  rm -rf "$tmp"
}

open_task_sheet() {
  local name=$1
  "$drive" tap Today >/dev/null
  "$drive" wait "task-row:$name" 20 >/dev/null
  set -- $("$drive" bounds "task-row:$name")
  "$drive" tap "@600,$2" >/dev/null
  "$drive" wait "change kind" 20 >/dev/null
}

open_task_sheet "Supplements"
"$drive" tap "change kind" >/dev/null
"$drive" tap Quest >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-quest >/dev/null
grep -q 'kind: "\[\[quests\]\]"' "$run/note-supplements-quest.md" ||
  fail "the Kind chip did not write a quest"
grep -q 'status:' "$run/note-supplements-quest.md" &&
  fail "a quest kept a status"
check_note "Supplements.md" supplements-quest

"$drive" tap "change kind" >/dev/null
"$drive" tap Task >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-task >/dev/null
grep -q 'kind: "\[\[tasks\]\]"' "$run/note-supplements-task.md" ||
  fail "the Kind chip did not write a task"
check_note "Supplements.md" supplements-task

"$drive" tap "change kind" >/dev/null
"$drive" tap Deed >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-deed >/dev/null
grep -q 'kind: "\[\[deeds\]\]"' "$run/note-supplements-deed.md" ||
  fail "the Kind chip did not write a deed"
grep -q 'status: "\[\[backlog\]\]"' "$run/note-supplements-deed.md" ||
  fail "a new deed has no backlog status"
check_note "Supplements.md" supplements-deed

# Back to a task, so the rest of the run reads a plain note.
"$drive" tap "change kind" >/dev/null
"$drive" tap Task >/dev/null
sleep 2
"$drive" tap back >/dev/null

# The Quests switch: off hides every mark, and a restart keeps it off.
"$drive" tap Lists >/dev/null
"$drive" wait "~task-row:" 20 >/dev/null
"$drive" tap "list menu" >/dev/null
"$drive" tap Settings >/dev/null
"$drive" wait "settings-screen" 20 >/dev/null
"$drive" dump settings-quests-on >/dev/null
grep -q 'planner-switch:quests.*checkable="true".*checked="true"' "$run/settings-quests-on.xml" ||
  fail "TalkBack does not read the Quests switch as on"
"$drive" tap "planner-switch:quests" >/dev/null
sleep 1
"$drive" dump settings-quests-off >/dev/null
grep -q 'planner-switch:quests.*checkable="true".*checked="false"' "$run/settings-quests-off.xml" ||
  fail "TalkBack does not read the Quests switch as off"
"$drive" tap back >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null
"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" has "week-quest-mark:Climbing social" &&
  fail "the switch left a quest chip"
"$drive" has "week-quest-ring:2026-10-26" &&
  fail "the switch left a quest ring"
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null
"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" has "week-quest-mark:Climbing social" &&
  fail "the switch did not persist over a restart"
"$drive" shot week-quests-hidden >/dev/null
"$drive" tap Lists >/dev/null
"$drive" tap "list menu" >/dev/null
"$drive" tap Settings >/dev/null
"$drive" wait "settings-screen" 20 >/dev/null
"$drive" tap "planner-switch:quests" >/dev/null
sleep 1
"$drive" tap back >/dev/null

# A timed quest with no reminders never rings. Wait past its minute.
now=$(adb shell date +%s | tr -d '\r')
due=$(adb shell date -d "@$((now + 120))" +%Y-%m-%dT%H:%M | tr -d '\r')
printf -- '---\nkind: "[[quests]]"\ncreated: 2026-10-01\ndue: %s\n---\n' "$due" >"$run/quiet-quest.md"
adb push "$run/quiet-quest.md" "$quests/Quiet quest.md" >/dev/null
"$drive" restart >/dev/null
"$drive" wait "~task-row:" 20 >/dev/null
echo "waiting past the quest's due minute: $due"
sleep 180
count=$(in_tray "Quiet quest")
echo "Quiet quest notifications: $count"
[ "$count" -eq 0 ] || fail "a quest's timed due rang"
"$drive" log >/dev/null

echo "pass: quests in Week, Month, Day and Today, Kind chip round trip with vault-check, Quests switch, and no ring for a quest's due"
echo "evidence: $run"
