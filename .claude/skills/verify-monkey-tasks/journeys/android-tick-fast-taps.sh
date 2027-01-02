#!/usr/bin/env bash
# Ten fast taps on one tick, the way a thumb does it: a touch down,
# 60 ms of finger, then up, written to the touchscreen node.
#
#   journeys/android-tick-fast-taps.sh [taps]
#
# The row is the only row of a planner day before today that does not
# repeat, and a done row keeps its place there (ticket
# 20261210-fast-taps-on-a-tick). Lists passes a late tap to the row below
# (ticket 20261211-a-leaving-row-passes-taps-on). Needs an
# android-launch.sh instance, root for `/dev/input`. Evidence: frames,
# lane, per-row tick and write breadcrumbs, note before and after.
set -euo pipefail
here="$(dirname "$0")"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

taps=${1:-10}
run=$("$drive" new-run)

fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }
touchscreen() {
  adb shell getevent -lp | tr -d '\r' | awk '
    /^add device/ { node = $NF; ours = 0 }
    /^ *name:/ { ours = ($0 ~ /"virtio_input_multi_touch_1"/) }
    ours && /ABS_MT_POSITION_[XY]/ {
      match($0, /max [0-9]+/)
      max = substr($0, RSTART + 4, RLENGTH - 4)
      if ($0 ~ /POSITION_X/) x = max; else y = max
      if (x && y) { print node, x, y; x = y = 0 }
    }'
}
provider=""
freeze_vault() {
  provider=$(adb shell pidof com.android.externalstorage | tr -d '\r')
  [[ "$provider" =~ ^[0-9]+$ ]] || fail "one storage process should run, not '$provider'"
  adb shell kill -STOP "$provider"
  [[ "$(adb shell "grep '^State:' /proc/$provider/status")" == *T* ]] ||
    fail "the storage process did not stop"
}
thaw_vault() {
  [[ -z "$provider" ]] || adb shell kill -CONT "$provider"
  provider=""
}
trap thaw_vault EXIT
ticks_before_first_write() {
  awk -v row="$2" -v name="$3" '
    { line = $0 }
    sub(/^.*breadcrumb write /, "", line) && line == name { exit }
    sub(/^.*breadcrumb tick /, "", line) && line == row { n++ }
    END { print n + 0 }' "$1"
}
row_state() {
  local box
  box=$(grep -o "<node[^>]*CheckBox[^>]*content-desc=\"$1\"[^>]*>" "$2" || true)
  case "$box" in
    *'checked="true"'*) echo "done" ;;
    *'checked="false"'*) echo "open" ;;
    *) echo "missing" ;;
  esac
}
state_of() {
  if [[ "$1" == *"completed:"* ]]; then echo "done"; else echo "open"; fi
}
tick_details() {
  awk '/breadcrumb tick /{ sub(/^.*breadcrumb tick /, ""); print }' "$1"
}
write_details() {
  awk '/breadcrumb write /{ sub(/^.*breadcrumb write /, ""); print }' "$1"
}
count_one() {
  awk -v want="$2" '$0 == want { n++ } END { print n+0 }' <<<"$1"
}

collapse_shade
adb shell am force-stop "$PKG"
adb shell "monkey -p $PKG -c android.intent.category.LAUNCHER 1" >/dev/null 2>&1
sleep 3
"$drive" tap Planner >/dev/null || fail "the Planner tab did not open"
"$drive" wait "~resize timeline" 20 >/dev/null ||
  fail "the planner day view did not open"
# A hidden task half has no row to reach, and the split persists.
if ! "$drive" has "~task source:"; then
  "$drive" tap "~resize timeline" >/dev/null
fi
"$drive" wait "~task source:" 20 >/dev/null ||
  fail "the planner's task half did not show"

