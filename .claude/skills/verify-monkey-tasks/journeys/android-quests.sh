#!/usr/bin/env bash
# Native check on the emulator: quests in the planner and Today, the
# Kind chip round trip, the Quests switch, and a timed quest that never
# rings. Needs an instance from android-launch.sh.
#
# It seeds the sample vault plus the quests seed, shifted to the
# device's today, keeps frames of Week, Month, Day and Today at 360dp,
# turns a task into a quest, back to a task and then a deed, runs
# vault-check on each written note, hides the quests in Settings, and
# reads the month cell's accessible name.
#
# Two checks end the run. A quest due two minutes out with no reminders
# rings nothing after three minutes. A weekly timed quest, ticked a few
# minutes before its time, makes a next note with no reminders, and the
# tray stays empty past the ticked note's minute too.
#
#   journeys/android-quests.sh
#
# Evidence lands in a new run folder: shots and frame grids, the note
# after each kind switch, the vault-check output, and the screen dumps.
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
has_attr() {
  awk -v id="$2" -v want="$3" '
    $0 ~ id && $0 ~ "checkable=\"true\"" && $0 ~ "checked=\"" want "\"" { found = 1 }
    END { exit !found }
  ' "$1"
}

open_today() {
  "$drive" tap Lists >/dev/null
  "$drive" wait "~task-row:" 20 >/dev/null
  "$drive" tap Today >/dev/null
  "$drive" wait "task-row:Figure drawing" 20 >/dev/null
}

today=$(adb shell date +%F | tr -d '\r')
today_label=$(date -d "$today" +"%a %-d")

# The sample vault plus the quests seed, both shifted to the device's
# today, so the week and month hold the same rows as the web suite.
seed="$STATE/android-$EMU_PORT-quests-seed"
(cd "$APP" && npx --no-install tsx "$SKILL_DIR/scripts/android-seed.ts" "$seed" "$today" default,quests)
adb shell rm -rf "$vault"
adb shell mkdir -p "$(dirname "$vault")"
adb push "$seed" "$vault" >/dev/null
"$drive" restart >/dev/null

# 360dp: the Pixel 7 runs at 420dpi, so 480dpi gives a 360dp window.
adb shell wm density 480 >/dev/null
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "planner-screen" 20 >/dev/null

"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" frames week-quests 1.2 peek >/dev/null
"$drive" shot week-360 >/dev/null
"$drive" has "week-quest-ring:$today" ||
  fail "today leaves no quest ring"
"$drive" dump week-360 >/dev/null

# #266: the task half hidden, so the calendar fills the screen. The
# box names its hidden quest, and the frame shows the week at 360dp.
"$drive" tap "hide tasks" >/dev/null
"$drive" wait "show tasks" 20 >/dev/null
"$drive" frames week-quests-hidden-360 1.2 peek >/dev/null
"$drive" shot week-hidden-360 >/dev/null
"$drive" has "week-quest-ring:$today" ||
  fail "the hidden task half dropped the quest ring"
"$drive" dump week-hidden-360 >/dev/null
grep -q 'content-desc="[^"]*1 quest' "$run/week-hidden-360.xml" ||
  fail "the week box does not name its hidden quest"
"$drive" tap "show tasks" >/dev/null
"$drive" wait "hide tasks" 20 >/dev/null

"$drive" tap Month >/dev/null
"$drive" wait "month-title" 20 >/dev/null
"$drive" shot month-360 >/dev/null
"$drive" dump month-360 >/dev/null
grep -q 'content-desc="[^"]*quest' "$run/month-360.xml" ||
  fail "the month cell does not name its quest count"

adb shell wm density reset >/dev/null
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "planner-screen" 20 >/dev/null

"$drive" tap Day >/dev/null
"$drive" wait "~resize timeline" 20 >/dev/null
"$drive" tap "$today_label" >/dev/null
# The Optional group is the list's footer, under the owed rows. It can
# sit past the last scrollable stop, so one swipe reveals it and no
# scroll-to loop is needed.
"$drive" has "optional-group" ||
  adb shell input swipe 540 1700 540 1100 400 >/dev/null
