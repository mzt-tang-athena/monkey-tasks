# Sourced by the android-* scripts. Names, paths and the state of one
# emulator instance. One instance per console port.
if ((BASH_VERSINFO[0] < 5)); then
  echo "$0 needs bash 5, and this is $BASH_VERSION. On a Mac: brew install bash" >&2
  exit 1
fi
source "$(dirname "${BASH_SOURCE[0]}")/env.sh"

export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
export ANDROID_SDK_ROOT="$ANDROID_HOME"
export JAVA_HOME="${JAVA_HOME:-$HOME/Android/jdk}"
export PATH="$ANDROID_HOME/platform-tools:$ANDROID_HOME/emulator:$ANDROID_HOME/cmdline-tools/latest/bin:$PATH"

source "$(dirname "${BASH_SOURCE[0]}")/android-host.sh" || exit 1
SYSTEM_IMAGE="system-images;android-35;google_apis;$HOST_ABI"
DEVICE_PROFILE="pixel_7"
# pixel_7 is 1080 by 2400 px at 420 dpi. Swipes and scrolls assume it.
SCREEN_W=1080
SCREEN_H=2400
source "$(dirname "${BASH_SOURCE[0]}")/android-port.sh" || exit 1
# One AVD per port, so two lanes boot at once. The emulator refuses to
# run one AVD twice, and the launch creates this one when it is missing.
AVD="${ANDROID_VERIFY_AVD:-monkey-tasks-verify-$EMU_PORT}"
SERIAL="emulator-$EMU_PORT"
export ANDROID_SERIAL="$SERIAL"
PKG="dev.monkey.monkeytasks"
VAULT_DIR="/sdcard/Documents/obsidian-vault"
DEVICE_TZ="Pacific/Auckland"
UI="$SKILL_DIR/scripts/android-ui.mjs"
# The last screen tree that android-drive.sh read.
UIXML="$STATE/android-$EMU_PORT.ui.xml"

# One line per key: pid, run (the evidence dir), apk, apk_sha, watcher.
ASTATE="$STATE/android-$EMU_PORT.state"
LOGFILE="$STATE/android-$EMU_PORT.emulator.log"
# The idle watcher stops an emulator that nobody has touched for this
# long. Every android script stamps a touch when it sources this file, so
# the stamp says the lane is still at work. A leftover emulator holds
# memory outside the heavy lock, so it must not outlive its use.
IDLE_STAMP="$STATE/android-$EMU_PORT.used"
IDLE_SECS="${ANDROID_VERIFY_IDLE:-300}"

state_get() { if [[ -f "$ASTATE" ]]; then sed -n "s/^$1=//p" "$ASTATE" | tail -1; fi; }
state_set() {
  touch "$ASTATE"
  grep -v "^$1=" "$ASTATE" >"$ASTATE.tmp" || true
  echo "$1=$2" >>"$ASTATE.tmp"
  mv "$ASTATE.tmp" "$ASTATE"
}

# True when $1 is alive and is the emulator this skill started on our port.
ours() {
  [[ -n "${1:-}" ]] && grep -q -- "-avd $AVD -port $EMU_PORT " < <(host_cmdline "$1")
}

our_watcher() {
  [[ -n "${1:-}" && "$(host_cmdline "$1") " == *"$SKILL_DIR/scripts/android-idle-watch.sh $EMU_PORT "* ]]
}

booted() {
  [[ "$(adb -s "$SERIAL" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" == 1 ]]
}

# An open notification shade covers the app, and no task row can show
# under it. A run that ended with the shade open leaves it for the next
# one, so every start of the app shuts it first. A closed shade makes
# this a no-op.
collapse_shade() { adb -s "$SERIAL" shell cmd statusbar collapse >/dev/null 2>&1 || true; }

# Stop the emulator this skill started on our port and wait for it to go.
# android-cleanup.sh and the idle watcher both stop it this way.
stop_emulator() {
  local pid
  pid=$(state_get pid)
  ours "$pid" || return 0
  adb -s "$SERIAL" emu kill >/dev/null 2>&1
  for _ in $(seq 1 30); do
    ours "$pid" || return 0
    sleep 1
  done
  kill "$pid" 2>/dev/null
  sleep 2
  ours "$pid" && return 1
  return 0
}

# A script that sources this file is a script at work on the emulator.
# It stamps use only when an emulator of ours is up, so a launch that has
# not booted yet does not start the idle clock.
if [[ -n "$(state_get pid)" ]]; then
  touch "$IDLE_STAMP" 2>/dev/null || true
fi

