#!/usr/bin/env bash
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
source "$here/android-env.sh"
source "$here/android-grant.sh"

usage() {
  cat <<'USAGE'
usage: android-signing-key.sh <published.apk> [phase ...]

Proves the move from the public debug key to a private key, on the emulator
that android-launch.sh started with the published APK. It signs copies of that
APK with throwaway keys, which it makes in SIGNING_WORK and never reuses for a
release.

  reinstall  a phone with data: the update, the uninstall, the new install,
             the folder, the settings, the sync and a reminder
  refuse     what a phone with the new key takes afterwards, and what not
  probe      an app that the public key signed starts code inside ours
  backup     what Android's own backup brings back after the reinstall
  unsent     text that waits on the phone, and where the app shows it

Env: SIGNING_WORK, default the run folder. DEBUG_KEYSTORE, default the one in
app/node_modules/expo/template.tgz. SYNC_PORT, default 8793.
USAGE
}

published=${1:-}
[[ -f "$published" ]] || { usage >&2; exit 2; }
shift
phases=("$@")
((${#phases[@]})) || phases=(reinstall refuse probe backup unsent)

run=$("$drive" new-run)
work=${SIGNING_WORK:-$run/signing}
mkdir -p "$work"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/build-tools/37.0.0:$PATH"
base_code=$(aapt2 dump badging "$published" | sed -n "s/^package: .* versionCode='\([0-9]*\)'.*/\1/p")
abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')
sync_port=${SYNC_PORT:-8793}
server=""
failures=0

lap() { echo "  $*"; }
pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; failures=$((failures + 1)); }
check() {
  local what=$1
  shift
  if "$@"; then pass "$what"; else fail "$what"; fi
}
finish() {
  local rc=$?
  trap - EXIT
  [[ -z "$server" ]] || kill "$server" 2>/dev/null || true
  adb uninstall "$PKG" >/dev/null 2>&1 || true
  ((rc == 0)) || echo "FAIL: the journey stopped early, exit $rc"
  echo "evidence: $run"
  ((rc == 0 && failures == 0)) && exit 0
  exit 1
}
trap finish EXIT

debug_keystore=${DEBUG_KEYSTORE:-$work/debug.keystore}
if [[ ! -f "$debug_keystore" ]]; then
  tar -xzOf "$APP/node_modules/expo/template.tgz" package/android/app/debug.keystore >"$debug_keystore"
fi
public=(--ks "$debug_keystore" --ks-pass pass:android --key-pass pass:android --ks-key-alias androiddebugkey)

throwaway_key() {
  local name=$1
  [[ -f "$work/THROWAWAY-$name.p12" ]] && return 0
  (umask 077 && openssl rand -hex 24 >"$work/THROWAWAY-$name.pass")
  keytool -genkeypair -keystore "$work/THROWAWAY-$name.p12" -storetype PKCS12 \
    -storepass:file "$work/THROWAWAY-$name.pass" -alias release -keyalg RSA -keysize 4096 \
    -sigalg SHA256withRSA -validity 36500 -dname "CN=THROWAWAY TEST KEY $name" >/dev/null 2>&1
  chmod 600 "$work/THROWAWAY-$name.p12"
}
throwaway_key owner
throwaway_key stranger
stranger=(--ks "$work/THROWAWAY-stranger.p12" --ks-pass "file:$work/THROWAWAY-stranger.pass")

release_signing="$(cd "$here/../../../.." && pwd)/scripts/release-signing.sh"
export RELEASE_KEYSTORE="$work/THROWAWAY-owner.p12"
export RELEASE_KEY_PASSWORD_COMMAND="$work/password-command"
printf '#!/bin/sh\ncat "%s"\n' "$work/THROWAWAY-owner.pass" >"$RELEASE_KEY_PASSWORD_COMMAND"
chmod 700 "$RELEASE_KEY_PASSWORD_COMMAND"
[[ -d "$work/signing" ]] ||
  python3 -I "${release_signing%/*}/with-terminal.py" "$work/THROWAWAY-owner.pass" \
    "$release_signing" --dir "$work/signing" adopt "$RELEASE_KEYSTORE"
"$release_signing" --dir "$work/signing" check

candidate=$work/candidate.apk
build() {
  local code=$1 signer=$2
  python3 -I "$here/apk-variant.py" "$published" "$work/unsigned.apk" "$code" "$abi"
  zipalign -f -P 16 4 "$work/unsigned.apk" "$candidate"
  case $signer in
    owner) "$release_signing" --dir "$work/signing" sign "$candidate" "$candidate" >/dev/null ;;
    public) apksigner sign --v4-signing-enabled false "${public[@]}" "$candidate" ;;
    stranger) apksigner sign --v4-signing-enabled false "${stranger[@]}" "$candidate" ;;
  esac
}

