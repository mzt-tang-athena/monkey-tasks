#!/usr/bin/env bash
# Native check on the emulator: the app's sync client against a scratch
# tasks server, never athena's. The server runs on the host. The
# emulator reaches the host's loopback as 10.0.2.2. A second device is
# sync-peer.mjs, a node client on the contracts functions.
#
# The APK must come from a build with EXPO_PUBLIC_SYNC_PROBE=1. The probe
# stands in for the screens that will write the database: Settings shows
# a probe row and a Write probe button, and a headless press writes the
# row before it pushes.
#
#   SYNC_TOKEN_FILE=<file with the scratch token> journeys/android-sync-client.sh [phase]
#
# Phases, in order, or `all`:
#   setup     type the server and token into Settings, sync once
#   converge  offline edits on both devices end equal, both ways
#   check     read the logs of the last press phase again
#   press     the reminder journey with the app killed, then the delay
#             from each press to the server's push
#
# Env: SYNC_SERVER (what the emulator types, default 10.0.2.2:8791),
# SYNC_HOST_URL (what this host calls, default http://127.0.0.1:8791),
# SYNC_SERVER_LOG (the scratch server's log, for the press delay),
# PEER_DB (the second device's file).
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
peer="$here/sync-peer.mjs"
source "$here/android-env.sh"

phase=${1:-all}
token_file=${SYNC_TOKEN_FILE:?SYNC_TOKEN_FILE names the scratch token file}
server=${SYNC_SERVER:-10.0.2.2:8791}
host_url=${SYNC_HOST_URL:-http://127.0.0.1:8791}
export PEER_DB=${PEER_DB:-$("$drive" run)/peer.db}
export PEER_URL=$host_url PEER_TOKEN_FILE=$token_file PEER_NODE=peer-node
run=$("$drive" run)

fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; "$drive" log sync-fail >/dev/null || true; exit 1; }
pass() { echo "pass: $*"; }

server_title() {
  curl -fsS -H "authorization: Bearer $(cat "$token_file")" "$host_url/tasks" |
    node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{const t=JSON.parse(s).tasks.find(t=>t.id==="5eed5eed5eed5eed5eed");console.log(t?t.title:"")})'
}

screen_text() { "$drive" text "$1" 5 2>/dev/null || true; }

wait_text() {
  local handle=$1 want=$2 secs=${3:-30} deadline got
  deadline=$((SECONDS + secs))
  until got=$(screen_text "$handle"); [[ $got == $want ]]; do
    ((SECONDS < deadline)) || fail "$handle reads '$got', not '$want', after $secs s"
    sleep 1
  done
}

open_settings() {
  "$drive" has settings-screen && return 0
  "$drive" swipe "add task" 0 200 300 >/dev/null
  "$drive" wait command-search 20 >/dev/null
  "$drive" tap Settings >/dev/null
  "$drive" wait settings-screen 20 >/dev/null
}

hide_keyboard() {
  if adb shell dumpsys input_method | grep -q 'mInputShown=true'; then
    adb shell input keyevent KEYCODE_BACK
    sleep 1
  fi
}

reveal() {
  hide_keyboard
  "$drive" scroll-to "$1" down >/dev/null 2>&1 || "$drive" scroll-to "$1" up >/dev/null
}

tap_sync_control() {
  reveal "$1"
  "$drive" tap "$1" >/dev/null
}

clear_field() {
  adb shell input keyevent 123 $(printf '67 %.0s' $(seq 1 90)) >/dev/null
}

fill() {
  local label=$1 value=$2
  reveal "$label"
  "$drive" tap "$label" >/dev/null
  clear_field
  adb shell input text "$value"
  hide_keyboard
}

airplane() {
  adb shell cmd connectivity airplane-mode "$1" >/dev/null
  sleep 4
}

write_probe() {
  tap_sync_control "Write probe"
  sleep 1
}

setup_phase() {
  open_settings
  fill Server "$server"
  fill Token "$(cat "$token_file")"
  tap_sync_control "Save sync settings"
  reveal sync-last
  wait_text sync-last "Just now" 40
  "$drive" shot sync-saved >/dev/null
  pass "Settings saved the server, and a sync ran"
}