wait_for_host_room() {
  local limit load waited=0 secs=${ANDROID_VERIFY_LOAD_WAIT:-600}
  local deadline=$((SECONDS + secs))
  limit=$(host_load_bar)
  [[ -n "$limit" ]] || return 0
  limit=${ANDROID_VERIFY_MAX_LOAD:-$limit}
  until load=$(host_load) && awk -v l="$load" -v m="$limit" 'BEGIN { exit !(l < m) }'; do
    if ((SECONDS >= deadline)); then
      echo "host load $load stayed at or above $limit for $secs s, so the emulator would starve." \
        "Stop something, or set ANDROID_VERIFY_MAX_LOAD."
      return 1
    fi
    ((waited)) || echo "host load $load is at or above $limit, 1.5 per core; waiting for room"
    waited=1
    sleep 2
  done
  ((waited == 0)) || echo "host load $load is below $limit; going on"
}

phone_zone() { adb shell cmd alarm set-timezone "$1" >/dev/null; }

phone_leaves_midday() {
  phone_zone "$DEVICE_TZ" || echo "the phone did not go back to $DEVICE_TZ. The next android-launch.sh sets it." >&2
}

phone_to_midday() {
  local hour offset
  hour=$(adb shell date -u +%H | tr -d '\r')
  if ! [[ $hour =~ ^[0-9]{2}$ ]]; then
    echo "the phone gave no hour, only '$hour'" >&2
    return 1
  fi
  hour=$((10#$hour))
  trap phone_leaves_midday EXIT
  trap 'exit 1' HUP TERM
  adb shell cmd time_zone_detector set_auto_detection_enabled false
  phone_zone "$(printf 'Etc/GMT%+d' $((hour - 12)))"
  offset=$(adb shell date +%z | tr -d '\r')
  if [[ $offset != "$(printf '%+03d00' $((12 - hour)))" ]]; then
    echo "the phone did not move to midday: its offset is '$offset' at $hour:00 UTC" >&2
    return 1
  fi
}

phone_tomorrow() {
  local now day
  now=$(adb shell date +%s | tr -d '\r')
  if ! [[ $now =~ ^[0-9]+$ ]]; then
    echo "the phone gave no clock, only '$now'" >&2
    return 1
  fi
  day=$(adb shell date -d "@$((now + 86400))" +%F | tr -d '\r')
  if ! [[ $day =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
    echo "the phone gave no date for tomorrow, only '$day'" >&2
    return 1
  fi
  echo "$day"
}

GUEST_TRACE=/sys/kernel/tracing/instances/verify
trace_failed_allocations() {
  adb -s "$SERIAL" shell "mkdir -p $GUEST_TRACE && cd $GUEST_TRACE/events/kmem/mm_page_alloc &&
    echo 'pfn == 18446744073709551615' >filter && echo 1 >enable" >/dev/null 2>&1 || true
}

adb_server_log() {
  local log
  log=$(timeout 5 adb server-status 2>/dev/null | sed -n 's/^log_absolute_path: "\(.*\)"$/\1/p')
  echo "${log:-${TMPDIR:-/tmp}/adb.$(id -u).log}"
}

mark_adb_log() {
  host_adb_log=$(adb_server_log)
  host_adb_log_start=$(($(wc -l 2>/dev/null <"$host_adb_log" || echo 0) + 1))
}

save_adb_log() {
  local run=$1 step=$2
  [[ -d "$run" ]] || return 0
  {
    echo "== host adb server, $host_adb_log"
    tail -n "+$host_adb_log_start" "$host_adb_log" | grep -F "$SERIAL"
    if ours "$(state_get pid)"; then
      timeout 10 adb -s "$SERIAL" wait-for-device
      echo "== guest adbd"
      timeout 20 adb -s "$SERIAL" logcat -d -v threadtime -s adbd | tail -200
      echo "== guest memory allocations that failed, largest first"
      timeout 20 adb -s "$SERIAL" shell \
        "echo \"uptime \$(cut -d' ' -f1 /proc/uptime) is \$(date '+%F %T.%N')\"
        sed -n 's/.*order=\([0-9]*\).*/\1 &/p' $GUEST_TRACE/trace | sort -rn | sed -n 1,200p | cut -d' ' -f2-"
    fi
  } >"$run/failed-$(date +%H%M%S)-${step//\//-}.adb.log" 2>&1 </dev/null
}

forget_typed_text() {
  local files="/data/data/$PKG/files"
  adb shell "am force-stop $PKG; rm -f $files/monkey-tasks-draft-* $files/monkey-tasks-journal-line-*"
}

sample_note() {
  local found
  found=$(cd "$APP/src/lib/vault/sample" && find . -name "$1.md" | sed 's|^\./[^/]*/||' | sort -u)
  if [[ -z "$found" || "$found" == *$'\n'* ]]; then
    echo "the sample vault holds no single note named '$1', only '$found'" >&2
    return 1
  fi
  echo "$found"
}

new_run() {
  local run="$EVIDENCE_ROOT/android-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$run"
  state_set run "$run"
  echo "$run"
}
