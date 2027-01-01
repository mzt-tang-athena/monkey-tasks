#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"

between_keys=0.3
note_cases="start middle fast selection delete autocorrect suggestion paste line_break emoji saved"
name_cases="name_start name_middle name_autocorrect name_suggestion"
capture_cases="capture_start capture_middle capture_autocorrect capture_suggestion"
once_cases="inbox_note inbox_title evergreen reference command"
cases=${*:-$note_cases $name_cases $capture_cases $once_cases}
walk="Walk along the river path"
target="$VAULT_DIR/Dock/typed-inside.md"

declare -A key=(
  [q]="60 1710" [w]="165 1710" [e]="272 1710" [r]="380 1710" [t]="492 1710"
  [y]="600 1710" [u]="710 1710" [i]="815 1710" [o]="917 1710" [p]="1025 1710"
  [a]="112 1867" [s]="218 1867" [d]="325 1867" [f]="432 1867" [g]="540 1867"
  [h]="646 1867" [j]="753 1867" [k]="860 1867" [l]="967 1867"
  [z]="218 2024" [x]="325 2024" [c]="432 2024" [v]="540 2024" [b]="646 2024"
  [n]="753 2024" [m]="860 2024"
  [" "]="592 2180" [back]="994 2024" [enter]="994 2180" [middle_word]="537 1575" [emoji]="325 2180"
)
press_keys() {
  local step taps=
  for step in "$@"; do taps+="input tap ${key[$step]}; sleep $between_keys; "; done
  adb shell "$taps"
}
letters() {
  local at steps=()
  for ((at = 0; at < ${#1}; at++)); do steps+=("${1:at:1}"); done
  press_keys "${steps[@]}"
}
cursor_after() {
  tap_text 6
  adb shell "for n in \$(seq $1); do input keyevent DPAD_RIGHT; done"
}
select_right() {
  adb shell "for n in \$(seq $1); do input keycombination SHIFT_LEFT DPAD_RIGHT; done"
}
tap_text() {
  local left top
  "$drive" peek >/dev/null
  read -r left top _ < <(tr '>' '\n' <"$UIXML" | grep 'class="android.widget.EditText"' | grep 'focused="true"' |
    sed -E 's/.*bounds="\[([0-9]+),([0-9]+)\].*/\1 \2/')
  adb shell input tap $((left + $1)) $((top + 52))
}

start_fresh() {
  adb shell am force-stop "$package"
  adb shell "rm -f /data/data/$package/files/monkey-tasks-draft-*"
  adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-10-20\ntitle: Typed inside\ndue: %s\n---\n\n$walk\n' \$(date +%F) > '$target'"
  start_app
  "$drive" wait "~task-row:" 60 >/dev/null
}
open_the_task() {
  "$drive" scroll-to "task-row:Typed inside" >/dev/null &&
    "$drive" tap "task-row:Typed inside" >/dev/null &&
    "$drive" wait "Task name" 20 >/dev/null
}
keyboard_up() { "$drive" keyboard up 30 >/dev/null; }
fill() {
  adb shell "input keycombination CTRL_LEFT A; input keyevent DEL"
  "$drive" type "$1" >/dev/null
}
open_note() { open_the_task && "$drive" tap "edit note" >/dev/null && keyboard_up; }
open_name() { open_the_task && "$drive" tap "Task name" >/dev/null && keyboard_up && fill "$walk"; }
open_capture() { "$drive" tap "add task" >/dev/null && keyboard_up && fill "$walk"; }
open_inbox_note() {
  "$drive" tap "Inbox Notes" >/dev/null && "$drive" tap "add note" >/dev/null && keyboard_up
}
open_inbox_title() {
  open_inbox_note && "$drive" tap "Add title" >/dev/null && "$drive" tap Title >/dev/null && sleep 1
}
open_evergreen() {
  "$drive" tap Planner >/dev/null && "$drive" tap Week >/dev/null &&
    "$drive" tap "new evergreen" >/dev/null && keyboard_up
}
open_reference() { open_the_task && "$drive" tap "link a reference" >/dev/null && keyboard_up; }
open_command() { "$drive" swipe add-button 0 120 200 >/dev/null && keyboard_up; }
opens() {
  start_fresh || return 1
  case $1 in
    name_*) open_name ;;
    capture_*) open_capture ;;
    inbox_note | inbox_title | evergreen | reference | command) "open_$1" ;;
    *) open_note ;;
  esac
}

