#!/usr/bin/env bash
# Stop the emulator this skill started on $ANDROID_VERIFY_PORT. Evidence
# stays. The AVD stays too, so the next launch skips creating it.
#
#   android-cleanup.sh               stop our emulator
#   android-cleanup.sh --delete-avd  also delete the AVD and its disk
set -uo pipefail
. "$(dirname "$0")/emulator-lock.sh"
source "$(dirname "$0")/android-env.sh"

pid=$(state_get pid)
watcher=$(state_get watcher)
if our_watcher "$watcher"; then
  kill "$watcher" 2>/dev/null
fi
if ours "$pid"; then
  if stop_emulator; then
    echo "stopped emulator pid $pid on port $EMU_PORT"
  else
    echo "pid $pid did not stop" >&2
  fi
else
  echo "no emulator of ours on port $EMU_PORT, so nothing was killed"
fi
run=$(state_get run)
rm -f "$ASTATE" "$ASTATE.tmp" "$STATE/android-$EMU_PORT".*.xml "$IDLE_STAMP"
rm -rf "$STATE/android-$EMU_PORT-seed"

if [[ "${1:-}" == --delete-avd ]]; then
  if pgrep -f -- "-avd $AVD " >/dev/null; then
    echo "$AVD is in use by a running emulator, so it stays" >&2
  else
    avdmanager delete avd -n "$AVD" >/dev/null 2>&1 && echo "deleted AVD $AVD"
  fi
fi
echo "evidence kept in ${run:-$EVIDENCE_ROOT}"
