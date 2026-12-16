#!/usr/bin/env bash
# Native check on the emulator: the buttons on a reminder work with the
# app killed. It seeds tasks that fall due in three minutes into the task
# database, kills the app, waits for the reminders, then presses a button
# on each from the notification shade, with the app killed before every
# press. The rows are read back from the database, never from notes:
#
#   <tag> Plain      Done writes completed and clears the reminder
#   <tag> Daily      Done writes completed and makes the next note
#   <tag> Dropone    Didn't do writes status dropped and no completed
#   <tag> Dropdaily  Didn't do drops this day and makes the next note
#   <tag> Gone       the row is deleted first, so Done fails and says so,
#                    then the app's Retry lands it
#
# The shade fits only a few reminders and the press script does not scroll
# it, so WAVE picks one set per run: tick (the default), drop or snooze.
#
# SNOOZE_CHOICES, in the snooze wave, names the choices to take on
# the Snooze sheet, as a comma list of Later, Tomorrow, "Pick a day" (backs
# out of the picker), "Pick a day and save" and Back. Each one gets its own task. Snooze opens the app on the sheet,
# and the choice must
# land: Later and Tomorrow move the due and clear the reminder. Pick a day
# opens the task on its Due picker and keeps the reminder, even after Back
# from the picker, until a date is saved. Back from the sheet leaves the
# note and the reminder as they were. It defaults to the first four.
#
# Each task's name carries the clock minute of the run, so a second run
# never confuses its reminders with an old one's. Every reminder rings
# on the normal channel with Done, Snooze and Didn't do (ADRs
# 20261125-reminder-actions and 20261111-reminder-weight). Needs an
# instance from android-launch.sh.
#
#   WAVE=snooze SNOOZE_CHOICES="Later,Tomorrow" journeys/android-reminder-actions.sh
#
# Evidence lands in a new run folder: the shade with the buttons, the
# notes before and after each press, and the app log.
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
press="$here/android-press.sh"
source "$here/android-env.sh"

wave=${WAVE:-tick}
case $wave in
  tick | drop) snooze_choices="" ;;
  snooze) snooze_choices=${SNOOZE_CHOICES:-Later,Tomorrow,Pick a day,Pick a day and save} ;;
  *) echo "WAVE is tick, drop or snooze" >&2; exit 2 ;;
esac
db_path="/data/data/$PKG/files/SQLite/tasks.db"
run=$("$drive" new-run)
tag=$(adb shell date +%H%M | tr -d '\r')
plain="Probe Plain $tag"
daily="Probe Daily $tag"
dropone="Probe Dropone $tag"
dropdaily="Probe Dropdaily $tag"
gone="Probe Gone $tag"
snooze_title() { echo "Probe Snooze${1// /} $tag"; }
IFS=, read -r -a choices <<<"$snooze_choices"

device_date() { adb shell date -d "@$1" +%Y-%m-%dT%H:%M | tr -d '\r'; }
db_query() { adb shell "sqlite3 '$db_path' \"$1\"" | tr -d '\r'; }
db_exec() { adb shell "sqlite3 '$db_path' \"$1\"" >/dev/null; }
row_field() { db_query "SELECT IFNULL($2,'') FROM tasks WHERE name='$1' AND deleted=0 LIMIT 1"; }
row_exists() { [[ "$(db_query "SELECT count(*) FROM tasks WHERE name='$1' AND deleted=0")" != 0 ]]; }
row_evidence() {
  local name=$1 out=$2
  db_query "SELECT id,kind,name,title,created,due,completed,recurrence,reminders,status,deleted FROM tasks WHERE name='$name' AND deleted=0" >"$run/row-$out.txt"
}
# Only a live record counts: the service's history keeps an "intercepted"
# line for every post, and that line never leaves the dump. A ring's tag
# carries its row id, and the second argument names it when the row is
# tombstoned.
row_id_of() { db_query "SELECT id FROM tasks WHERE name='$1' AND deleted=0 LIMIT 1"; }
in_tray() {
  local id=${2:-$(row_id_of "$1")}
  [[ -n "$id" ]] || { echo 0; return 0; }
  adb shell dumpsys notification --noredact | grep -c "NotificationRecord(.*alert:${id}:" || true
}
tray_clears() {
  local title=$1 limit=$2
  until [[ $(in_tray "$title") -eq 0 ]]; do
    if ((SECONDS >= limit)); then
      adb shell dumpsys notification --noredact >"$run/tray-stuck.txt"
      "$drive" log >/dev/null || true
      fail "$title stayed in the tray"
    fi
    sleep 2
  done
}
fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }

