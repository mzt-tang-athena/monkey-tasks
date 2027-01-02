#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"
source "$here/../scripts/android-reminders.sh"

parts=${1:-reminder early old closed dismissed landed several}
fields=${2:-task_note task_name capture note inbox}
tag=$(adb shell date +%H%M%S | tr -d '\r')
files=/data/data/$package/files
drafts="$files/monkey-tasks-draft-*"
head='---\nkind: "[[tasks]]"\ncreated: 2026-11-25\ndue: %s\n---\n\nProbe body.\n'

hide_keyboard() {
  grep -q "mInputShown=true" < <(adb shell dumpsys input_method) || return 0
  "$drive" key BACK >/dev/null
  "$drive" keyboard down 10 >/dev/null 2>&1
}
seed() { adb shell "mkdir -p '$VAULT_DIR/Dock'; printf -- '$head' '$2' > '$VAULT_DIR/Dock/$1.md'"; }
first_in_inbox() { echo "209901020304 Idea $1 $tag"; }
seed_field() {
  case $1 in
    task_*) seed "Call $1 $2 $tag" "$(adb shell date +%F | tr -d '\r')" ;;
    inbox) adb shell "printf -- '---\nkind: \"[[resources]]\"\ncreated: 2030-01-02T03:04\n---\nFirst line\n' > '$VAULT_DIR/Inbox/$(first_in_inbox "$2").md'" ;;
  esac
}
open_row() {
  "$drive" tap Lists >/dev/null && "$drive" tap Today >/dev/null &&
    "$drive" scroll-to "task-row:$1" >/dev/null && "$drive" tap "task-row:$1" >/dev/null &&
    "$drive" wait "Task name" 20 >/dev/null
}
into() { "$drive" tap "$1" >/dev/null && "$drive" keyboard up 30 >/dev/null; }
open_field() {
  case $1 in
    task_note) open_row "Call $1 $2 $tag" && into "edit note" && adb shell input keycombination CTRL_LEFT MOVE_END ;;
    task_name) open_row "Call $1 $2 $tag" && into "Task name" && adb shell input keycombination CTRL_LEFT A ;;
    capture) "$drive" tap Lists >/dev/null && into "add task" ;;
    note) "$drive" tap "Inbox Notes" >/dev/null && into "add note" ;;
    inbox)
      "$drive" tap "Inbox Notes" >/dev/null &&
        "$drive" scroll-to "note-card:$(first_in_inbox "$2").md" >/dev/null &&
        "$drive" tap "note-card:$(first_in_inbox "$2").md" >/dev/null && into "note body" &&
        adb shell input keycombination CTRL_LEFT MOVE_END
      ;;
  esac
}
type_into() {
  word="typed${1//_/}$2$tag"
  if ! open_field "$1" "$2"; then
    report "$2, $1: the field opens" false
    "$drive" shot "$2-$1-stuck" >/dev/null
    "$drive" dump "$2-$1-stuck" >/dev/null
    return 1
  fi
  adb shell input text "$word"
  sleep 1
}
says() {
  case $1 in
    task_* | inbox) echo "has text that is not saved." ;;
    *) echo "is not added yet." ;;
  esac
}
names() {
  case $1 in
    inbox) first_in_inbox "$2" ;;
    *) echo "$word" ;;
  esac
}
tells_now() { shows "$(opener "$1")" && shows "$(says "$1")" && shows "~$(names "$1" "$2")"; }
opener() {
  case $1 in
    task_*) echo "open the unsaved task" ;;
    inbox) echo "open the unsaved note" ;;
    capture) echo "open the unsaved new task" ;;
    note) echo "open the unsaved new note" ;;
  esac
}
dismisser() { local open; open=$(opener "$1"); echo "dismiss ${open#open }"; }
save_field() {
  hide_keyboard
  case $1 in
    capture) "$drive" tap "send task" >/dev/null ;;
    note | inbox) "$drive" tap "save note" >/dev/null ;;
    task_note) "$drive" tap "done with the note" >/dev/null && "$drive" tap "close the task" >/dev/null ;;
    task_name)
      "$drive" tap "close the task" >/dev/null
      shown "Rename changes the note file" && "$drive" tap OK >/dev/null
      ;;
  esac
}
in_vault() { [[ -n $(adb shell "grep -rlF '$1' '$VAULT_DIR'; find '$VAULT_DIR' -name '*$1*'" 2>/dev/null) ]]; }
not_in_vault() { ! in_vault "$1"; }
sheet_up() { shows "close the task" || shows "done with the note" || shows "send task" || shows "save note"; }
no_sheet() { ! sheet_up; }
quiet() { ! shows "~not saved" && ! shows "~not added yet"; }
tells() {
  "$drive" wait "$(opener "$1")" 25 >/dev/null 2>&1 && tells_now "$1" "$2"
}
finds_and_saves() {
  local name="$2, $1"
  report "$name: a message tells of the text" tells "$1" "$2"
  "$drive" shot "$2-$1-told" >/dev/null
  report "$name: no note was written" not_in_vault "$word"
  "$drive" tap "$(opener "$1")" >/dev/null
  report "$name: Open shows the text" shown "$word"
  "$drive" shot "$2-$1-open" >/dev/null
  save_field "$1"
  report "$name: it saves" within 20 in_vault "$word"
  report "$name: the draft goes once it is saved" draft_gone
  report "$name: the message ends" quiet
}
die_in_background() {
  "$drive" key HOME >/dev/null
  sleep 2
  adb shell am kill "$package"
  sleep 2
  [[ -z $(adb shell pidof "$package") ]] || echo "the app is still running" >&2
}
wait_for_home() { "$drive" wait "Lists" 60 >/dev/null 2>&1; }
ring() {
  local field now due
  now=$(adb shell date +%s | tr -d '\r')
  due=$(adb shell "date -d @$((now + 120)) +%Y-%m-%dT%H:%M" | tr -d '\r')
  for field in $fields; do
    seed "Bins $field $tag" "$due"
    seed_field "$field" reminder
  done
  seed "Bins closed $tag" "$due"
  "$drive" restart >/dev/null
  for field in $fields closed; do
    within 240 in_tray "Bins $field $tag" || echo "Bins $field $tag never rang" >&2
  done
  rang=yes
}
start_from_reminder() {
  tap_reminder "Bins $1 $tag" || echo "no Bins $1 $tag in the shade" >&2
  report "$2: the reminder opens its own task" opens "Bins $1 $tag"
  "$drive" shot "$1-reminder" >/dev/null
  report "$2: no message covers that task" quiet
  hide_keyboard
  "$drive" tap "close the task" >/dev/null
}

