#!/usr/bin/env bash
set -uo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/../scripts/android-env.sh"
source "$here/../scripts/android-drafts.sh"

cases=${*:-comes_back bytes gesture background link clash gone}
head='---\nkind: \"[[resources]]\"\ncreated: 2030-01-02T03:04\n---\n'
kept=/data/local/tmp/inbox-note
wanted=/data/local/tmp/inbox-wanted

put_note() {
  note="$1$(date +%H%M%S)"
  file="$VAULT_DIR/Inbox/$note.md"
  adb shell "printf -- '$2' > '$file' && cp '$file' $kept"
}
rewrite() { adb shell "printf -- '$1' > '$file' && cp '$file' $kept"; }
untouched() { adb shell "cmp -s '$file' $kept"; }
holds_typed_text() {
  local deadline=$((SECONDS + 20))
  adb shell "cp $kept $wanted && printf -- '$word' >> $wanted"
  until adb shell "cmp -s '$file' $wanted"; do ((SECONDS < deadline)) || return 1; sleep 0.5; done
}
keyboard_up() { grep -q "mInputShown=true" <<<"$(adb shell dumpsys input_method)"; }
at_inbox() { "$drive" wait "add note" 25 >/dev/null 2>&1 && ! shows "note body"; }
at_note() { "$drive" wait "note body" 25 >/dev/null 2>&1; }
app_left() {
  local deadline=$((SECONDS + 15))
  while adb shell dumpsys activity activities | grep topResumedActivity | grep "$package" | cat >/dev/null; do
    ((SECONDS < deadline)) || return 1
    sleep 0.5
  done
}
open_card() {
  force_stop
  "$drive" wait "Inbox Notes" 60 >/dev/null && "$drive" tap "Inbox Notes" >/dev/null &&
    "$drive" wait "~note-card:" 30 >/dev/null && "$drive" scroll-to "note-card:$note.md" >/dev/null &&
    "$drive" tap "note-card:$note.md" >/dev/null && at_note
}
type_at_the_end() {
  word="$1$(date +%H%M%S)"
  "$drive" tap "note body" >/dev/null && "$drive" keyboard up 30 >/dev/null
  adb shell input keycombination CTRL_LEFT MOVE_END
  adb shell input text "$word"
  sleep 1
}
hide_keyboard() {
  if keyboard_up; then
    "$drive" key BACK
    "$drive" keyboard down 10 >/dev/null 2>&1
  fi
}
go_back() {
  hide_keyboard
  "$drive" key BACK
}
gesture_back() {
  hide_keyboard
  adb shell input swipe 2 1200 700 1200 150
}
link_to() {
  local uri
  uri=$(node -e '
    const path = (text) => encodeURIComponent(`primary:Documents/obsidian-vault${text}`);
    const root = "content://com.android.externalstorage.documents/tree";
    console.log(encodeURIComponent(`${root}/${path("")}/document/${path(`/Inbox/${process.argv[1]}.md`)}`));
  ' "$1")
  adb shell am start -W -a android.intent.action.VIEW -d "'monkeytasks:///note/$uri'" "$package" >/dev/null 2>&1
}
opens_no_note() {
  "$drive" wait "add task" 45 >/dev/null 2>&1 || return 1
  sleep 3
  ! shows "note body"
}

comes_back() {
  local change
  for change in change_font_size kill_in_background force_stop; do
    adb shell settings put system font_scale 1.0
    put_note comesback "${head}First line\nSecond line\n"
    report "$change: the note opens" open_card
    type_at_the_end typed
    "$change" >/dev/null
    sleep 3
    report "$change: the text is on screen" shown "$word"
    "$drive" shot "inbox-$change" >/dev/null
    report "$change: the note's file has not changed" untouched
    go_back
    report "$change: Back saves the text, and only the text" holds_typed_text
    report "$change: Back goes to the Inbox" at_inbox
    report "$change: the draft goes once it is saved" draft_gone
    force_stop
    report "$change: the next start opens no note" opens_no_note
  done
  adb shell settings put system font_scale 1.0
}

bytes() {
  local shape text lf='\n' crlf='\r\n'
  local -A shapes=(
    [unix]="${head}One\nTwo\n"
    [windows]="${head//"$lf"/"$crlf"}One\\r\\nTwo\\r\\n"
    [mixed]="${head}One\\r\\nTwo\nThree\\r\\n"
    [marked]="\\357\\273\\277${head}One\nTwo\n"
    [plain]="One\nTwo"
    [spaced]="${head}\n\n  One  \n\n\n"
  )
  for shape in unix windows mixed marked plain spaced; do
    text=${shapes[$shape]}
    put_note "$shape" "$text"
    report "$shape: the note opens" open_card
    go_back
    report "$shape: Back goes to the Inbox" at_inbox
    report "$shape: Back with nothing typed keeps every byte" untouched
    report "$shape: the note opens again" open_card
    type_at_the_end typed
    go_back
    report "$shape: Back adds the typed text and changes no other byte" holds_typed_text
  done
}

gesture() {
  adb shell cmd overlay enable com.android.internal.systemui.navbar.gestural >/dev/null 2>&1
  put_note gesture "${head}One\n"
  report "gesture: the note opens" open_card
  gesture_back
  report "gesture: it goes back with nothing typed" at_inbox
  report "gesture: it keeps every byte" untouched
  report "gesture: the note opens again" open_card
  type_at_the_end typed
  gesture_back
  report "gesture: it saves the text" holds_typed_text
  report "gesture: it goes to the Inbox" at_inbox
}

background() {
  put_note background "${head}One\n"
  report "background: the note opens" open_card
  type_at_the_end typed
  "$drive" key HOME >/dev/null
  sleep 2
  report "background: leaving the app writes nothing" untouched
  start_app
  report "background: the text is there on return" shown "$word"
  go_back
  report "background: Back saves it" holds_typed_text
}

link() {
  local first
  put_note other "${head}Another note\n"
  first=$note
  put_note link "${head}One\n"
  adb shell am force-stop "$package"
  link_to "$note"
  report "link: it opens the note" at_note
  type_at_the_end typed
  go_back
  report "link: Back saves the text" holds_typed_text
  report "link: Back leaves the app, as a link does" app_left

  put_note leaves "${head}One\n"
  report "link away: the note opens" open_card
  type_at_the_end typed
  link_to "$first"
  report "link away: the other note shows" shown "Another note"
  report "link away: it writes nothing" untouched
  force_stop
  report "link away: the text comes back" shown "$word"
  go_back
  report "link away: Back saves it" holds_typed_text
}

clash() {
  put_note clash "${head}One\n"
  report "clash: the note opens" open_card
  type_at_the_end typed
  rewrite "${head}Their text\n"
  go_back
  report "clash: Back asks" shown "This note changed"
  report "clash: the text is still there" shows "~$word"
  report "clash: their text is still in the file" untouched
  "$drive" shot inbox-clash >/dev/null
  force_stop
  report "clash: the text comes back after a restart" shown "$word"
  go_back
  report "clash: Back asks again" shown "This note changed"
  "$drive" tap "reload the note, discarding the draft" >/dev/null
  report "clash: Reload shows their text" shown "Their text"
  report "clash: Reload drops the draft" draft_gone
  go_back
  report "clash: their text stays in the file" untouched
}

gone() {
  put_note gone "${head}One\n"
  report "gone: the note opens" open_card
  type_at_the_end typed
  adb shell am force-stop "$package"
  adb shell rm "$file"
  start_app
  report "gone: the toast offers the text" "$drive" wait "copy the unsaved text" 45
  report "gone: the toast shows the text" shows "~$word"
  "$drive" shot inbox-gone >/dev/null
  "$drive" tap "discard the unsaved text" >/dev/null
  report "gone: Discard ends the draft" draft_gone
  rewrite "${head}One\n"
  report "gone: the note opens when it is back" open_card
  report "gone: the text does not come back" not_shown "$word"
}
not_shown() { ! shows "~$1"; }

for each in $cases; do "$each"; done

"$drive" log inbox-edit >/dev/null
echo "evidence: $run"
((fail == 0)) || exit 1
echo "pass: an Inbox edit comes back, and Back saves only what was typed"