converge_phase() {
  open_settings
  reveal sync-probe-title
  write_probe
  wait_text sync-unsent "Nothing waiting" 20
  title=$(screen_text sync-probe-title)
  [[ -n $title && $(server_title) == "$title" ]] || fail "the server holds '$(server_title)', the app wrote '$title'"
  pass "a probe write reached the server: $title"

  echo "round 1: the app's offline edit is the later one"
  airplane enable
  node "$peer" title "peer-early" >/dev/null
  sleep 2
  reveal "Write probe"
  write_probe
  late=$(screen_text sync-probe-title)
  reveal sync-unsent
  wait_text sync-unsent "1 change waiting" 10
  wait_text sync-error "Cannot reach the server" 30
  "$drive" shot offline-round-1 >/dev/null
  pass "offline: the write landed, 1 change waiting, error 'Cannot reach the server'"
  airplane disable
  catch_up
  [[ $(server_title) == "$late" ]] || fail "the server holds '$(server_title)', not the app's later edit '$late'"
  [[ $(node "$peer" sync | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).title))') == "$late" ]] ||
    fail "the second device did not take the app's later edit"
  pass "round 1: app, server and second device all hold '$late'"

  echo "round 2: the second device's offline edit is the later one"
  airplane enable
  reveal "Write probe"
  write_probe
  reveal sync-unsent
  wait_text sync-unsent "1 change waiting" 10
  sleep 2
  node "$peer" title "peer-late" >/dev/null
  airplane disable
  catch_up
  wait_text sync-probe-title "peer-late" 30
  [[ $(server_title) == "peer-late" ]] || fail "the server holds '$(server_title)', not peer-late"
  "$drive" shot converged-round-2 >/dev/null
  pass "round 2: app, server and second device all hold 'peer-late'"
}

# The retry timer backs off to two minutes, so a person taps Sync now.
catch_up() {
  local deadline=$((SECONDS + 90))
  reveal "Sync now"
  until "$drive" tap "Sync now" >/dev/null 2>&1 && sleep 3 &&
    [[ $(screen_text sync-unsent) == "Nothing waiting" && $(screen_text sync-error) == "None" ]]; do
    ((SECONDS < deadline)) || fail "the app never caught up after the network came back"
    sleep 3
  done
}

press_phase() {
  local before
  before=$(server_title)
  WAVE=tick "$(dirname "$0")/android-reminder-actions.sh" | tee "$run/press-journey.txt"
  check_phase
  [[ $(server_title) != "$before" ]] || fail "the server's probe row did not change"
}

# The device clock can sit a little off the host's, so each press is
# matched to the first unused push from two seconds before it to a
# minute after it, after the skew. A push serves one press.
check_phase() {
  local log=${SYNC_SERVER_LOG:?SYNC_SERVER_LOG names the scratch server log} device host
  adb logcat -d -v epoch -s ReactNativeJS:V | grep "sync-probe press" >"$run/press-probe.log" || true
  device=$(adb shell date +%s%3N | tr -d '\r')
  host=$(date +%s%3N)
  node - "$log" "$run/press-probe.log" "$((device - host))" <<'JS'
const fs = require("node:fs");
const [log, probe, skewText] = process.argv.slice(2);
const skew = Number(skewText);
const pushes = fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l))
  .filter((e) => e.event === "request" && e.path === "/push" && e.status === 200 && e.accepted > 0);
const wrote = [...fs.readFileSync(probe, "utf8").matchAll(/wrote=(\S+) (\d+)/g)].map((m) => Number(m[2]) - skew);
if (wrote.length === 0) { console.error("FAIL: no headless press wrote the probe"); process.exit(1); }
console.log(`device clock is ${skew} ms ahead of the host`);
let worst = 0;
for (const ms of wrote) {
  const at = pushes.findIndex((p) => {
    const ts = Date.parse(p.ts);
    return ts >= ms - 2000 && ts <= ms + 60000;
  });
  if (at < 0) { console.error(`FAIL: the press at ${ms} never reached the server within a minute`); process.exit(1); }
  const [push] = pushes.splice(at, 1);
  const delay = Date.parse(push.ts) - ms;
  worst = Math.max(worst, delay);
  console.log(`press wrote at ${new Date(ms).toISOString()}, the server took the push ${delay} ms later`);
}
if (worst > 60000) { console.error(`FAIL: a press took ${worst} ms to reach the server`); process.exit(1); }
console.log(`pass: ${wrote.length} headless presses reached the server, the slowest in ${worst} ms`);
JS
}

case $phase in
  setup) setup_phase ;;
  converge) converge_phase ;;
  press) press_phase ;;
  check) check_phase ;;
  all) setup_phase; converge_phase; press_phase ;;
  *) echo "phase is setup, converge, press or all" >&2; exit 2 ;;
esac
echo "evidence: $run"
