#!/usr/bin/env bash
# Boot the verification emulator, install an APK, seed and grant the
# sample vault, and stop when the app shows its first task row.
#
#   android-launch.sh <apk>      install this APK, then everything below
#   android-launch.sh            reuse the APK already on the emulator
#
# Safe to rerun. It creates the AVD when it is missing, reuses a running
# emulator of ours, reinstalls only a changed APK, and always reseeds the
# vault, so each launch starts from the same notes. The folder grant
# lives in the AVD's data, so it survives a cold boot and a reinstall.
# Launch walks the system picker only when the app asks for a folder.
# Env: ANDROID_VERIFY_PORT (5580), ANDROID_VERIFY_AVD
# (monkey-tasks-verify-<port>), ANDROID_VERIFY_MEMORY (2048 MB), MOTION (on),
# ANDROID_VERIFY_WAIT (180 s) for the wait on the device, FRESH=1 to
# clear the app data, then grant the folder and the notification
# permission again. LAUNCH_LOAD=<n> runs n busy loops on this script's
# CPUs from before the boot to the end. LAUNCH_TRACE=1 records a
# Perfetto trace of the app start. Every run keeps <run>/launch/ and
# prints launch-report.mjs's split of where its time went.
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

run=$(new_run)
out="$run/launch"
mkdir -p "$out"
t0r=$EPOCHREALTIME
phase() { awk -v n="$1" -v a="$t0r" -v b="$EPOCHREALTIME" 'BEGIN { printf "%s %.1f\n", n, b - a }' >>"$out/phases.txt"; }

load_pids=()
start_load() {
  local n=${LAUNCH_LOAD:-0} cpus pin=() i
  cpus=$(sed -n 's/^Cpus_allowed_list:[[:space:]]*//p' /proc/self/status)
  command -v taskset >/dev/null && pin=(taskset -c "$cpus")
  echo "burners $n cpus $cpus of $(nproc --all)" >"$out/load.txt"
  for ((i = 0; i < n; i++)); do
    "${pin[@]}" bash -c 'while kill -0 "$1" 2>/dev/null; do for ((j = 0; j < 100000; j++)); do :; done; done' \
      launch-load "$$" </dev/null >/dev/null 2>&1 &
    load_pids+=("$!")
  done
  while :; do
    echo "$((SECONDS - t0)) $(cut -d' ' -f1-3 /proc/loadavg)"
    sleep 5
  done >>"$out/load.txt" 2>/dev/null </dev/null &
  load_pids+=("$!")
  ((n == 0)) || lap "running $n busy loops on cpus $cpus"
}

host_sched() {
  local p t a b
  for p in $(pgrep -f -- "-avd $AVD -port $EMU_PORT "); do
    for t in /proc/"$p"/task/*/schedstat; do
      read -r a b _ <"$t" 2>/dev/null || continue
      t=${t%/schedstat}
      echo "$1 ${t##*/} $a $b"
    done
  done >>"$out/host-sched.txt"
}

guest_stat() {
  local line
  line=$(timeout 20 adb shell head -1 /proc/stat 2>/dev/null | tr -d '\r') || return 0
  if [[ "$line" == cpu* ]]; then echo "$1 $line" >>"$out/guest-stat.txt"; fi
}

started=0
ended=0
snap_end() {
  ((started == 1 && ended == 0)) || return 0
  ended=1
  host_sched end
  guest_stat end
}

finish() {
  local rc=$?
  set +e
  snap_end
  [[ -n "${am_pid:-}" ]] && kill "$am_pid" 2>/dev/null
  trace_stop "$out/trace.pftrace"
  ((started == 0)) || timeout 60 adb logcat -d -v time -T "$since" >"$out/logcat.txt" 2>&1
  { kill "${load_pids[@]}"; wait "${load_pids[@]}"; } 2>/dev/null
  ((rc == 0)) || phase stopped
  node "$SKILL_DIR/scripts/launch-report.mjs" "$out"
}
trap finish EXIT
start_load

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
phase booted
# Software rendering on a busy host makes System UI miss its ANR
# deadline, and the dialog then covers every screen. Hide the dialogs.
# An ANR still logs, and android-drive.sh log keeps those lines. A dialog
# that showed before this line stays, and the row wait below answers it.
until adb shell settings put global hide_error_dialogs 1; do
  ((SECONDS < deadline)) || { echo "the device took no settings in 600 s. Its log: $LOGFILE" >&2; exit 1; }
  sleep 2
done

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