# am kill takes a cached process only, so the app must be off screen
# first. HOME can land before the app draws, so this waits for the
# launcher and tries again.
kill_app() {
  local try
  for try in 1 2 3 4 5; do
    adb shell cmd statusbar collapse
    adb shell input keyevent HOME
    sleep 2
    adb shell dumpsys activity activities | grep -q "topResumedActivity.*nexuslauncher" || continue
    adb shell am kill "$PKG"
    sleep 2
    [[ -z "$(adb shell pidof "$PKG" | tr -d '\r')" ]] && return 0
  done
  fail "the app survived am kill"
}

now=$(adb shell date +%s | tr -d '\r')
due=$(device_date $((now + 180)))
next_day=$(date -d "${due:0:10} +1 day" +%Y-%m-%d)
next_note="$daily $next_day"
skip_note="$dropdaily $next_day"

notes="$run/seed-notes"
seed_db="$run/seed.db"
write_note() {
  local name=$1 rule=$2 dir="$notes/Tasks" file="$notes/Tasks/$1.md"
  mkdir -p "$dir"
  {
    printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-25\ntitle: %s\ndue: %s\n' "$name" "$due"
    [[ -n $rule ]] && printf 'recurrence: %s\n' "$rule"
    printf 'reminders:\n  - %s\n---\nProbe body.\n' "$due"
  } >"$file"
}

if [[ $wave == tick ]]; then
  write_note "$plain" ""
  write_note "$daily" "FREQ=DAILY"
  write_note "$gone" ""
elif [[ $wave == drop ]]; then
  write_note "$dropone" ""
  write_note "$dropdaily" "FREQ=DAILY"
fi
for choice in "${choices[@]}"; do write_note "$(snooze_title "$choice")" ""; done

# The db holds only this run's probes, so an earlier run's rows are gone.
(cd "$APP" && npx --no-install tsx "$SKILL_DIR/scripts/android-seed-db.ts" "$seed_db" "$notes")
"$here/android-push-db.sh" "$seed_db" >/dev/null

"$drive" restart >/dev/null
# The row can sit below the repair banner, and uiautomator reports only
# what is on screen, so the journey scrolls to it.
first_probe=$(ls "$notes"/Tasks/*.md | head -1)
first_probe=${first_probe##*/}
"$drive" scroll-to "task-row:${first_probe%.md}" >/dev/null || fail "the app shows no probe row"
sleep 8
"$drive" shot app-before >/dev/null
kill_app
gone_id=""
if [[ $wave == tick ]]; then
  gone_id=$(db_query "SELECT id FROM tasks WHERE name='$gone' AND deleted=0 LIMIT 1")
  db_exec "UPDATE tasks SET deleted=1 WHERE id='$gone_id'"
fi
echo "waiting for the reminders, due $due"

titles=()
[[ $wave == tick ]] && titles=("$plain" "$daily" "$gone")
[[ $wave == drop ]] && titles=("$dropone" "$dropdaily")
for choice in "${choices[@]}"; do titles+=("$(snooze_title "$choice")"); done
deadline=$((SECONDS + 420))
for title in "${titles[@]}"; do
  while :; do
    if [[ $title == "$gone" ]]; then
      [[ $(in_tray "$title" "$gone_id") -gt 0 ]] && break
    else
      [[ $(in_tray "$title") -gt 0 ]] && break
    fi
    ((SECONDS < deadline)) || fail "no reminder for $title"
    sleep 5
  done
done

for title in "${titles[@]}"; do
  [[ $title == "$gone" ]] || row_evidence "$title" "$title-before"
done
adb shell dumpsys notification --noredact >"$run/tray-before.txt"
grep -q 'actions=[2-9]' "$run/tray-before.txt" || fail "no reminder carries buttons"
for label in Done Snooze "Didn't do"; do
  grep -q "\] \"$label\"" "$run/tray-before.txt" || fail "no reminder shows $label"
done
for label in Later Tomorrow; do
  grep -q "\] \"$label\"" "$run/tray-before.txt" && fail "a reminder still shows $label"
done
grep -q 'channel=reminder-normal' "$run/tray-before.txt" || fail "no reminder rang on reminder-normal"
grep -q 'channel=reminder-alarm' "$run/tray-before.txt" && fail "a plain reminder rang as an alarm"