installed_code() { adb shell dumpsys package "$PKG" | sed -n 's/^ *versionCode=\([0-9]*\).*/\1/p' | sed -n 1p; }
take() {
  local want=$1 what=$2 reply before after
  shift 2
  before=$(installed_code)
  reply=$(adb install "$@" 2>&1 | tr -d '\r' | grep -E 'Success|Failure|INSTALL_' | sed 's/^adb: failed to install [^ ]*: //' | sed -n 1p) || true
  after=$(installed_code)
  echo "  version code ${before:-none} to ${after:-none}: $reply"
  if [[ $want == accepts && $reply == Success ]]; then
    pass "the phone accepts $what"
  elif [[ $want == refuses && $reply == *INSTALL_FAILED* && "$before" == "$after" ]]; then
    pass "the phone refuses $what"
  else
    fail "the phone should have said '$want' to $what"
  fi
}
clean_phone() { adb uninstall "$PKG" >/dev/null 2>&1 || true; }

shows() { "$drive" has "$1" >/dev/null 2>&1; }
hides() { ! shows "$1"; }
shown() { "$drive" wait "$1" "${2:-20}" >/dev/null 2>&1; }
equals() { [[ "$1" == "$2" ]] || { echo "  '$1' is not '$2'"; return 1; }; }
keep_the_emulator() { touch "$IDLE_STAMP"; }
within() {
  local deadline=$((SECONDS + $1))
  until "${@:2}"; do
    ((SECONDS < deadline)) || return 1
    keep_the_emulator
    sleep 1
  done
}

hide_keyboard() {
  grep -q 'mInputShown=true' <<<"$(adb shell dumpsys input_method)" || return 0
  adb shell input keyevent KEYCODE_BACK
  sleep 1
}
reveal() {
  hide_keyboard
  "$drive" scroll-to "$1" down >/dev/null 2>&1 || "$drive" scroll-to "$1" up >/dev/null
}
open_settings() {
  shows settings-screen && return 0
  "$drive" swipe "add task" 0 200 300 >/dev/null
  "$drive" wait command-search 20 >/dev/null
  "$drive" tap Settings >/dev/null
  "$drive" wait settings-screen 20 >/dev/null
}
fill() {
  reveal "$1"
  "$drive" tap "$1" >/dev/null
  adb shell input text "$2"
  hide_keyboard
}
sync_row_is() { equals "$("$drive" text "$1" 5 2>/dev/null)" "$2" >/dev/null; }
type_the_sync_server() {
  open_settings
  fill Server "10.0.2.2:$sync_port"
  fill Token "$token"
  reveal "Save sync settings"
  "$drive" tap "Save sync settings" >/dev/null
  reveal sync-last
  check "Last sync says Just now" within 40 sync_row_is sync-last "Just now"
  check "Not sent yet says Nothing waiting" sync_row_is sync-unsent "Nothing waiting"
  check "Last error says None" sync_row_is sync-error "None"
}

token="THROWAWAY-token-$(openssl rand -hex 8)"
start_server() {
  (umask 077 && printf '%s\n' "$token" >"$work/sync-token")
  rm -f "$work/sync.db" "$work/sync.db-shm" "$work/sync.db-wal"
  node --no-warnings "$here/sync-server.mjs" "$work/sync.db" "$sync_port" "$work/sync-token" >"$run/sync-server.log" 2>&1 &
  server=$!
  within 20 grep -q listening "$run/sync-server.log"
}
server_facts() {
  node -e '
    fetch(`http://127.0.0.1:${process.argv[1]}/facts`).then((reply) => reply.json()).then((facts) => {
      const { tasks, changes, rows, pushes, pulls, refused } = facts;
      if (process.argv[2] === "rows") console.log(`${tasks} tasks, ${changes} changes, rows ${rows}`);
      else console.log(`${pushes} pushes, ${refused} refused, pulls ${pulls.map(({ since, sent }) => `since ${since} sent ${sent}`).join("; ")}`);
    });
  ' "$sync_port" "$1"
}

