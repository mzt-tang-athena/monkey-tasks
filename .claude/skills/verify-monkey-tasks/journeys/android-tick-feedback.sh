#!/usr/bin/env bash
set -euo pipefail
here="$(dirname "$0")"
drive="$here/../scripts/android-drive.sh"
source "$here/../scripts/android-env.sh"

name="Tick proof"
note="$VAULT_DIR/Tasks/$name.md"
chip="hour-task:$name>>$name"
interface_sound=USAGE_ASSISTANCE_SONIFICATION
run=$("$drive" new-run)
failed=0

ringer() { adb shell cmd audio set-ringer-mode "$1" >/dev/null; }
dnd() { adb shell cmd notification set_dnd "$1" >/dev/null; }
touch_feedback() { adb shell settings put system haptic_feedback_enabled "$1"; }

put_back() {
  set +e
  ringer NORMAL
  dnd off
  touch_feedback 1
  adb shell rm -f "'$note'"
}
trap put_back EXIT

device_now() { adb shell 'date "+%m-%d %H:%M:%S.%N"' | tr -d '\r' | cut -c1-18; }

sounds_since() {
  awk -v since="$1" -v pid="pid:[0-9]+/$3 " '
    /piid:/ && / usage=/ && $0 ~ pid {
      for (i = 1; i <= NF; i++) {
        if ($i ~ /^piid:/) player = $i
        if ($i ~ /^usage=/) usage[player] = substr($i, 7)
      }
    }
    / event:started/ {
      at = $1 " " $2
      sub(/:[0-9]+$/, "." substr($2, 10), at)
      if (at >= since) started[++n] = $4
    }
    END {
      for (i = 1; i <= n; i++) {
        if (!(started[i] in usage)) continue
        count++
        as = usage[started[i]]
        if (!seen[as]++) list = (list == "" ? as : list "," as)
      }
      print count + 0, (list == "" ? "none" : list)
    }
  ' "$2"
}

mixed_since() {
  awk -v since="$1" -v pid="$3" '
    $3 == "AT::add" && $1 " " $2 >= since {
      for (i = 5; i < NF; i++) if ($i == "yes" || $i == "no") { n += $(i + 1) == pid; break }
    }
    END { print n + 0 }
  ' "$2"
}

buzzes_since() {
  awk -v since="$1" -v pkg="$PKG" '
    index($0, pkg) && /performHapticFeedback/ && /finished/ && $1 " " $2 >= since { n++ }
    END { print n + 0 }
  ' "$2"
}

expect() {
  local step=$1 want_sounds=$2 want_buzzes=$3 want_muted=$4 since=$5
  local want_usage=none pid sounds usage mixed buzzes muted got want verdict=ok
  [[ $want_sounds -eq 0 ]] || want_usage=$interface_sound
  pid=$(adb shell pidof "$PKG" | tr -d '\r')
  adb shell dumpsys audio | tr -d '\r' >"$run/$step.audio.txt"
  adb shell dumpsys media.audio_flinger | tr -d '\r' >"$run/$step.mixer.txt"
  adb shell dumpsys vibrator_manager | tr -d '\r' >"$run/$step.vibrator.txt"
  read -r sounds usage < <(sounds_since "$since" "$run/$step.audio.txt" "$pid")
  mixed=$(mixed_since "$since" "$run/$step.mixer.txt" "$pid")
  buzzes=$(buzzes_since "$since" "$run/$step.vibrator.txt")
  muted=$(awk '/GROUP AUDIO_STREAM_SYSTEM:/ { getline; print $2; exit }' "$run/$step.audio.txt")
  got="$sounds $mixed $buzzes $muted $usage"
  want="$want_sounds $want_sounds $want_buzzes $want_muted $want_usage"
  if [[ "$got" != "$want" ]]; then
    verdict="FAIL, wanted $want"
    failed=$((failed + 1))
  fi
  printf '%-18s sounds %s  mixed %s  vibrations %s  system stream muted %-5s  %-29s  %s\n' \
    "$step" "$sounds" "$mixed" "$buzzes" "$muted" "$usage" "$verdict"
}