become_root() {
  local secs=${ANDROID_VERIFY_WAIT:-180} deadline left out="" refused=0
  deadline=$((SECONDS + secs))
  until [[ "$(adb shell id -u 2>/dev/null | tr -d '\r')" == 0 ]] && booted; do
    ((SECONDS < deadline)) || { echo "no root shell on $SERIAL after $secs s. adb root said: $out. Its log: $LOGFILE" >&2; exit 1; }
    left=$((deadline - SECONDS))
    ((left > 0)) || continue
    if [[ "$(adb get-state 2>/dev/null)" == device ]] && ! out=$(timeout "$left" adb root 2>&1); then
      if ((refused == 0)); then
        lap "the device refused adb root ($out), asking again for up to $secs s"
      fi
      refused=$((refused + 1))
    fi
    sleep 2
  done
  if ((refused > 0)); then
    lap "adb root accepted after $refused refusals"
  fi
}
become_root
adb shell setprop persist.sys.timezone "$DEVICE_TZ"
adb shell svc power stayon true
adb shell settings put system screen_off_timeout 1800000
adb shell input keyevent KEYCODE_WAKEUP
adb shell wm dismiss-keyguard >/dev/null 2>&1 || true
scale=1
[[ "${MOTION:-on}" == off ]] && scale=0
for key in animator_duration_scale transition_animation_scale window_animation_scale; do
  adb shell settings put global "$key" "$scale"
done
phase root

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
phase installed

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
phase seeded

# With error dialogs hidden, Android kills an app that stops responding,
# so no wait can bring it back. It writes the threads' stacks before the
# kill. The main thread's stack names what held it. Keep them all.
mark=/data/local/tmp/verify-launch-start
app_anr() { adb logcat -d -b events -T "$since" -s am_anr 2>/dev/null | grep -F ",$PKG," >/dev/null; }
app_alive() { [[ -n "$(adb shell pidof "$PKG" 2>/dev/null | tr -d '\r')" ]]; }
keep_anr() {
  local out="$run/$1-anr" file main
  mkdir -p "$out"
  for file in $(adb shell find /data/anr -type f -newer "$mark" 2>/dev/null | tr -d '\r'); do
    adb pull "$file" "$out/" >/dev/null 2>&1 || true
  done
  adb logcat -d -v time -T "$since" >"$out/logcat.txt" 2>&1 || true
  adb shell dumpsys activity lastanr >"$out/lastanr.txt" 2>&1 || true
  { echo "device $(adb shell cat /proc/loadavg | tr -d '\r')"; echo "host $(cat /proc/loadavg)"; } >"$out/load.txt"
  main=$(awk -v pkg="$PKG" '/^Cmd line: /{app = ($3 == pkg)} app && /^"main"/{on = 1} on && /^$/{exit} on' "$out"/anr_* 2>/dev/null | head -40 || true)
  if [[ -n "$main" ]]; then
    echo "its main thread at the ANR:" >&2
    sed 's/^/  /' <<<"$main" >&2
  else
    echo "no main thread for $PKG in the pulled traces" >&2
  fi
  echo "ANR evidence: $out" >&2
}

collapse_shade
adb shell touch "$mark"
since="$(adb shell date +%s | tr -d '\r').000"
host_sched start
guest_stat start
started=1
if [[ "${LAUNCH_TRACE:-0}" == 1 ]]; then
  trace_start "$out/perfetto.out"
  phase traced
fi
phase started
adb shell am start -W -a android.intent.action.MAIN -c android.intent.category.LAUNCHER \
  -n "$PKG/.MainActivity" >"$out/am-start.txt" 2>&1 </dev/null &
am_pid=$!
# A kept grant shows a task row. A missing one shows the connect notice.
# A first start on a loaded host took over 90 s. Peek chooses Wait on an
# ANR dialog that covers the app.
on_screen() { node "$UI" "$UIXML" find "$1" >/dev/null; }
deadline=$((SECONDS + 240))
until "$drive" peek && { on_screen "~task-row:" || on_screen "connect vault folder"; }; do
  if app_anr; then
    while app_alive && ((SECONDS < deadline)); do sleep 1; done
    echo "the app stopped responding as it started, and Android closed it" >&2
    keep_anr start
    "$drive" dump start-anr >/dev/null || true
    exit 1
  fi
  ((SECONDS < deadline)) || { keep_anr start-stuck; "$drive" dump start-stuck >/dev/null || true; echo "the app showed neither a task row nor the connect notice. See $run/start-stuck.txt" >&2; exit 1; }
  sleep 1
done
phase rows
snap_end
if [[ -n "${TRACE_PID:-}" ]]; then
  sleep 5
  trace_stop "$out/trace.pftrace" || true
  phase trace-stopped
fi
if on_screen "connect vault folder"; then
  "$drive" tap "connect vault folder" >/dev/null
  # The picker opens where it was last. Read which folder it shows, take
  # one step toward Documents/obsidian-vault, and wait for the header to
  # change before the next step, so a tap never lands on the next screen.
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
  phase granted
else
  lap "kept the grant for $VAULT_DIR"
fi

"$drive" wait "~task-row:" 90 >/dev/null || { keep_anr rows; exit 1; }
"$drive" shot launch >/dev/null
"$drive" dump launch >/dev/null
lap "ready: a task row shows"
phase ready
echo "serial: $SERIAL"
echo "evidence: $run"