"$drive" wait "optional-group" 20 >/dev/null
"$drive" has "task-row:Figure drawing" || fail "the day shows no quest"
"$drive" frames day-optional 1.2 peek >/dev/null
"$drive" shot day-optional >/dev/null

open_today
"$drive" frames today-optional 1.2 peek >/dev/null
"$drive" shot today-optional >/dev/null

# The Kind chip: a task with a due becomes a quest, then a task, then
# a deed. Each write is checked with the contracts binary.
check_note() {
  local name=$1 out="$run/vault-check-$2.txt" tmp
  tmp=$(mktemp -d)
  node "$repo/contracts/packages/schemas/dist/vault-check-bin.js" \
    --stdin --path "Dock/$name" --vault "$tmp" --block \
    <"$run/note-$2.md" >"$out" 2>&1 || {
    cat "$out" >&2
    fail "vault-check refused $2"
  }
  rm -rf "$tmp"
}

open_task_sheet() {
  local name=$1
  open_today
  "$drive" wait "task-row:$name" 20 >/dev/null
  set -- $("$drive" bounds "task-row:$name")
  "$drive" tap "@600,$2" >/dev/null
  "$drive" wait "~change kind" 20 >/dev/null
}

open_task_sheet "Supplements"
"$drive" tap "~change kind" >/dev/null
"$drive" tap "kind-picker:quest" >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-quest >/dev/null
grep -q 'kind: "\[\[quests\]\]"' "$run/note-supplements-quest.md" ||
  fail "the Kind chip did not write a quest"
grep -q 'status:' "$run/note-supplements-quest.md" &&
  fail "a quest kept a status"
check_note "Supplements.md" supplements-quest

"$drive" tap "~change kind" >/dev/null
"$drive" tap "kind-picker:task" >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-task >/dev/null
grep -q 'kind: "\[\[tasks\]\]"' "$run/note-supplements-task.md" ||
  fail "the Kind chip did not write a task"
check_note "Supplements.md" supplements-task

"$drive" tap "~change kind" >/dev/null
"$drive" tap "kind-picker:deed" >/dev/null
sleep 2
"$drive" note "Tasks/Supplements.md" supplements-deed >/dev/null
grep -q 'kind: "\[\[deeds\]\]"' "$run/note-supplements-deed.md" ||
  fail "the Kind chip did not write a deed"
grep -q 'status: "\[\[backlog\]\]"' "$run/note-supplements-deed.md" ||
  fail "a new deed has no backlog status"
check_note "Supplements.md" supplements-deed

# Back to a task, so the rest of the run reads a plain note.
"$drive" tap "~change kind" >/dev/null
"$drive" tap "kind-picker:task" >/dev/null
sleep 2
"$drive" key BACK >/dev/null

# The Quests switch: off hides every mark, and a restart keeps it off.
"$drive" tap Lists >/dev/null
"$drive" wait "~task-row:" 20 >/dev/null
"$drive" tap "list menu" >/dev/null
"$drive" tap Settings >/dev/null
"$drive" wait "settings-screen" 20 >/dev/null
"$drive" scroll-to "planner-switch:quests" down >/dev/null
"$drive" dump settings-quests-on >/dev/null
has_attr "$run/settings-quests-on.xml" "planner-switch:quests" "true" ||
  fail "TalkBack does not read the Quests switch as on"
"$drive" tap "planner-switch:quests" >/dev/null
sleep 1
"$drive" dump settings-quests-off >/dev/null
has_attr "$run/settings-quests-off.xml" "planner-switch:quests" "false" ||
  fail "TalkBack does not read the Quests switch as off"
"$drive" tap back >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "planner-screen" 20 >/dev/null
"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" has "week-quest-ring:$today" &&
  fail "the switch left a quest ring"
