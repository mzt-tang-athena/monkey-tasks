# Sourced by the android-* scripts. Names, paths and the state of one
# emulator instance. One instance per console port.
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
  [[ -n "${1:-}" ]] && host_cmdline "$1" | grep -q -- "-avd $AVD -port $EMU_PORT "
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

NOT_ON_SCREEN=77
step_run() { state_get run; }

run_step_and_exit() {
  local signal rc=0
  step=$1 step_child=""
  shift
  set +e
  for signal in HUP INT TERM; do
    trap "die_with_step $signal" "$signal"
  done
  (
    trap - INT
    STEP_CHILD=1 exec "$BASH" "$0" "$@"
  ) <&0 &
  step_child=$!
  wait "$step_child" || rc=$?
  if ((rc == NOT_ON_SCREEN)); then exit 1; fi
  if ((rc != 0)); then save_adb_log "$(step_run)" "$step" 20; fi
  exit "$rc"
}

die_with_step() {
  trap : HUP INT TERM
  if [[ -n "$step_child" ]]; then kill "$step_child" 2>/dev/null; fi
  save_adb_log "$(step_run)" "$step" 4
  trap - "$1"
  kill -s "$1" "$$"
}

largest_allocations_first() {
  cat <<'GUEST'
grep entries-in-buffer "$trace"
awk 'match($0, /order=[0-9]+/) { print substr($0, RSTART + 6, RLENGTH - 6), NR, $0 }' "$trace" |
  sort -k1,1nr -k2,2nr | head -n 200 | cut -d ' ' -f 3-
GUEST
}

save_adb_log() {
  local run=$1 step=$2 secs=$3 log
  [[ -d "$run" ]] || return 0
  log=$(adb_server_log)
  {
    echo "== host adb server, $log"
    grep -F "$SERIAL" "$log" | tail -200
    if [[ -s "${ADB_FAILURES:-}" ]]; then
      echo "== adb commands of this $step that failed"
      tail -200 "$ADB_FAILURES"
    fi
    if ours "$(state_get pid)"; then
      timeout "$((secs / 2))" adb -s "$SERIAL" wait-for-device
      echo "== guest adbd"
      timeout "$secs" adb -s "$SERIAL" logcat -d -v threadtime -s adbd | tail -200
      echo "== guest memory allocations that failed, largest first"
      timeout "$secs" adb -s "$SERIAL" shell \
        "echo \"uptime \$(cut -d' ' -f1 /proc/uptime) is \$(date '+%F %T.%N')\"
        trace=$GUEST_TRACE/trace
        $(largest_allocations_first)"
    fi
  } >"$run/failed-$(date +%H%M%S)-${step//\//-}.adb.log" 2>&1 </dev/null
}

new_run() {
  local run="$EVIDENCE_ROOT/android-$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$run"
  state_set run "$run"
  echo "$run"
}
