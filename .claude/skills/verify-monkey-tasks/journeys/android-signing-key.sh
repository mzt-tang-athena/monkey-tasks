#!/usr/bin/env bash
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
source "$here/android-env.sh"

usage() {
  cat <<'USAGE'
usage: android-signing-key.sh <published.apk> [phase ...]

Proves the move from the public debug key to a private key, on the emulator
that android-launch.sh started with the published APK. It signs copies of that
APK with throwaway keys, which it makes in SIGNING_WORK and never reuses for a
release.

  keep        update the published app to the new key, and compare its data
  refuse      try to replace it with APKs the owner did not sign
  fresh       new installs, and phones that skip releases
  floor       a phone below the rotation's Android version
  permission  why the public key keeps the permission right, and its cost
  backup      whether Android's backup crosses the change of key

Env: SIGNING_WORK, default the run folder. DEBUG_KEYSTORE, default the one in
app/node_modules/expo/template.tgz. SYNC_PORT, default 8793.
USAGE
}

published=${1:-}
[[ -f "$published" ]] || { usage >&2; exit 2; }
shift
phases=("$@")
((${#phases[@]})) || phases=(keep refuse fresh floor permission backup)

run=$("$drive" new-run)
work=${SIGNING_WORK:-$run/signing}
mkdir -p "$work"
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
export PATH="$JAVA_HOME/bin:$tools:$PATH"
base_code=$(aapt2 dump badging "$published" | sed -n "s/^package: .* versionCode='\([0-9]*\)'.*/\1/p")
abi=$(adb shell getprop ro.product.cpu.abi | tr -d '\r')
sync_port=${SYNC_PORT:-8793}
listener=""
failures=0

pass() { echo "PASS: $*"; }
fail() { echo "FAIL: $*"; failures=$((failures + 1)); }
finish() {
  local rc=$?
  trap - EXIT
  [[ -z "$listener" ]] || kill "$listener" 2>/dev/null || true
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
}
throwaway_key owner
throwaway_key attacker
owner=(--ks "$work/THROWAWAY-owner.p12" --ks-pass "file:$work/THROWAWAY-owner.pass")
attacker=(--ks "$work/THROWAWAY-attacker.p12" --ks-pass "file:$work/THROWAWAY-attacker.pass")

lineage() {
  local name=$1 to=$2
  shift 2
  local -n signer=$to
  apksigner rotate --out "$work/$name.lineage" --old-signer "${public[@]}" "$@" --new-signer "${signer[@]}"
}
release_signing="$(cd "$here/../../../.." && pwd)/scripts/release-signing.sh"
as_the_owner() {
  RELEASE_KEYSTORE="$work/THROWAWAY-owner.p12" python3 -I "${release_signing%/*}/with-terminal.py" \
    "$work/THROWAWAY-owner.pass" "$release_signing" --dir "$work/signing" "$@" 2>"$work/terminal.txt" ||
    { cat "$work/terminal.txt" >&2; return 1; }
}
[[ -f "$work/signing/release.lineage" ]] || as_the_owner adopt "$work/THROWAWAY-owner.p12"
lineage no-permission owner --set-permission false
lineage rollback owner --set-rollback true
lineage forged attacker

candidate=$work/candidate.apk
build() {
  local code=$1 signer=$2 floor=${3:-28} history=${4:-release}
  python3 -I "$here/apk-variant.py" "$published" "$work/unsigned.apk" "$code" "$abi"
  zipalign -f -P 16 4 "$work/unsigned.apk" "$candidate"
  if [[ "$signer $floor $history" == "owner 28 release" ]]; then
    as_the_owner sign "$candidate" "$candidate" >/dev/null
    return
  fi
  local history_file=$work/$history.lineage
  [[ $history == release ]] && history_file=$work/signing/release.lineage
  local -a args
  case $signer in
    public) args=("${public[@]}") ;;
    owner) args=("${public[@]}" --next-signer "${owner[@]}" --lineage "$history_file" --rotation-min-sdk-version "$floor") ;;
    owner-alone) args=("${owner[@]}") ;;
    forged) args=("${public[@]}" --next-signer "${attacker[@]}" --lineage "$work/forged.lineage" --rotation-min-sdk-version "$floor") ;;
  esac
  apksigner sign --v4-signing-enabled false "${args[@]}" "$candidate"
}