field_text() { "$drive" peek >/dev/null; node "$UI" "$UIXML" focused; }
draft_text() {
  adb shell "cat /data/data/$package/files/monkey-tasks-draft-*" 2>/dev/null |
    node -e '
      const { fields } = JSON.parse(require("node:fs").readFileSync(0, "utf8"));
      process.stdout.write(fields.text ?? (fields.title || fields.body));
    ' 2>/dev/null
}
matches() {
  node -e '
    const [text, wanted] = process.argv.slice(1);
    process.exit(new RegExp(`^${wanted}$`, "iu").test(text.trim()) ? 0 : 1);
  ' "$1" "$2"
}
soon() {
  local deadline=$((SECONDS + 10))
  until matches "$("$1")" "$2"; do ((SECONDS < deadline)) || return 1; sleep 0.2; done
}
shows_as() {
  soon field_text "${1//\\n/(\\n|\\\\n| )}"
  report "$check: the field shows the letters in order" test $? = 0
  "$drive" shot "$check" >/dev/null
  echo "  field: $(field_text | tr '\n' '|' | cut -c1-90)"
}
lands_as() {
  shows_as "$1"
  soon draft_text "$1"
  report "$check: the draft on disk holds the same text" test $? = 0
  echo "  draft: $(draft_text | tr '\n' '|' | cut -c1-90)"
}

start() {
  tap_text 6
  letters would
  lands_as "would$walk"
}
inside() {
  local at places=()
  for ((at = 1; at < ${#walk}; at++)); do places+=("${walk:0:at}$1${walk:at}"); done
  (IFS='|'; echo "(${places[*]})")
}
middle() {
  tap_text 200
  letters would
  lands_as "$(inside would)"
}
fast() {
  tap_text 200
  between_keys=0 letters would
  lands_as "$(inside would)"
}
autocorrect() {
  cursor_after 4
  letters " teh"
  sleep 1
  "$drive" shot "$check-bar" >/dev/null
  letters " dog"
  lands_as 'walk the dog along the river path'
}
suggestion() {
  cursor_after 4
  letters " besi"
  sleep 1
  "$drive" shot "$check-bar" >/dev/null
  press_keys middle_word
  letters ok
  lands_as 'walk beside ok ?along the river path'
}
selection() {
  cursor_after 5
  select_right 5
  letters beside
  lands_as 'walk beside the river path'
}
delete() {
  cursor_after 10
  press_keys back back back
  letters so
  lands_as 'walk also the river path'
}
paste() {
  cursor_after 15
  select_right 6
  adb shell input keycombination CTRL_LEFT C
  cursor_after 5
  adb shell input keycombination CTRL_LEFT V
  letters ok
  lands_as 'walk river ?okalong the river path'
}
line_break() {
  cursor_after 4
  press_keys enter
  letters run
  lands_as 'walk\nrun along the river path'
}
emoji() {
  cursor_after 4
  press_keys emoji
  sleep 2
  "$drive" shot emoji-keys >/dev/null
  adb shell input tap 80 1900
  adb shell input tap 85 2180
  sleep 1
  letters ok
  lands_as 'walk\p{Extended_Pictographic}\p{Emoji_Component}*ok along the river path'
}
note_text() { adb shell cat "$target" | tr -d '\r' | awk 'fences == 2; /^---$/ { fences++ }'; }
saved() {
  cursor_after 4
  letters ing
  "$drive" tap "done with the note" >/dev/null
  soon note_text 'walking along the river path'
  report "saved: the note on disk holds the text" test $? = 0
}
once() {
  letters walk
  cursor_after 3
  letters would
}

for check in $cases; do
  if ! opens "$check"; then
    report "$check: the field opens" false
    continue
  fi
  case $check in
    inbox_note | inbox_title) once && lands_as walwouldk ;;
    evergreen | reference | command) once && shows_as walwouldk ;;
    name_* | capture_*) "${check#*_}" ;;
    *) "$check" ;;
  esac
done
adb shell am force-stop "$package"
adb shell "rm -f '$target' /data/data/$package/files/monkey-tasks-draft-*"
"$drive" log >/dev/null

echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: letters typed inside a text land where the cursor is"
