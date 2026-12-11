#!/usr/bin/env bash
# Ten fast taps on one tick, about 0.1 s apart, the way a thumb does it.
# `input tap` costs about 0.3 s on this host, which is slower than the
# tick's own 320 ms, so the taps go in as touch events: one 192-byte
# tap file written to the touchscreen node, in a loop on the device
# (ticket 20261210-fast-taps-on-a-tick).
#
#   journeys/android-tick-fast-taps.sh [row name] [taps]
#
# Records the burst's frames, the app log's lane and write breadcrumbs,
# and the note before and after. The row defaults to the first task row
# on screen. Needs an instance from android-launch.sh; the shell on that
# instance is root, which `/dev/input` needs.
set -euo pipefail
here="$(dirname "$0")"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

want=${1:-}
taps=${2:-10}
touch=/dev/input/event2
width=1080
height=2400
run=$("$drive" new-run)

fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }

# The first task row on screen, and its tick.
# A plain start: `restart` waits for a row, and Today can hold none.
collapse_shade
adb shell am force-stop "$PKG"
adb shell "monkey -p $PKG -c android.intent.category.LAUNCHER 1" >/dev/null 2>&1
sleep 3
# Today can hold nothing due; Main holds a row most days.
"$drive" tap "Main" >/dev/null 2>&1 || true
"$drive" dump tick >/dev/null
if [[ -z "$want" ]]; then
  want=$(node "$UI" "$UIXML" list |
    grep -o 'id="task-row:[^"]*"' |
    head -1 |
    sed 's/^id="task-row://; s/"$//')
fi
[[ -n "$want" ]] || fail "no task row on screen"
# The tick's label is the task's own name, inside the row's bounds.
bounds=$(node "$UI" "$UIXML" find "task-row:$want>>$want" 2>/dev/null) ||
  fail "no tick on the row '$want'"
read -r x y _ <<<"$bounds"

file=$(adb shell "find '$VAULT_DIR' -name '$want.md'" | tr -d '\r' | head -1)
[[ -n "$file" ]] || fail "no note named '$want.md' in the vault"
before=$(adb shell "cat '$file'" | tr -d '\r')
"$drive" shot before >/dev/null

# One tap as a binary touch down and up, scaled to the device's input
# range. A file write per tap beats a process start per event.
node --input-type=module -e '
  import { writeFileSync } from "node:fs";
  const [x, y, w, h, out] = process.argv.slice(1);
  const event = (type, code, value) => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(type, 16);
    buf.writeUInt16LE(code, 18);
    buf.writeInt32LE(value, 20);
    return buf;
  };
  const dx = Math.round((Number(x) * 32767) / Number(w));
  const dy = Math.round((Number(y) * 32767) / Number(h));
  writeFileSync(out, Buffer.concat([
    event(3, 47, 0), event(3, 57, 7), event(3, 53, dx), event(3, 54, dy),
    event(3, 58, 60), event(0, 0, 0),
    event(3, 57, -1), event(0, 0, 0),
  ]));
' "$x" "$y" "$width" "$height" /tmp/opencode/tap.bin
adb push /tmp/opencode/tap.bin /data/local/tmp/fast-tap.bin >/dev/null

adb logcat -c
remote="/data/local/tmp/verify-fast-taps.raw"
adb shell "screenrecord --output-format=frames --size 270x600 '$remote'" &
recorder=$!
sleep 1
start=$(date +%s%N)
adb shell "for i in \$(seq $taps); do dd if=/data/local/tmp/fast-tap.bin of=$touch bs=192 count=1 2>/dev/null; sleep 0.005; done"
spent=$(( ($(date +%s%N) - start) / 1000000 ))
sleep 2
adb shell pkill -INT screenrecord || true
wait "$recorder" || true

frames_dir="$run/fast-taps-frames"
mkdir -p "$frames_dir"
adb pull -q "$remote" "$frames_dir/frames.raw"
adb shell rm -f "$remote"
node "$SKILL_DIR/scripts/android-frames.mjs" "$frames_dir/frames.raw" "$frames_dir" >/dev/null
rm -f "$frames_dir/frames.raw"

sleep 2
after=$(adb shell "cat '$file'" | tr -d '\r')
"$drive" log fast-taps >/dev/null
log="$run/fast-taps.log"
lanes=$(grep -c 'breadcrumb lane' "$log" || true)
writes=$(grep -c 'breadcrumb write' "$log" || true)
ticks=$(grep -c 'breadcrumb tick' "$log" || true)
"$drive" dump after >/dev/null
"$drive" shot after >/dev/null
notes=$(adb shell "find '$VAULT_DIR' -name '$want*'" | tr -d '\r' | wc -l | tr -d ' ')

echo "row:      $want"
echo "taps:     $taps"
echo "burst:    ${spent} ms, $((spent / taps)) ms per tap"
echo "ticks:    $ticks breadcrumbs"
echo "lane:     $lanes jobs"
echo "writes:   $writes file writes"
echo "notes:    $notes files named '$want*'"
echo "note before: $before"
echo "note after:  $after"
[[ "$after" == *"completed:"* ]] && echo "state: done" || echo "state: open"
echo "frames:   $frames_dir/sheet.png"
echo "evidence: $run"