private_files() {
  adb shell "cd /data/data/$PKG 2>/dev/null && find files shared_prefs databases no_backup -type f 2>/dev/null | sort" | tr -d '\r'
}
unsent_files() {
  private_files | grep -E 'monkey-tasks-(draft|journal-line|press|action-failures|planned-write)' || true
}
unsent_texts() {
  local file
  for file in $(unsent_files); do
    echo "  ${file##*/}: $(adb shell "cat /data/data/$PKG/$file" | tr -d '\r' | sed 's#"content://[^"]*"#"content://..."#g')"
  done
}
holds_text() { grep -q -- "$1" <<<"$(unsent_texts)"; }
app_settings() { adb shell "cat /data/data/$PKG/files/monkey-tasks-settings.json 2>/dev/null" | tr -d '\r'; }
vault_sums() { adb shell "cd '$VAULT_DIR' && find . -type f | sort | while read -r note; do sha256sum \"\$note\"; done" | tr -d '\r'; }
task_notes() { adb shell "grep -rl '\[\[tasks\]\]' '$VAULT_DIR'" | grep -c .; }
path_of() { adb shell "find '$VAULT_DIR' -name '$1.md'" | tr -d '\r' | sed -n 1p; }
made() { [[ -n $(path_of "$1") ]]; }
vault_has() { adb shell "grep -rqF '$1' '$VAULT_DIR'"; }
vault_lacks() { ! vault_has "$1"; }
in_tray() { grep -q "NotificationRecord(.*${1// /%2520}.md:" < <(adb shell dumpsys notification --noredact); }
alarms() { adb shell dumpsys alarm | grep -c "RTC_WAKEUP.*$PKG" || true; }

restart_app() {
  adb shell am force-stop "$PKG"
  sleep 2
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 8
}
first_start() {
  grep -q "$PKG" < <(adb shell "pm list packages $PKG")
  open_app_to_the_vault
  check "a new install asks for the vault folder" shows "connect vault folder"
  "$drive" shot "$1-connect" >/dev/null
  grant_the_vault
  if shown permission_allow_button 25; then
    "$drive" shot "$1-notifications" >/dev/null
    "$drive" tap permission_allow_button >/dev/null
    pass "the app asks to send notifications"
  fi
  "$drive" wait "~task-row:" 90 >/dev/null
}
add_a_task() {
  "$drive" tap "add task" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  "$drive" type "$1" >/dev/null
  "$drive" tap "send task" >/dev/null
  within 30 made "$1" || fail "the app did not save $1"
  hide_keyboard
  shows "add task" || "$drive" key BACK >/dev/null
  "$drive" wait "add task" 10 >/dev/null
}
leave_text_in_add() {
  "$drive" tap "add task" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  "$drive" type "$1" >/dev/null
  sleep 1
  hide_keyboard
  shows "add task" || "$drive" key BACK >/dev/null
  "$drive" wait "add task" 10 >/dev/null
}
set_a_reminder() {
  local due note="$run/reminder.md"
  due=$(adb shell "date -d @\$((\$(date +%s) + $2)) +%Y-%m-%dT%H:%M" | tr -d '\r')
  printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-25\ntitle: %s\ndue: %s\nreminders:\n  - %s\n---\nProbe body.\n' "$1" "$due" "$due" >"$note"
  adb shell mkdir -p "$VAULT_DIR/Tasks"
  adb push "$note" "$VAULT_DIR/Tasks/$1.md" >/dev/null
  echo "  $1 rings at $due"
}