installed_code() { adb shell dumpsys package "$PKG" | sed -n 's/^ *versionCode=\([0-9]*\).*/\1/p' | sed -n 1p; }
signers() { adb shell dumpsys package "$PKG" | sed -n 's/^ *signatures=PackageSignatures{[^ ]* \(.*\)}.*/\1/p' | sed -n 1p; }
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

open_settings() {
  "$drive" has settings-screen && return 0
  "$drive" swipe "add task" 0 200 300 >/dev/null
  "$drive" wait command-search 20 >/dev/null
  "$drive" tap Settings >/dev/null
  "$drive" wait settings-screen 20 >/dev/null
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
fill() {
  reveal "$1"
  "$drive" tap "$1" >/dev/null
  adb shell input text "$2"
  hide_keyboard
}
start_listener() {
  : >"$run/sync-requests.log"
  node -e '
    const { createHash } = require("node:crypto");
    const { appendFileSync } = require("node:fs");
    const [log, port] = process.argv.slice(1);
    require("node:http").createServer((request, response) => {
      const token = createHash("sha256").update(request.headers.authorization ?? "").digest("hex").slice(0, 16);
      appendFileSync(log, `${request.method} ${request.url.split("?")[0]} bearer=${token}\n`);
      response.writeHead(503).end();
    }).listen(Number(port), "127.0.0.1");
  ' "$run/sync-requests.log" "$sync_port" &
  listener=$!
}
request_count() { grep -c . "$run/sync-requests.log" || true; }
wait_for_request() {
  local seen=$1 deadline=$((SECONDS + 40))
  until (($(request_count) > seen)); do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
}
private_files() {
  adb shell "cd /data/data/$PKG && find files shared_prefs databases no_backup -type f 2>/dev/null | sort | xargs -r sha256sum" | tr -d '\r'
}
facts() {
  adb shell dumpsys package "$PKG" | grep -E '^ *(appId|userId|firstInstallTime|versionCode)=|POST_NOTIFICATIONS: granted' | sed 's/^ *//' | sort -u
  echo "signers $(signers)"
  adb shell dumpsys activity permissions | tr -d '\r' | grep -o 'content://com.android.externalstorage[^ ]*obsidian-vault[^ ]*' | sort -u
  echo "alarms $(adb shell dumpsys alarm | grep -c "RTC_WAKEUP.*$PKG" || true)"
}
path_of() { adb shell "find '$VAULT_DIR' -name '$1.md'" | tr -d '\r' | sed -n 1p; }
in_tray() { adb shell dumpsys notification --noredact | grep -c "NotificationRecord(.*${1// /%2520}.md:" || true; }

keep_phase() {
  local stamp task reminder due note token sent hash deadline
  stamp=$(adb shell date +%H%M%S | tr -d '\r')
  echo "== the published app, $(signers)"
  task="Signing task $stamp"
  "$drive" tap "add task" >/dev/null
  "$drive" keyboard up 30 >/dev/null
  "$drive" type "$task" >/dev/null
  "$drive" tap "send task" >/dev/null
  deadline=$((SECONDS + 30))
  until [[ -n $(path_of "$task") ]]; do
    ((SECONDS < deadline)) || { fail "the published app did not save the task"; break; }
    sleep 1
  done
  echo "  the app saved the task to $(path_of "$task")"
  hide_keyboard
  "$drive" has "add task" || "$drive" key BACK >/dev/null
  "$drive" wait "add task" 10 >/dev/null

  start_listener
  token="THROWAWAY-token-$stamp"
  open_settings
  fill Server "10.0.2.2:$sync_port"
  fill Token "$token"
  reveal "Save sync settings"
  sent=$(request_count)
  "$drive" tap "Save sync settings" >/dev/null
  wait_for_request "$sent" || fail "the published app sent nothing to the sync server"
  hash=$(tail -1 "$run/sync-requests.log" | sed 's/.*bearer=//')
  echo "  the sync server saw bearer $hash"

  reminder="Signing reminder $stamp"
  due=$(adb shell "date -d @\$((\$(date +%s) + 300)) +%Y-%m-%dT%H:%M" | tr -d '\r')
  note="$run/reminder.md"
  printf -- '---\nkind: "[[tasks]]"\ncreated: 2026-11-25\ntitle: %s\ndue: %s\nreminders:\n  - %s\n---\nProbe body.\n' "$reminder" "$due" "$due" >"$note"
  adb push "$note" "$VAULT_DIR/Tasks/$reminder.md" >/dev/null
  "$drive" restart >/dev/null
  sleep 10
  adb shell input keyevent HOME
  adb shell am force-stop com.android.documentsui
  sleep 2
  facts >"$run/facts-before.txt"
  private_files >"$run/files-before.txt"
  cat "$run/facts-before.txt" | sed 's/^/  before: /'

  build $((base_code + 1)) owner
  take accepts "the update with the new key and the lineage" -r "$candidate"
  private_files >"$run/files-after.txt"
  facts >"$run/facts-after.txt"
  cat "$run/facts-after.txt" | sed 's/^/  after:  /'
  if diff <(grep -v -E '^(versionCode|signers|alarms)' "$run/facts-before.txt") <(grep -v -E '^(versionCode|signers|alarms)' "$run/facts-after.txt"); then
    pass "the user id, install time, notification permission and folder grant are the same"
  else
    fail "the update changed the app's identity or its grants"
  fi
  echo "  private files: $(grep -c . "$run/files-before.txt") before, $(grep -c . "$run/files-after.txt") after, $(comm -12 <(sort "$run/files-before.txt") <(sort "$run/files-after.txt") | grep -c .) the same byte for byte"
  if [[ -z $(comm -23 <(sed 's/^[^ ]*  //' "$run/files-before.txt" | sort) <(sed 's/^[^ ]*  //' "$run/files-after.txt" | sort)) ]]; then
    pass "no private file is missing after the update"
  else
    fail "a private file is missing after the update"
  fi

  echo "  waiting for the reminder due $due, with the app not opened since the update"
  deadline=$((SECONDS + 420))
  until (($(in_tray "$reminder") > 0)); do
    ((SECONDS < deadline)) || break
    "$drive" run >/dev/null
    sleep 5
  done
  (($(in_tray "$reminder") > 0)) && pass "the reminder set before the update rang after it" || fail "the reminder set before the update never rang"

  sent=$(request_count)
  "$drive" restart >/dev/null
  "$drive" has "connect vault folder" && fail "the app asks for the vault folder again" || pass "the app reads the vault with no new folder grant"
  "$drive" shot keep-lists >/dev/null
  "$drive" scroll-to "task-row:$task" >/dev/null 2>&1 && pass "the app shows the task added before the update" || fail "the app does not show the task"
  open_settings
  reveal Server
  grep -q "10.0.2.2:$sync_port" <<<"$("$drive" text Server)" && pass "Settings still shows the sync server" || fail "Settings lost the sync server"
  reveal "Sync now"
  "$drive" shot keep-settings >/dev/null
  "$drive" tap "Sync now" >/dev/null
  wait_for_request "$sent" || fail "the updated app sent nothing to the sync server"
  if [[ "$(tail -1 "$run/sync-requests.log" | sed 's/.*bearer=//')" == "$hash" ]]; then
    pass "the token in encrypted storage opens after the update: bearer $hash again"
  else
    fail "the updated app sent another token"
  fi
  kill "$listener" 2>/dev/null || true
  listener=""
}

moved_phone() {
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) owner
  adb install -r "$candidate" >/dev/null
  echo "  on the phone: version code $(installed_code), $(signers)"
}