press_chip() {
  local step=$1 since at x y
  at=$("$drive" bounds "$chip")
  read -r x y _ <<<"$at"
  since=$(device_now)
  adb shell input tap "$x" "$y"
  sleep 1.5
  expect "$step" "$2" "$3" "$4" "$since"
}

fast_presses() {
  local since at x y
  at=$("$drive" bounds "$chip")
  read -r x y _ <<<"$at"
  since=$(device_now)
  adb shell "i=0; while [ \$i -lt $1 ]; do input tap $x $y; sleep 0.25; i=\$((i + 1)); done"
  sleep 2
  expect "fast-$1-presses" "$2" "$2" false "$since"
}

done_elsewhere() {
  local since
  since=$(device_now)
  adb shell input keyevent HOME
  sleep 1
  adb shell "sed -i 's/^created:.*/&\ncompleted: ${today}T08:00:00/' '$note'"
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  sleep 6
  "$drive" dump elsewhere >/dev/null
  if ! grep -q "content-desc=\"$name\"[^>]*checked=\"true\"" "$run/elsewhere.xml"; then
    echo "FAIL: the chip does not show the tick from outside" >&2
    failed=$((failed + 1))
  fi
  expect done-elsewhere 0 0 false "$since"
}

open_planner() {
  "$drive" wait Planner 60 >/dev/null
  "$drive" tap Planner >/dev/null
  "$drive" wait "hour-task:$name" 30 >/dev/null
}

open_settings() {
  adb shell am start -a android.intent.action.VIEW -d monkeytasks://settings "$PKG" >/dev/null 2>&1
  "$drive" scroll-to Chime >/dev/null
}

pick() {
  local since
  since=$(device_now)
  "$drive" tap "$1" >/dev/null
  sleep 1
  expect "pick-$1" "$2" 0 false "$since"
}

clock=$(adb shell date +%H%M | tr -d '\r')
if ((10#$clock >= 2350)); then
  echo "FAIL: this run would cross midnight, and the Planner would leave the day its task is on. Start it after 00:00" >&2
  exit 1
fi
today=$(adb shell date +%F | tr -d '\r')
adb shell "printf -- '---\nkind: \"[[tasks]]\"\ncreated: $today\ndue: ${today}T09:00\n---\n' > '$note'"
ringer NORMAL
dnd off
touch_feedback 1
"$drive" restart >/dev/null
"$drive" wait Planner 60 >/dev/null
open_settings
"$drive" tap Drop >/dev/null
sleep 1
pick Wood 1
"$drive" restart >/dev/null
open_planner

press_chip cold-start-tick 1 1 false
press_chip untick 0 0 false
ringer VIBRATE
press_chip vibrate-tick 1 1 true
press_chip vibrate-untick 0 0 true
ringer SILENT
press_chip silent-tick 1 1 true
press_chip silent-untick 0 0 true
ringer NORMAL
for mode in priority alarms none; do
  dnd "$mode"
  press_chip "dnd-$mode-tick" 1 1 true
  press_chip "dnd-$mode-untick" 0 0 true
done
dnd off
touch_feedback 0
press_chip no-touch-feedback 1 0 false
press_chip no-touch-untick 0 0 false
touch_feedback 1
fast_presses 13 7
press_chip fast-untick 0 0 false
done_elsewhere
press_chip elsewhere-untick 0 0 false

open_settings
pick Drop 1
pick Chime 1
pick Off 0
"$drive" shot off >/dev/null
"$drive" restart >/dev/null
open_planner
press_chip off-tick 0 1 false
press_chip off-untick 0 0 false
open_settings
pick Wood 1

echo "android: $(adb shell getprop ro.build.version.release | tr -d '\r')"
echo "evidence: $run"
[[ $failed -eq 0 ]] || { echo "FAIL: $failed steps" >&2; exit 1; }
echo "pass"