reinstall_phase() {
  local stamp task reminder lost rows
  stamp=$(adb shell date +%H%M%S | tr -d '\r')
  task="Signing task $stamp" reminder="Signing reminder $stamp" lost="Never sent $stamp"
  echo "== the published app, with data"
  start_server
  rows=$(server_facts rows)
  echo "  the server holds $rows"
  add_a_task "$task"
  set_a_reminder "$reminder" 480
  "$drive" restart >/dev/null
  open_settings
  reveal Sunday
  "$drive" tap Sunday >/dev/null
  type_the_sync_server
  "$drive" shot before-settings >/dev/null
  "$drive" restart >/dev/null
  leave_text_in_add "$lost"
  check "text in Add waits in the app's private files" holds_text "$lost"
  echo "  settings before: $(app_settings)"
  private_files >"$run/private-before.txt"
  echo "  private files before: $(grep -c . "$run/private-before.txt")"
  echo "  alarms before: $(alarms)"
  adb shell input keyevent HOME
  sleep 3
  vault_sums >"$run/vault-before.txt"
  echo "  vault before: $(grep -c . "$run/vault-before.txt") files, $(task_notes) tasks"

  echo "== the release with the new key"
  build $((base_code + 1)) owner
  take refuses "the new key as an update" -r "$candidate"
  adb uninstall "$PKG" | sed 's/^/  uninstall: /'
  equals "$(private_files)" "" && pass "the uninstall deletes every private file" || fail "private files stay after the uninstall"
  vault_sums >"$run/vault-uninstalled.txt"
  check "the uninstall leaves every vault file the same, byte for byte" cmp -s "$run/vault-before.txt" "$run/vault-uninstalled.txt"
  echo "  alarms after the uninstall: $(alarms)"
  take accepts "a new install of the new key" "$candidate"
  first_start after
  sleep 5
  "$drive" shot after-lists >/dev/null
  check "the app shows the task added before the reinstall" "$drive" scroll-to "task-row:$task"
  echo "  settings after: $(app_settings)"
  echo "  alarms after the folder grant: $(alarms)"
  check "the text in Add is gone for good" vault_lacks "$lost"
  check "no private file holds it" equals "$(unsent_files)" ""

  echo "== settings and sync again"
  "$drive" restart >/dev/null
  open_settings
  reveal Server
  check "the sync server is empty again" hides "10.0.2.2:$sync_port"
  "$drive" shot after-settings >/dev/null
  type_the_sync_server
  "$drive" shot after-sync >/dev/null
  echo "  the server saw $(server_facts requests)"
  check "the server holds the same rows: nothing lost, nothing twice" equals "$(server_facts rows)" "$rows"
  adb shell input keyevent HOME
  sleep 3
  vault_sums >"$run/vault-after.txt"
  echo "  vault after: $(grep -c . "$run/vault-after.txt") files, $(task_notes) tasks"
  check "every vault file is the same after the reinstall and the sync" cmp -s "$run/vault-before.txt" "$run/vault-after.txt"
  diff "$run/vault-before.txt" "$run/vault-after.txt" || true

  echo "  waiting for the reminder"
  check "the reminder set before the reinstall rings after it" within 600 in_tray "$reminder"
  kill "$server" 2>/dev/null || true
  server=""
}

refuse_phase() {
  echo "== a phone that took the new key"
  clean_phone
  build $((base_code + 1)) owner
  take accepts "a new install of the new key" "$candidate"
  build $((base_code + 1)) public
  take refuses "the public key at the same version" -r "$candidate"
  build $((base_code + 2)) public
  take refuses "the public key at a higher version" -r "$candidate"
  take refuses "the published APK, a downgrade" -r "$published"
  take refuses "the published APK with the downgrade flag" -r -d "$published"
  build $((base_code + 2)) stranger
  take refuses "a stranger's key at a higher version" -r "$candidate"
  build "$base_code" owner
  take refuses "an older release with the new key" -r "$candidate"
  build $((base_code + 2)) owner
  take accepts "the next release with the new key, as an update" -r "$candidate"
}