refuse_phase() {
  echo "== a phone that took the new key"
  moved_phone
  build $((base_code + 1)) public
  take refuses "the public key at the same version" -r "$candidate"
  build $((base_code + 2)) public
  take refuses "the public key at a higher version" -r "$candidate"
  take refuses "the published 1.5.2 APK, a downgrade" -r "$published"
  take refuses "the published 1.5.2 APK with the downgrade flag" -r -d "$published"
  build $((base_code + 2)) forged
  take refuses "a stranger's key with a lineage forged from the public key" -r "$candidate"
  build "$base_code" owner
  take refuses "an older release with the new key" -r "$candidate"
  build $((base_code + 2)) owner
  take accepts "the next release with the new key and the lineage" -r "$candidate"

  echo "== the same phone if the lineage kept the rollback capability"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) owner 28 rollback
  adb install -r "$candidate" >/dev/null
  build $((base_code + 2)) public
  take accepts "the public key again, which is why rollback stays off" -r "$candidate"
}

fresh_phase() {
  echo "== a new install"
  clean_phone
  build $((base_code + 1)) owner
  take accepts "a new install of the new key" "$candidate"
  echo "  on the phone: $(signers)"
  build $((base_code + 2)) public
  take refuses "the public key over that new install" -r "$candidate"

  echo "== a phone on 1.5.2 that skips releases"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 5)) owner-alone
  take refuses "a later release with the new key and no lineage" -r "$candidate"
  build $((base_code + 5)) owner
  take accepts "a later release with the new key and the lineage" -r "$candidate"

  echo "== a phone that never took the new key"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) forged
  take accepts "a stranger's forged lineage, so the exposure lasts until the update" -r "$candidate"
}