press_button() {
  local title=$1 button=$2 name=$3
  kill_app
  "$press" "$title" "$button" "$name" >/dev/null || fail "could not press $button on $title"
}

if [[ $wave == tick ]]; then
  press_button "$plain" Done plain
  until [[ -n "$(row_field "$plain" completed)" ]]; do
    ((SECONDS < deadline + 60)) || fail "$plain never gained a completed date"
    sleep 2
  done
  row_evidence "$plain" plain-after
  tray_clears "$plain" $((deadline + 90))

  press_button "$daily" Done daily
  until row_exists "$next_note"; do
    ((SECONDS < deadline + 120)) || fail "$daily made no next row"
    sleep 2
  done
  row_evidence "$daily" daily-after
  row_evidence "$next_note" daily-next
  [[ -n "$(row_field "$daily" completed)" ]] || fail "$daily did not gain a completed date"
  [[ "$(row_field "$next_note" due)" == "$next_day"* ]] || fail "the next row is not due tomorrow"
  tray_clears "$daily" $((deadline + 150))
fi

if [[ $wave == drop ]]; then
  press_button "$dropone" "Didn't do" dropone
  until [[ "$(row_field "$dropone" status)" == *dropped* ]]; do
    ((SECONDS < deadline + 160)) || fail "$dropone never gained status dropped"
    sleep 2
  done
  row_evidence "$dropone" dropone-after
  [[ -z "$(row_field "$dropone" completed)" ]] || fail "$dropone dropped with a completed date"
  ! row_exists "$dropone $next_day" || fail "a one-off made a next row"
  tray_clears "$dropone" $((deadline + 170))

  press_button "$dropdaily" "Didn't do" dropdaily
  until row_exists "$skip_note"; do
    ((SECONDS < deadline + 180)) || fail "$dropdaily made no next row"
    sleep 2
  done
  row_evidence "$dropdaily" dropdaily-after
  row_evidence "$skip_note" dropdaily-next
  [[ "$(row_field "$dropdaily" status)" == *dropped* ]] || fail "$dropdaily did not gain status dropped"
  [[ -z "$(row_field "$dropdaily" completed)" ]] || fail "$dropdaily dropped with a completed date"
  [[ "$(row_field "$skip_note" due)" == "$next_day"* ]] || fail "the next row is not due tomorrow"
  [[ -z "$(row_field "$skip_note" status)" ]] || fail "the next row carries a status"
  tray_clears "$dropdaily" $((deadline + 190))
fi