build_the_probe() {
  local folder=$work/probe jar=$ANDROID_HOME/platforms/android-35/android.jar
  rm -rf "$folder"
  mkdir -p "$folder/src" "$folder/classes"
  cat >"$folder/AndroidManifest.xml" <<MANIFEST
<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="dev.monkey.signingprobe">
  <uses-sdk android:minSdkVersion="24" android:targetSdkVersion="35"/>
  <application android:label="probe"/>
  <instrumentation android:name="signingprobe.Probe" android:targetPackage="$PKG"/>
</manifest>
MANIFEST
  cat >"$folder/src/Probe.java" <<'JAVA'
package signingprobe;
public class Probe extends android.app.Instrumentation {
    public void onCreate(android.os.Bundle arguments) { start(); }
    public void onStart() {
        android.os.Bundle found = new android.os.Bundle();
        found.putString("ran_as_uid", String.valueOf(android.os.Process.myUid()));
        found.putString("private_files", String.valueOf(getTargetContext().fileList().length));
        finish(-1, found);
    }
}
JAVA
  javac -source 8 -target 8 -nowarn -classpath "$jar" -d "$folder/classes" "$folder/src/Probe.java" 2>/dev/null
  d8 --min-api 24 --lib "$jar" --output "$folder" "$folder"/classes/signingprobe/*.class
  aapt2 link -o "$folder/unsigned.apk" --manifest "$folder/AndroidManifest.xml" -I "$jar"
  (cd "$folder" && python3 -I -c 'import zipfile; zipfile.ZipFile("unsigned.apk", "a").write("classes.dex")')
  zipalign -f 4 "$folder/unsigned.apk" "$folder/public.apk"
  cp "$folder/public.apk" "$folder/stranger.apk"
  apksigner sign --v4-signing-enabled false "${public[@]}" "$folder/public.apk"
  apksigner sign --v4-signing-enabled false "${stranger[@]}" "$folder/stranger.apk"
}
adb_shell_runs_as() { equals "$(timeout 10 adb shell id -u 2>/dev/null | tr -d '\r')" "$1" >/dev/null; }
adb_shell_becomes() {
  adb "$1" >/dev/null 2>&1 || true
  within 60 adb_shell_runs_as "$2" || { echo "adb $1 did not give uid $2" >&2; exit 1; }
}
start_the_probe() {
  local signer=$1 found=$run/probe-$1-on-$2.txt
  adb uninstall dev.monkey.signingprobe >/dev/null 2>&1 || true
  adb install "$work/probe/$signer.apk" >/dev/null
  adb shell am instrument -w dev.monkey.signingprobe/signingprobe.Probe >"$found" 2>&1 || true
  grep -E 'ran_as_uid|private_files|SecurityException' "$found" | sed -n 1,3p | cut -c1-240 | sed 's/^/  /' || true
}
probe_ran() { grep -q "ran_as_uid=$2" "$run/probe-$1.txt"; }
probe_refused() {
  grep -q SecurityException "$run/probe-$1.txt" && ! grep -q ran_as_uid "$run/probe-$1.txt"
}
install_and_open() {
  clean_phone
  adb install "$1" >/dev/null
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 10
}
probe_phase() {
  local uid
  build_the_probe
  adb_shell_becomes unroot 2000
  echo "  the shell runs as uid 2000, because a root shell on a test image skips the signature check"
  echo "== another app starts code inside the published app"
  install_and_open "$published"
  uid=$(adb shell dumpsys package "$PKG" | sed -n 's/^ *appId=\([0-9]*\).*/\1/p' | sed -n 1p)
  start_the_probe stranger published
  check "the control: Android refuses an app that a stranger signed" probe_refused stranger-on-published
  start_the_probe public published
  check "the control: an app that the public key signed runs as ours, uid $uid" probe_ran public-on-published "$uid"
  echo "== the same two apps, on the release with the new key"
  build $((base_code + 1)) owner
  install_and_open "$candidate"
  start_the_probe stranger release
  check "Android refuses an app that a stranger signed" probe_refused stranger-on-release
  start_the_probe public release
  check "Android refuses an app that the public key signed" probe_refused public-on-release
  adb uninstall dev.monkey.signingprobe >/dev/null 2>&1 || true
  adb_shell_becomes root 0
}