"$drive" tap Month >/dev/null
"$drive" wait "month-title" 20 >/dev/null
"$drive" has "month-ring" &&
  fail "the switch left a month ring"
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "planner-screen" 20 >/dev/null
"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" has "week-quest-ring:$today" &&
  fail "the switch did not persist over a restart"
"$drive" shot week-quests-hidden >/dev/null
"$drive" tap Lists >/dev/null
"$drive" tap "list menu" >/dev/null
"$drive" tap Settings >/dev/null
"$drive" wait "settings-screen" 20 >/dev/null
"$drive" scroll-to "planner-switch:quests" down >/dev/null
"$drive" tap "planner-switch:quests" >/dev/null
sleep 1
"$drive" tap back >/dev/null

# A timed quest with no reminders never rings. Wait past its minute.
now=$(adb shell date +%s | tr -d '\r')
due=$(adb shell date -d "@$((now + 120))" +%Y-%m-%dT%H:%M | tr -d '\r')
printf -- '---\nkind: "[[quests]]"\ncreated: %s\ndue: %s\n---\n' "$today" "$due" >"$run/quiet-quest.md"
adb push "$run/quiet-quest.md" "$quests/Quiet quest.md" >/dev/null
"$drive" restart >/dev/null
"$drive" wait "~task-row:" 20 >/dev/null
echo "waiting past the quest's due minute: $due"
sleep 180
count=$(in_tray "Quiet quest")
echo "Quiet quest notifications: $count"
[ "$count" -eq 0 ] || fail "a quest's timed due rang"

# A weekly timed quest: a tick makes next week's note with no reminders,
# and nothing rings when the ticked note's minute passes.
now=$(adb shell date +%s | tr -d '\r')
weekly_due=$(adb shell date -d "@$((now + 240))" +%Y-%m-%dT%H:%M | tr -d '\r')
printf -- '---\nkind: "[[quests]]"\ncreated: %s\ndue: %s\nrecurrence: FREQ=WEEKLY\n---\n' "$today" "$weekly_due" >"$run/weekly-quest.md"
adb push "$run/weekly-quest.md" "$quests/Weekly quest.md" >/dev/null
"$drive" restart >/dev/null
open_today
"$drive" has "task-row:Weekly quest" ||
  adb shell input swipe 540 1700 540 1100 400 >/dev/null
"$drive" wait "task-row:Weekly quest" 20 >/dev/null
"$drive" tap "Weekly quest" >/dev/null
sleep 3
next_name=$(adb shell ls "$quests" | tr -d '\r' | grep '^Weekly quest [0-9]' | head -1)
[ -n "$next_name" ] || fail "ticking the weekly quest made no next note"
"$drive" note "Dock/$next_name" weekly-quest-next >/dev/null
grep -q '^due: ' "$run/note-weekly-quest-next.md" ||
  fail "the next quest has no due"
grep -q 'kind: "\[\[quests\]\]"' "$run/note-weekly-quest-next.md" ||
  fail "the next note is not a quest"
reminders=$(awk '/^reminders:/ { keep = 1; if ($0 !~ /\[\]/ && $2 != "") n++; next } keep && /^ *- / { n++; next } /^[a-z]/ { keep = 0 } END { print n + 0 }' "$run/note-weekly-quest-next.md")
echo "next quest reminders: $reminders"
[ "$reminders" -eq 0 ] || fail "the next quest carries a reminder"
sleep 270
for name in "Weekly quest" "${next_name%.md}"; do
  count=$(in_tray "$name")
  echo "$name notifications: $count"
  [ "$count" -eq 0 ] || fail "$name rang"
done
"$drive" log >/dev/null

echo "pass: quests in Week, Month, Day and Today, week frame with tasks hidden, Kind chip round trip with vault-check, Quests switch, no ring for a quest's due, and a weekly quest's next note carries no reminders"
echo "evidence: $run"