row=""
file=""
for _ in $(seq 12); do
  "$drive" dump day >/dev/null
  mapfile -t shown < <(
    grep -o 'id="task-row:[^"]*"' "$UIXML" | sed 's/^id="task-row://; s/"$//'
  )
  if [[ ${#shown[@]} -eq 1 ]]; then
    found=$(adb shell "find '$VAULT_DIR' -name '${shown[0]}.md'" |
      tr -d '\r' | sed -n 1p)
    if [[ -n "$found" ]] &&
      ! adb shell "grep -q '^recurrence:' '$found'" >/dev/null; then
      row=${shown[0]}
      file=$found
      break
    fi
  fi
  "$drive" swipe day-heading 600 0 300 >/dev/null ||
    fail "the day page did not turn"
  sleep 1
done
[[ -n "$row" ]] || fail "no day with a single plain task row after twelve turns"

name=$(basename "$file")
rel=${file#"$VAULT_DIR"/}
before=$(adb shell "cat '$file'" | tr -d '\r')
before_notes=$(adb shell "find '$VAULT_DIR' -name '$row*'" | tr -d '\r' | wc -l | tr -d ' ')
"$drive" note "$rel" before >/dev/null
bounds=$(node "$UI" "$UIXML" find "task-row:$row>>$row" 2>/dev/null) ||
  fail "no tick on the row '$row'"
read -r x y _ <<<"$bounds"
"$drive" shot before >/dev/null

read -r touch max_x max_y < <(touchscreen) || fail "no touchscreen on this emulator"

# Octal escapes let the device shell's own printf write each frame; a
# `dd` per frame puts 300 ms between taps on this host.
frames=$(node --input-type=module -e '
  const [x, y, w, h, maxX, maxY] = process.argv.slice(1).map(Number);
  const event = (type, code, value) => {
    const buf = Buffer.alloc(24);
    buf.writeUInt16LE(type, 16);
    buf.writeUInt16LE(code, 18);
    buf.writeInt32LE(value, 20);
    return buf;
  };
  const dx = Math.round((x * maxX) / w);
  const dy = Math.round((y * maxY) / h);
  const octal = (buf) =>
    [...buf].map((b) => `\\${b.toString(8).padStart(3, "0")}`).join("");
  const down = octal(Buffer.concat([
    event(3, 47, 0), event(3, 57, 7), event(3, 53, dx), event(3, 54, dy),
    event(3, 58, 60), event(0, 0, 0),
  ]));
  const up = octal(Buffer.concat([event(3, 57, -1), event(0, 0, 0)]));
  process.stdout.write(`${down}\n${up}\n`);
' "$x" "$y" "$SCREEN_W" "$SCREEN_H" "$max_x" "$max_y")
down=${frames%%$'\n'*}
up=${frames#*$'\n'}

adb logcat -c
remote="/data/local/tmp/verify-fast-taps.raw"
adb shell "screenrecord --output-format=frames --size 270x600 '$remote'" &
recorder=$!
sleep 1
freeze_vault
start=$(date +%s%N)
adb shell "exec 3>'$touch'
for _ in \$(seq $taps); do
  printf '%b' '$down' >&3
  sleep 0.06
  printf '%b' '$up' >&3
  sleep 0.02
done"
spent=$(( ($(date +%s%N) - start) / 1000000 ))
sleep 1
thaw_vault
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
"$drive" note "$rel" after >/dev/null
"$drive" log fast-taps >/dev/null
log="$run/fast-taps.log"
"$drive" dump after >/dev/null
"$drive" shot after >/dev/null
row_after=$(row_state "$row" "$run/after.xml")
held=$(ticks_before_first_write "$log" "$row" "$name")

rows=$(tick_details "$log")
wrote=$(write_details "$log")
ticks=$(count_one "$rows" "$row")
others=$(awk -v want="$row" '$0 != want { n++ } END { print n+0 }' <<<"$rows")
writes=$(count_one "$wrote" "$name")
lanes=$(grep -c 'breadcrumb lane' "$log" || true)
notes=$(adb shell "find '$VAULT_DIR' -name '$row*'" | tr -d '\r' | wc -l | tr -d ' ')

echo "row:      $row (the day's only row, so nothing sits below it)"
echo "taps:     $taps"
echo "burst:    ${spent} ms, $((spent / taps)) ms per tap"
echo "ticks on '$row': $ticks, $held of them before the first write"
echo "ticks on other rows: $others"
echo "lane:     $lanes jobs"
echo "writes to '$name': $writes"
echo "lane and write breadcrumbs by name:"
awk '/breadcrumb tick /{ sub(/^.*breadcrumb tick /, ""); print "  tick  " $0 }
     /breadcrumb write /{ sub(/^.*breadcrumb write /, ""); print "  write " $0 }' "$log" |
  sort | uniq -c
echo "row after:  $row_after"
echo "note:     $(state_of "$before") -> $(state_of "$after")"
echo "notes:    $before_notes files named '$row*' before, $notes after"
echo "frames:   $frames_dir/sheet.png"
echo "evidence: $run"

[[ "$others" -eq 0 ]] || fail "a tap landed on another row"
[[ "$ticks" -gt 0 ]] || fail "no tap landed on '$row'"
[[ "$ticks" -ge $((taps / 2)) ]] || fail "only $ticks of $taps taps landed"
[[ "$held" -eq "$ticks" ]] || fail "only $held of $ticks ticks landed during the first write"
[[ "$writes" -ge 1 ]] || fail "no write reached '$name'"
[[ "$writes" -le 2 ]] || fail "$writes writes for $taps taps: the burst did not settle"
[[ "$row_after" == "$(state_of "$after")" ]] ||
  fail "the row shows $row_after and the note says $(state_of "$after")"

# An odd run ends done; put the note back so the journey can run again.
if [[ "$after" == *"completed:"* ]]; then
  read -r x y _ <<<"$("$drive" bounds "task-row:$row>>$row")"
  adb shell input tap "$x" "$y"
  sleep 2
  restored=$(adb shell "cat '$file'" | tr -d '\r')
  [[ "$restored" != *"completed:"* ]] || fail "the untick left the note done"
  echo "note back to open"
fi
echo "pass: $ticks of $taps taps landed on '$row', no other row was ticked, $writes writes to its note"