if [[ $wave == snooze ]]; then
  # Snooze opens the app, so the sheet shows on a cold start. The choice
  # is tapped on the sheet, with the app up.
  step=0
  for choice in "${choices[@]}"; do
    title=$(snooze_title "$choice")
    press_button "$title" Snooze "snooze-${choice// /}"
    "$drive" wait "Pick a day" 120 >/dev/null || fail "the Snooze sheet did not open for $title"
    "$drive" shot "snooze-sheet-${choice// /}" >/dev/null
    case $choice in
      Back)
        adb shell input keyevent KEYCODE_BACK
        "$drive" gone "Pick a day" 20 >/dev/null || fail "Back left the Snooze sheet open"
        sleep 3
        [[ "$(row_field "$title" due)" == "$due" ]] || fail "$title changed after Back"
        [[ $(in_tray "$title") -gt 0 ]] || fail "Back cleared the reminder of $title"
        "$drive" shot snooze-back >/dev/null
        ;;
      "Pick a day")
        # The editor's own Due tile shares the picker's name, so the picker
        # is told by its Next week chip. Backing out of the picker saves nothing, so the note and the
        # reminder stay as they were.
        "$drive" tap "Pick a day" >/dev/null
        "$drive" wait "Next week" 60 >/dev/null || fail "Pick a day did not open the Due picker"
        "$drive" shot snooze-pick-due >/dev/null
        adb shell input keyevent KEYCODE_BACK
        "$drive" gone "Next week" 20 >/dev/null || fail "Back left the Due picker open"
        adb shell input keyevent KEYCODE_BACK
        sleep 3
        [[ "$(row_field "$title" due)" == "$due" ]] || fail "$title changed after Back from Pick a day"
        [[ $(in_tray "$title") -gt 0 ]] || fail "Back from Pick a day cleared the reminder of $title"
        "$drive" shot snooze-pick-back >/dev/null
        ;;
      "Pick a day and save")
        # A saved date moves the due and clears the reminder it answered.
        "$drive" tap "Pick a day" >/dev/null
        "$drive" wait "Next week" 60 >/dev/null || fail "Pick a day did not open the Due picker"
        [[ $(in_tray "$title") -gt 0 ]] || fail "opening the Due picker cleared the reminder of $title"
        "$drive" tap "Tomorrow" >/dev/null
        until [[ "$(row_field "$title" due)" != "$due" ]]; do
          ((SECONDS < deadline + 420 + step * 30)) || fail "$title's due never moved"
          sleep 2
        done
        row_evidence "$title" snooze-save-after
        "$drive" shot snooze-pick-saved >/dev/null
        [[ "$(row_field "$title" due)" == "${next_day}T${due:11}" ]] || fail "$title's due is not $next_day at the same time"
        tray_clears "$title" $((deadline + 440 + step * 30))
        ;;
      *)
        "$drive" tap "$choice" >/dev/null
        until [[ "$(row_field "$title" due)" != "$due" ]]; do
          ((SECONDS < deadline + 420 + step * 30)) || fail "$title's due never moved"
          sleep 2
        done
        row_evidence "$title" "snooze-${choice// /}-after"
        tray_clears "$title" $((deadline + 440 + step * 30))
        new_due=$(row_field "$title" due)
        reminders=$(row_field "$title" reminders)
        [[ "$reminders" == *"\"$new_due\""* && "$reminders" != *"$due"* &&
          $(grep -o "$new_due" <<<"$reminders" | wc -l) -eq 1 ]] ||
          fail "$title's reminders is not the one new moment $new_due"
        ahead=$(( $(TZ=Pacific/Auckland date -d "$new_due" +%s) - $(adb shell date +%s | tr -d '\r') ))
        case $choice in
          Later) ((ahead > 3000 && ahead <= 3900)) && [[ ${new_due: -1} =~ [05] ]] || fail "Later set $new_due, $ahead s ahead, not an hour on in five minutes" ;;
          Tomorrow) [[ $new_due == "$next_day"T09:00 ]] || fail "Tomorrow set $new_due, not $next_day 09:00" ;;
        esac
        ;;
    esac
    ((step += 1))
  done
fi

if [[ $wave == tick ]]; then
  press_button "$gone" Done gone
  until adb shell dumpsys notification --noredact | grep -q "Done did not save"; do
    ((SECONDS < deadline + 240)) || fail "a failed press left no notification"
    sleep 2
  done
  adb shell dumpsys notification --noredact >"$run/tray-failure.txt"
  # The press rang out the reminder before its write, so a failed write
  # leaves the failure notice and nothing else in the tray.
  [[ $(in_tray "$gone" "$gone_id") -eq 0 ]] || fail "a failed press left the reminder in the tray"
  grep -q "NotificationRecord(.*tag=action-failed:.*${gone_id}|done" "$run/tray-failure.txt" ||
    fail "a failed press posted no failure notice for $gone"
  adb shell cmd statusbar expand-notifications
  sleep 2
  adb exec-out screencap -p >"$run/failure-notice.png"
  adb shell cmd statusbar collapse

  # A failed press gives its claim back, and the reminder is gone from
  # the tray, so the retry is the Retry button on the app's failure banner.
  # The row comes back, and the press that just failed must now land.
  db_exec "UPDATE tasks SET deleted=0 WHERE id='$gone_id'"
  "$drive" restart >/dev/null || true
  "$drive" tap "retry Done: $gone" >/dev/null || fail "the app shows no Retry for $gone"
  until [[ -n "$(row_field "$gone" completed)" ]]; do
    ((SECONDS < deadline + 300)) || fail "a retry on the failed press did nothing"
    sleep 2
  done
  row_evidence "$gone" gone-after-retry
  tray_clears "$gone" $((deadline + 360))
fi

# The failure banner and the repair banner can push every row below the
# fold, and the restart waits for a visible one. The app is up either
# way, so the journey scrolls to a row it knows.
adb shell cmd statusbar collapse
"$drive" restart >/dev/null || true
"$drive" shot app-failure-list >/dev/null
"$drive" log >/dev/null
case $wave in
  tick) what="Done, Done on a repeat, and a failed press" ;;
  drop) what="Didn't do on a one-off and on a repeat" ;;
  snooze) what="Snooze ($snooze_choices)" ;;
esac
echo "pass: $what, each with the app killed"
echo "evidence: $run"