install_and_restore() {
  adb logcat -c
  adb install "$2" >/dev/null
  sleep 15
  adb logcat -d >"$run/restore-$1.txt"
  private_files >"$run/restored-$1.txt"
  echo "  files before the first start: $(paste -sd' ' "$run/restored-$1.txt")"
  grep -E 'BackupManagerService|LocalTransport|RestoreEngine|FullRestore' "$run/restore-$1.txt" | cut -c1-200 | sed 's/^/  /' || true
}
backup_phase() {
  local transport=com.android.localtransport/.LocalTransport was
  echo "== Android's own backup, on a local transport"
  clean_phone
  adb install "$published" >/dev/null
  adb shell dumpsys package "$PKG" | tr -d '\r' | grep -o 'ALLOW_BACKUP' | sed -n 1p | sed 's/^/  the app says /'
  open_app_to_the_vault
  grant_the_vault
  shown permission_allow_button 25 && "$drive" tap permission_allow_button >/dev/null
  "$drive" wait "~task-row:" 90 >/dev/null
  open_settings
  reveal Sunday
  "$drive" tap Sunday >/dev/null
  sleep 2

  adb shell input keyevent HOME
  was=$(adb shell bmgr list transports | tr -d '\r' | sed -n 's/^ *\* //p')
  adb shell bmgr enable true >/dev/null
  adb shell bmgr transport "$transport" >/dev/null
  adb shell settings put secure backup_auto_restore 1
  adb shell bmgr backupnow "$PKG" | tr -d '\r' | grep -E "$PKG|finished" | sed 's/^/  /'
  echo "  files before: $(private_files | paste -sd' ' -)"

  clean_phone
  echo "  the control, the published APK again"
  install_and_restore published "$published"
  check "the control: the same signer gets shared preferences back" grep -q '^shared_prefs/' "$run/restored-published.txt"
  check "no backup holds the app's settings, its text or the folder" equals "$(grep -cE '^files/(monkey-tasks|vault-folder)' "$run/restored-published.txt" || true)" 0

  clean_phone
  build $((base_code + 1)) owner
  echo "  the release with the new key"
  install_and_restore release "$candidate"
  check "the new key gets nothing back" equals "$(grep -cE '^(shared_prefs|files)/' "$run/restored-release.txt" || true)" 0
  check "Android says the signer is the reason" grep -q "signatures do not match installed application for $PKG" "$run/restore-release.txt"
  first_start backup
  check "the new install starts on its own" shows "~task-row:"
  [[ -z $was ]] || adb shell bmgr transport "$was" >/dev/null
}