reminder() {
  local field
  [[ -n ${rang:-} ]] || ring
  for field in $fields; do
    type_into "$field" reminder || continue
    die_in_background
    start_from_reminder "$field" "reminder, $field"
    finds_and_saves "$field" reminder
  done
}
closed() {
  local field=capture
  [[ -n ${rang:-} ]] || ring
  type_into capture closed || return
  hide_keyboard
  "$drive" tap "close capture" >/dev/null
  sleep 1
  die_in_background
  start_from_reminder closed "closed by the user"
  sleep 2
  report "closed by the user: nothing opens" no_sheet
  report "closed by the user: no message" quiet
  "$drive" shot closed-quiet >/dev/null
  open_field capture closed
  report "closed by the user: Add still shows the text" shown "$word"
  save_field "$field"
  report "closed by the user: it saves" within 20 in_vault "$word"
}
restart_on_new_files() {
  local field
  for field in $fields; do seed_field "$field" "$1"; done
  "$drive" restart >/dev/null
}
early() {
  local field
  restart_on_new_files early
  for field in $fields; do
    type_into "$field" early || continue
    adb shell am force-stop "$package"
    start_app
    report "early, $field: the start took the text off screen first" \
      adb shell "for i in \$(seq 1 900); do
        for f in $drafts; do
          if grep -qF '$word' \"\$f\" && grep -qE '\"place\":\"hidden\"|\"open\":false' \"\$f\"; then
            am force-stop $package
            exit 0
          fi
        done
        sleep 0.05
      done; exit 1"
    sleep 1
    start_app
    wait_for_home
    sleep 3
    report "early, $field: no sheet opens by itself" no_sheet
    finds_and_saves "$field" early
  done
}
old() {
  local field
  restart_on_new_files old
  for field in $fields; do
    type_into "$field" old || continue
    adb shell am force-stop "$package"
    adb shell "for f in $drafts; do
      text=\$(sed -E 's/\"place\":\"[a-z]*\"/\"open\":false/;s/\"open\":true/\"open\":false/' \"\$f\")
      printf '%s' \"\$text\" > \"\$f\"
    done"
    report "old, $field: the file reads as an older version left it" \
      adb shell "grep -q '\"open\":false' $drafts && ! grep -q '\"place\"' $drafts"
    start_app
    wait_for_home
    finds_and_saves "$field" old
  done
}
start_from_link() {
  adb shell am force-stop "$package"
  adb shell am start -W -a android.intent.action.VIEW -d "monkeytasks:///settings" "$package" >/dev/null 2>&1
  "$drive" wait "Settings" 60 >/dev/null 2>&1
}
dismissed() {
  local field
  restart_on_new_files dismissed
  for field in $fields; do
    type_into "$field" dismissed || continue
    start_from_link
    report "dismissed, $field: a message tells of the text" tells "$field" dismissed
    "$drive" shot "dismissed-$field-told" >/dev/null
    "$drive" tap "$(dismisser "$field")" >/dev/null
    report "dismissed, $field: Dismiss ends the message" within 5 quiet
    adb shell am force-stop "$package"
    start_app
    wait_for_home
    sleep 3
    report "dismissed, $field: the next start opens nothing" no_sheet
    report "dismissed, $field: the next start says nothing" quiet
    open_field "$field" dismissed
    report "dismissed, $field: the text is where it was typed" shown "$word"
    "$drive" shot "dismissed-$field-found" >/dev/null
    save_field "$field"
    report "dismissed, $field: it saves" within 20 in_vault "$word"
  done
}
notes_with() { adb shell "{ grep -rlF '$1' '$VAULT_DIR'; find '$VAULT_DIR' -name '*$1*'; } | sort -u | wc -l" | tr -dc 0-9; }
landed() {
  local field watcher caught=/data/local/tmp/hidden-text-sent
  restart_on_new_files landed
  for field in capture note; do
    [[ " $fields " == *" $field "* ]] || continue
    type_into "$field" landed || continue
    hide_keyboard
    adb shell "rm -rf $caught; mkdir $caught; timeout 40 sh -c '
      until grep -l \"place.:.sent\" $drafts.json >$caught.name 2>/dev/null; do :; done
      cp -p \$(cat $caught.name) $caught/'" &
    watcher=$!
    sleep 1
    save_field "$field"
    report "landed, $field: the file says that the text was sent" wait "$watcher"
    report "landed, $field: it saves" within 20 in_vault "$word"
    report "landed, $field: the draft goes once it is saved" draft_gone
    adb shell am force-stop "$package"
    adb shell "cp -p $caught/* $files/"
    report "landed, $field: the phone is as a kill before that left it" \
      adb shell "grep -q '$word' $drafts"
    start_app
    wait_for_home
    report "landed, $field: the start drops the draft" draft_gone
    sleep 2
    report "landed, $field: no sheet opens by itself" no_sheet
    report "landed, $field: no message asks to add it again" quiet
    "$drive" shot "landed-$field" >/dev/null
    report "landed, $field: the vault holds one note" test "$(notes_with "$word")" = 1
  done
}
several() {
  local field left
  local -A words=()
  restart_on_new_files several
  for field in $fields; do
    type_into "$field" several || continue
    words[$field]=$word
    start_from_link
    word=${words[$field]}
    report "several, $field: a start from a link tells of it" tells "$field" several
    adb shell am force-stop "$package"
    start_app
    wait_for_home
  done
  left=${#words[@]}
  while ((left > 1)); do
    left=$((left - 1))
    report "several: one message counts $left more" shown "$left more not saved."
    "$drive" shot "several-$left-more" >/dev/null
    for field in "${!words[@]}"; do
      word=${words[$field]}
      if tells_now "$field" several; then
        "$drive" tap "$(opener "$field")" >/dev/null
        report "several, $field: Open shows its text" shown "$word"
        save_field "$field"
        report "several, $field: it saves" within 20 in_vault "$word"
        unset "words[$field]"
        break
      fi
    done
  done
  for field in "${!words[@]}"; do
    word=${words[$field]}
    finds_and_saves "$field" several
  done
}
adb shell "rm -f $drafts"
for part in $parts; do
  echo "== $part"
  case $part in
    reminder | early | old | closed | dismissed | landed | several) "$part" ;;
    *) echo "a part is reminder, early, old, closed, dismissed, landed or several" >&2; exit 2 ;;
  esac
done

logged() { adb logcat -d -s ReactNativeJS | grep -F "typed" | grep -F "$tag"; }
unlogged() { ! logged; }
report "the app logged nothing the user typed" unlogged
echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: text that was not saved shows or has a message after every kill"