floor_phase() {
  local sdk
  sdk=$(adb shell getprop ro.build.version.sdk | tr -d '\r')
  echo "== this phone is API $sdk, and the rotation starts at $((sdk + 1))"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) owner $((sdk + 1))
  take accepts "the update, read as the public key" -r "$candidate"
  echo "  on the phone: $(signers)"
  build $((base_code + 2)) public
  take accepts "the public key afterwards, so a phone below the floor gets no protection" -r "$candidate"

  echo "== a rotation that starts at 33 takes the v3.1 block"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) owner 33
  take accepts "the update with the v3.1 block" -r "$candidate"
  echo "  on the phone: $(signers)"
  build $((base_code + 2)) public
  take refuses "the public key after the v3.1 update" -r "$candidate"
  build $((base_code + 2)) owner 28
  take accepts "a later release that lowers the floor to 28" -r "$candidate"
  build $((base_code + 3)) owner $((sdk + 1))
  take refuses "a later release that raises the floor above this phone" -r "$candidate"
}

permission_phase() {
  local history want got probe=dev.monkey.signingprobe jar
  echo "== an update whose lineage takes the permission right from the public key"
  clean_phone
  adb install "$published" >/dev/null
  build $((base_code + 1)) owner 28 no-permission
  take refuses "it, because this app declares a permission of its own" -r "$candidate"
  local wanted="$PKG.DYNAMIC_RECEIVER_NOT_EXPORTED_PERMISSION"
  jar=$(ls "$ANDROID_HOME"/platforms/*/android.jar | sort -V | tail -1)
  printf '<manifest xmlns:android="http://schemas.android.com/apk/res/android" package="%s"><uses-sdk android:minSdkVersion="24" android:targetSdkVersion="35"/><uses-permission android:name="%s"/><application android:hasCode="false"/></manifest>' "$probe" "$wanted" >"$work/AndroidManifest.xml"
  aapt2 link -o "$work/probe.apk" --manifest "$work/AndroidManifest.xml" -I "$jar"
  apksigner sign --v4-signing-enabled false "${public[@]}" "$work/probe.apk"
  echo "== another app signed with the public key asks for this app's own signature permission"
  for history in release no-permission; do
    adb uninstall "$probe" >/dev/null 2>&1 || true
    clean_phone
    build $((base_code + 1)) owner 28 "$history"
    adb install "$candidate" >/dev/null
    adb install "$work/probe.apk" >/dev/null
    got=$(adb shell dumpsys package "$probe" | tr -d '\r' | sed -n "s/^ *$wanted: granted=\([a-z]*\).*/\1/p" | sed -n 1p)
    want=false
    [[ $history == release ]] && want=true
    [[ "${got:-false}" == "$want" ]] && pass "$history lineage: granted=${got:-false}" || fail "$history lineage: granted=${got:-none}, not $want"
  done
  adb uninstall "$probe" >/dev/null 2>&1 || true
}

restore_into() {
  local token
  token=$(adb shell bmgr list sets | tr -d '\r' | sed -n 's/^ *\([0-9a-f]*\) :.*/\1/p' | sed -n 1p)
  adb shell bmgr restore "$token" "$PKG" | tr -d '\r' >"$run/restore-$1.txt"
  adb shell "cat /data/data/$PKG/shared_prefs/signing-probe.xml 2>/dev/null" | grep -c 'signing-probe-value' || true
}
plant_backup() {
  local owner_id
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 8
  adb shell input keyevent HOME
  owner_id=$(adb shell stat -c %u "/data/data/$PKG" | tr -d '\r')
  adb shell "mkdir -p /data/data/$PKG/shared_prefs && echo '<map><string name=\"k\">signing-probe-value</string></map>' >/data/data/$PKG/shared_prefs/signing-probe.xml && chown -R $owner_id:$owner_id /data/data/$PKG/shared_prefs && restorecon -R /data/data/$PKG/shared_prefs" 2>/dev/null
  adb shell bmgr backupnow "$PKG" | tr -d '\r' | grep -E "$PKG|finished" | sed 's/^/  /'
}
backup_phase() {
  local before found
  before=$(adb shell bmgr transport com.android.localtransport/.LocalTransport | tr -d '\r')
  echo "  $before"
  adb shell bmgr enable true >/dev/null
  echo "== a backup the published app made"
  clean_phone
  adb install "$published" >/dev/null
  plant_backup
  clean_phone
  build $((base_code + 1)) owner
  adb install "$candidate" >/dev/null
  found=$(restore_into moved)
  [[ "$found" == 1 ]] && pass "it restores into the app with the new key" || fail "it did not restore into the app with the new key"
  echo "== a backup the app with the new key made"
  plant_backup
  clean_phone
  adb install "$published" >/dev/null
  found=$(restore_into public)
  [[ "$found" == 0 ]] && pass "it does not restore into an app with the public key" || fail "it restored into an app with the public key"
  clean_phone
  build $((base_code + 1)) owner
  adb install "$candidate" >/dev/null
  found=$(restore_into owner)
  [[ "$found" == 1 ]] && pass "it restores into the app with the new key" || fail "it did not restore into the app with the new key"
}

echo "phone: Android $(adb shell getprop ro.build.version.release | tr -d '\r'), API $(adb shell getprop ro.build.version.sdk | tr -d '\r'), $abi"
echo "published APK: version code $base_code, sha256 $(sha256sum "$published" | cut -c1-16)"
for phase in "${phases[@]}"; do
  case $phase in
    keep | refuse | fresh | floor | permission | backup) "${phase}_phase" ;;
    *) usage >&2; exit 2 ;;
  esac
done
echo "signing key: $failures failed check(s)"