open_from_the_reminder() {
  local verb x y at
  adb shell cmd statusbar expand-notifications
  for _ in 1 2 3 4 5 6; do
    sleep 3
    grep -q "mCurrentFocus.*$PKG" < <(adb shell dumpsys window) && return 0
    "$drive" peek >/dev/null 2>&1
    read -r verb x y < <(node "$here/android-shade.mjs" "$UIXML" "$1" Done)
    [[ $verb == none ]] && return 1
    if [[ $verb == press ]]; then
      at=$(node "$UI" "$UIXML" find "$1") || return 1
      read -r x y _ <<<"$at"
    fi
    adb shell input tap "$x" "$y"
  done
  grep -q "mCurrentFocus.*$PKG" < <(adb shell dumpsys window)
}
sync_card_says_nothing_waits() {
  "$drive" restart >/dev/null
  open_settings
  reveal sync-unsent
  sync_row_is sync-unsent "Nothing waiting"
}
unsent_phase() {
  local stamp text note_task hidden reminder day journal line
  stamp=$(adb shell date +%H%M%S | tr -d '\r')
  echo "== text in Add that no one sent"
  clean_phone
  adb install "$published" >/dev/null
  open_app_to_the_vault
  grant_the_vault
  shown permission_allow_button 25 && "$drive" tap permission_allow_button >/dev/null
  "$drive" wait "~task-row:" 90 >/dev/null
  text="Unsent capture $stamp"
  leave_text_in_add "$text"
  unsent_texts
  check "the phone holds the text" holds_text "$text"
  check "Settings, Sync still says Nothing waiting" sync_card_says_nothing_waits
  "$drive" shot unsent-add-sync >/dev/null
  "$drive" restart >/dev/null
  check "a start shows no sign of it" hides "~$text"
  "$drive" tap "add task" >/dev/null
  check "Add shows it again" shown "~$text" 20
  "$drive" tap "send task" >/dev/null
  within 30 made "$text" || fail "the text did not save"
  check "nothing waits once it is sent" equals "$(sleep 3; unsent_files)" ""

  echo "== a Journal line, dismissed after its save failed"
  day=$(adb shell date +%F | tr -d '\r')
  journal="$VAULT_DIR/Journal/Daily/$day.md" line="Unsent line $stamp"
  printf '8:05\n- Woke up early\n' >"$run/journal.md"
  adb shell mkdir -p "${journal%/*}"
  adb push "$run/journal.md" "$journal" >/dev/null
  restart_app
  hide_keyboard
  shows "add task" || "$drive" key BACK >/dev/null
  "$drive" tap Journal >/dev/null
  "$drive" wait "Woke up early" 30 >/dev/null
  "$drive" tap "Tap to write" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  adb shell input text "${line// /%s}"
  sleep 1
  printf '8:05\n- Woke up early\n\n8:30\n- Another app wrote this\n' >"$run/journal.md"
  adb push "$run/journal.md" "$journal" >/dev/null
  "$drive" key BACK >/dev/null
  shown "~Your note changed in another app." 20 || fail "the save did not fail"
  "$drive" tap "dismiss the failure" >/dev/null
  sleep 2
  unsent_texts
  check "the phone holds the line" holds_text "$line"
  check "the vault lacks it" vault_lacks "$line"
  "$drive" shot unsent-journal-dismissed >/dev/null
  "$drive" dump unsent-journal-dismissed >/dev/null
  check "the page shows it like a saved line" shows "$line"
  restart_app
  check "the next start writes it to the vault" within 40 vault_has "$line"
  check "nothing waits after that start" equals "$(sleep 3; unsent_files)" ""

  echo "== a task's note, typed before a kill, and then a start from a reminder"
  note_task="Hidden note $stamp" hidden="hiddentext$stamp" reminder="Opens the app $stamp"
  adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: 2026-11-25\ndue: $day\n---\n' > '$VAULT_DIR/Tasks/$note_task.md'"
  set_a_reminder "$reminder" 180
  "$drive" restart >/dev/null
  "$drive" tap Lists >/dev/null
  "$drive" tap Today >/dev/null 2>&1 || true
  "$drive" scroll-to "task-row:$note_task" >/dev/null
  "$drive" tap "task-row:$note_task" >/dev/null
  "$drive" wait "Task name" 20 >/dev/null
  "$drive" tap "add note" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  adb shell input text "$hidden"
  sleep 1
  "$drive" key HOME >/dev/null
  sleep 2
  adb shell am kill "$PKG"
  within 300 in_tray "$reminder" || fail "the reminder never rang"
  [[ -z $(adb shell pidof "$PKG") ]] || echo "  the app ran again before the tap"
  open_from_the_reminder "$reminder" || fail "the reminder did not open the app"
  sleep 8
  "$drive" shot unsent-opened-by-reminder >/dev/null
  unsent_texts
  check "the phone holds the note text" holds_text "$hidden"
  check "the vault lacks it" vault_lacks "$hidden"
  check "Settings, Sync still says Nothing waiting" sync_card_says_nothing_waits
  "$drive" restart >/dev/null
  sleep 3
  "$drive" shot unsent-hidden-start >/dev/null
  "$drive" dump unsent-hidden-start >/dev/null
  check "a start opens no sheet and no message" hides "~$hidden"
  check "the phone still holds it" holds_text "$hidden"
  "$drive" tap Today >/dev/null 2>&1 || true
  "$drive" scroll-to "task-row:$note_task" >/dev/null
  "$drive" shot unsent-hidden-row >/dev/null
  check "the task's row shows no sign of it" hides "~$hidden"
  "$drive" tap "task-row:$note_task" >/dev/null
  check "only the open task shows it" shown "~$hidden" 20
  "$drive" shot unsent-hidden-found >/dev/null
}

echo "phone: Android $(adb shell getprop ro.build.version.release | tr -d '\r'), API $(adb shell getprop ro.build.version.sdk | tr -d '\r'), $abi"
echo "published APK: version code $base_code, sha256 $(sha256sum "$published" | cut -c1-16)"
for phase in "${phases[@]}"; do
  case $phase in
    reinstall | refuse | probe | backup | unsent) "${phase}_phase" ;;
    *) usage >&2; exit 2 ;;
  esac
done
echo "signing key: $failures failed check(s)"
((failures == 0))
