#!/usr/bin/env bash
# Boot the verification emulator, install an APK, seed and grant the
# sample vault, and stop when the app shows its first task row.
#
#   android-launch.sh <apk>      install this APK, then everything below
#   android-launch.sh            reuse the APK already on the emulator
#
# Safe to rerun. It creates the AVD when it is missing, reuses a running
# emulator of ours, reinstalls only a changed APK, and always reseeds the
# vault notes and the task database, so each launch starts from the same
# rows. The folder grant lives in the AVD's data, so it survives a cold
# boot and a reinstall. Launch walks the system picker when the app has no
# folder yet, from the Lists notice or the Journal screen.
# Env: ANDROID_VERIFY_PORT (5580), ANDROID_VERIFY_AVD
# (monkey-tasks-verify-<port>), ANDROID_VERIFY_MEMORY (2048 MB), MOTION (on),
# ANDROID_VERIFY_WAIT (180 s) for the wait on the device, FRESH=1 to
# clear the app data, then grant the folder and the notification
# permission again. SEED_DB=0 skips the database seed, for an upgrade
# check from the markdown app.
set -euo pipefail
# A wrapper such as `flock` hands its lock to this script as an open
# fd, on no fixed number. The emulator and the adb server outlive this
# script, so a copy they inherit would hold the lock for their whole
# life. Close every inherited fd above 2 before anything starts. Bash
# reads this script through fd 255, so that one stays.
for fd in "/proc/$$/fd/"*; do
  fd=${fd##*/}
  if ((fd > 2 && fd != 255)); then
    eval "exec $fd>&-"
  fi
done
source "$(dirname "$0")/android-env.sh"
trap 'echo "android-launch: stopped at line $LINENO. See $UIXML for the last screen." >&2' ERR
drive="$SKILL_DIR/scripts/android-drive.sh"
apk=${1:-}
t0=$SECONDS
lap() { echo "[$((SECONDS - t0))s] $*"; }

[[ -z "$apk" || -f "$apk" ]] || { echo "no APK at $apk" >&2; exit 1; }
"$SKILL_DIR/scripts/android-doctor.sh" --host || exit 1

if ! avdmanager list avd -c 2>/dev/null | grep -qx "$AVD"; then
  lap "creating AVD $AVD"
  echo no | avdmanager create avd -n "$AVD" -k "$SYSTEM_IMAGE" -d "$DEVICE_PROFILE" >/dev/null
fi

pid=$(state_get pid)
if ours "$pid"; then
  lap "reusing emulator pid $pid on $SERIAL"
else
  if adb devices | grep -q "^$SERIAL"; then
    echo "$SERIAL is taken by an emulator this skill did not start. Pick another ANDROID_VERIFY_PORT." >&2
    exit 1
  fi
  lap "booting $AVD on port $EMU_PORT"
  : >"$LOGFILE"
  # -no-window runs the headless qemu, which needs no audio or Qt libs.
  setsid emulator -avd "$AVD" -port "$EMU_PORT" -no-window -no-audio -no-boot-anim -no-snapshot \
    -gpu swiftshader_indirect -memory "${ANDROID_VERIFY_MEMORY:-2048}" -cores 2 \
    >>"$LOGFILE" 2>&1 </dev/null &
  pid=$!
  state_set pid "$pid"
  state_set watcher ""
fi
run=$(new_run)

# adb waits forever for a device that never appears. A launch that holds
# the heavy lock while it waits blocks every other lane, so bound the
# wait and stop with the emulator's log in hand.
wait_device() {
  local secs=${1:-180}
  if ! timeout "$secs" adb -s "$SERIAL" wait-for-device; then
    echo "no device $SERIAL after $secs s. Its log: $LOGFILE" >&2
    exit 1
  fi
}
wait_device "${ANDROID_VERIFY_WAIT:-180}"
deadline=$((SECONDS + 600))
until booted; do
  ours "$pid" || { echo "the emulator exited. Its log: $LOGFILE" >&2; exit 1; }
  ((SECONDS < deadline)) || { echo "no boot after 600 s. Its log: $LOGFILE" >&2; exit 1; }
  sleep 3
done
lap "booted"

# Start the watcher that stops this emulator once nobody uses it. It
# outlives this unit with the emulator, because the unit ends before the
# journeys do. A second launch on a live emulator keeps the first watcher.
start_idle_watch() {
  local watcher
  watcher=$(state_get watcher)
  if [[ -n "$watcher" ]] && kill -0 "$watcher" 2>/dev/null; then
    lap "idle watcher $watcher is up"
    return 0
  fi
  setsid "$SKILL_DIR/scripts/android-idle-watch.sh" >>"$LOGFILE" 2>&1 </dev/null &
  state_set watcher "$!"
  lap "idle watcher $! stops the emulator after ${IDLE_SECS}s of no use"
}
start_idle_watch

adb root >/dev/null
wait_device "${ANDROID_VERIFY_WAIT:-180}"
until booted; do sleep 1; done
adb shell setprop persist.sys.timezone "$DEVICE_TZ"
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
# Software rendering on a busy host makes System UI miss its ANR
# deadline, and the dialog then covers every screen. Hide the dialogs.
# An ANR still logs, and android-drive.sh log keeps those lines.
adb shell settings put global hide_error_dialogs 1
scale=1
[[ "${MOTION:-on}" == off ]] && scale=0
for key in animator_duration_scale transition_animation_scale window_animation_scale; do
  adb shell settings put global "$key" "$scale"
done

if [[ -n "$apk" ]]; then
  sha=$(sha256sum "$apk" | cut -c1-16)
  if [[ "$(state_get apk_sha)" == "$sha" ]] && adb shell pm path "$PKG" >/dev/null 2>&1; then
    lap "APK $sha already installed"
  else
    lap "installing $(basename "$apk")"
    adb install -r -g "$apk" >/dev/null
    state_set apk_sha "$sha"
    state_set apk "$(realpath "$apk")"
    lap "installed"
  fi
fi
adb shell pm path "$PKG" >/dev/null 2>&1 || { echo "$PKG is not installed. Pass an APK." >&2; exit 1; }

# A fresh vault for the device's today, in the device's zone.
adb shell am force-stop "$PKG"
if [[ "${FRESH:-0}" == 1 ]]; then
  adb shell pm clear "$PKG" >/dev/null
  # The clear drops the notification grant that install -g made, so
  # grant it back. Otherwise the app asks on its first vault read and
  # the prompt covers the app through the whole row wait.
  adb shell pm grant "$PKG" android.permission.POST_NOTIFICATIONS
  lap "cleared the app data"
fi
today=$(adb shell date +%F | tr -d '\r')
seed="$STATE/android-$EMU_PORT-seed"
(cd "$APP" && npx --no-install tsx "$SKILL_DIR/scripts/android-seed.ts" "$seed" "$today")
# A fresh AVD can mount /sdcard a few seconds after boot_completed, and
# the seed below needs it. A missing mount fails the first launch with
# "Transport endpoint is not connected".
mounted=0
for _ in $(seq 1 30); do
  if adb shell test -d "$(dirname "$VAULT_DIR")" 2>/dev/null; then
    mounted=1
    break
  fi
  sleep 1
done
if [ "$mounted" != 1 ]; then
  echo "android-launch: $(dirname "$VAULT_DIR") did not mount in 30 s" >&2
  exit 1
fi
adb shell rm -rf "$VAULT_DIR"
adb shell mkdir -p "$(dirname "$VAULT_DIR")"
adb push "$seed" "$VAULT_DIR" >/dev/null
lap "seeded $VAULT_DIR"
if [[ "${SEED_DB:-1}" == 1 ]]; then
  db="$STATE/android-$EMU_PORT-seed.db"
  (cd "$APP" && npx --no-install tsx "$SKILL_DIR/scripts/android-seed-db.ts" "$db" "$seed")
  "$SKILL_DIR/scripts/android-push-db.sh" "$db" >/dev/null
  lap "seeded the task database"
fi

collapse_shade
adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
# A kept grant shows a task row. A missing one shows the connect notice.
# An empty task database shows its empty line. A first start on a loaded
# host took over 90 s.
empty_line() {
  "$drive" has "~Nothing due today." || "$drive" has "~No unfiled tasks" ||
    "$drive" has "~Nothing on this list"
}
deadline=$((SECONDS + 240))
until "$drive" has "~task-row:" || "$drive" has "connect vault folder" || empty_line; do
  ((SECONDS < deadline)) || { "$drive" dump start-stuck >/dev/null; echo "the app showed no task row, empty list or connect notice. See $run/start-stuck.txt" >&2; exit 1; }
  sleep 1
done

# On the db app the Lists screen needs no vault, so the connect notice
# only shows on Journal and Inbox Notes. Open Journal once to grant.
if ! "$drive" has "connect vault folder" &&
  ! adb shell "test -f /data/data/$PKG/files/vault-folder.txt" 2>/dev/null; then
  "$drive" tap "Journal" >/dev/null
  "$drive" wait "connect vault folder" 30 >/dev/null || {
    echo "the Journal screen shows no connect notice on a fresh app" >&2
    exit 1
  }
fi
if "$drive" has "connect vault folder"; then
  "$drive" tap "connect vault folder" >/dev/null
  # The picker opens where it was last. Read which folder it shows, take
  # one step toward Documents/obsidian-vault, and wait for the header to
  # change before the next step, so a tap never lands on the next screen.
  on_screen() { node "$UI" "$UIXML" find "$1" >/dev/null; }
  tap_at() { local at; at=$(node "$UI" "$UIXML" find "$1") && set -- $at && adb shell input tap "$1" "$2"; }
  deadline=$((SECONDS + 180))
  "$drive" peek
  until on_screen ALLOW; do
    ((SECONDS < deadline)) || { "$drive" dump picker-stuck >/dev/null; echo "the folder picker did not reach Allow. See $run/picker-stuck.txt" >&2; exit 1; }
    header=$(node "$UI" "$UIXML" text "~Files " || true)
    # A folder can list nothing while it loads. A missed tap is fine, the
    # loop looks again.
    case "$header" in
      "Files in obsidian-vault") tap_at "USE THIS FOLDER" || true ;;
      "Files in Documents") tap_at "dir_list>>obsidian-vault" || true ;;
      "Files on "*) tap_at "dir_list>>Documents" || true ;;
      # No picker yet: a slow host can drop the first tap on the notice.
      "") tap_at "connect vault folder" || tap_at "Show roots" || true ;;
      *) tap_at "~sdk_gphone" || true ;;
    esac
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      sleep 1
      "$drive" peek
      on_screen ALLOW && break
      [[ "$(node "$UI" "$UIXML" text "~Files " || true)" != "$header" ]] && break
    done
    if [[ -z "$header" ]] && on_screen "~sdk_gphone"; then tap_at "~sdk_gphone" || true; sleep 2; "$drive" peek; fi
  done
  tap_at ALLOW
  lap "granted $VAULT_DIR"
  "$drive" tap "Lists" >/dev/null || true
else
  lap "kept the grant for $VAULT_DIR"
fi

if "$drive" has "~task-row:"; then
  "$drive" shot launch >/dev/null
  "$drive" dump launch >/dev/null
  lap "ready: a task row shows"
else
  "$drive" wait "~task-row:" 90 >/dev/null 2>&1 || true
  "$drive" shot launch >/dev/null
  "$drive" dump launch >/dev/null
  if "$drive" has "~task-row:"; then
    lap "ready: a task row shows"
  else
    lap "ready: the list is empty, no task row"
  fi
fi
echo "serial: $SERIAL"
echo "evidence: $run"
