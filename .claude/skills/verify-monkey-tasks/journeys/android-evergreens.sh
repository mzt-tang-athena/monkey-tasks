#!/usr/bin/env bash
# Native check on the emulator: the evergreen strip and a drag onto a
# day. Needs an instance from android-launch.sh.
#
# It seeds the sample vault plus the evergreens seed, shifted to the
# device's today, and opens Week. It drags the Read a novel chip onto a
# day twice, with a held finger as a thumb does, and reads the vault:
# two dated notes, each linking the evergreen, and the evergreen note
# unchanged. It runs vault-check on every note it read, and keeps frames
# of the strip, the lifted chip and the drop.
#
#   journeys/android-evergreens.sh
#
# Evidence lands in a new run folder: shots, frame grids, each note read
# back, the vault-check output, and the screen dumps.
set -euo pipefail
here="$(dirname "$0")/../scripts"
drive="$here/android-drive.sh"
source "$here/android-env.sh"
repo="$(cd "$(dirname "$0")/../../../.." && pwd)"
vault="$VAULT_DIR"
dock="$vault/Dock"

run=$("$drive" new-run)
fail() { echo "FAIL: $*" >&2; echo "evidence: $run" >&2; exit 1; }

check_note() {
  local name=$1 label=$2 out="$run/vault-check-$2.txt" tmp
  tmp=$(mktemp -d)
  node "$repo/contracts/packages/schemas/dist/vault-check-bin.js" \
    --stdin --path "Dock/$name" --vault "$tmp" --block \
    <"$run/note-$label.md" >"$out" 2>&1 || {
    cat "$out" >&2
    fail "vault-check refused $label"
  }
  rm -rf "$tmp"
}

today=$(adb shell date +%F | tr -d '\r')
dow=$(date -d "$today" +%u)
# A day inside the week the planner opens on: tomorrow, or yesterday on
# a Sunday. The second drop lands on today.
if [ "$dow" -eq 7 ]; then delta=-1; else delta=1; fi
first=$(date -d "$today $delta day" +%F)
second=$today

seed="$STATE/android-$EMU_PORT-evergreens-seed"
(cd "$APP" && npx --no-install tsx "$SKILL_DIR/scripts/android-seed.ts" "$seed" "$today" default,evergreens)
adb shell rm -rf "$vault"
adb shell mkdir -p "$(dirname "$vault")"
adb push "$seed" "$vault" >/dev/null
"$drive" restart >/dev/null

# 360dp: the Pixel 7 runs at 420dpi, so 480dpi gives a 360dp window.
adb shell wm density 480 >/dev/null
"$drive" restart >/dev/null
"$drive" tap Planner >/dev/null
"$drive" wait "planner-screen" 20 >/dev/null
"$drive" tap Week >/dev/null
"$drive" wait "week-view:spread" 20 >/dev/null
"$drive" wait "evergreen-strip" 20 >/dev/null
"$drive" has "evergreen:Read a novel" || fail "the strip shows no Read a novel"
"$drive" shot strip-360 >/dev/null
"$drive" dump strip-360 >/dev/null
"$drive" note "Dock/Read a novel.md" novel-before >/dev/null

drop_on() {
  local day=$1 label=$2
  "$drive" wait "week-day:$day" 20 >/dev/null
  from=($("$drive" bounds "evergreen-source:Read a novel"))
  to=($("$drive" bounds "week-day:$day"))
  dx=$((to[0] - from[0]))
  dy=$((to[1] - from[1]))
  "$drive" hold-drag "evergreen-source:Read a novel" "$dx" "$dy" 700 >/dev/null
  sleep 2
  "$drive" shot "dropped-$label" >/dev/null
}

drop_on "$first" first
note="Dock/Read a novel $first.md"
"$drive" note "$note" dated-first >/dev/null ||
  fail "the first drop wrote no note for $first"
grep -q 'kind: "\[\[tasks\]\]"' "$run/note-dated-first.md" ||
  fail "the dated note is not a task"
grep -q "^due: $first\$" "$run/note-dated-first.md" ||
  fail "the dated note has the wrong due"
grep -q 'series: "\[\[Read a novel\]\]"' "$run/note-dated-first.md" ||
  fail "the dated note does not link its evergreen"
check_note "Read a novel $first.md" dated-first

"$drive" has "evergreen:Read a novel" || fail "the first drop took the chip out of the strip"

drop_on "$second" second
note="Dock/Read a novel $second.md"
"$drive" note "$note" dated-second >/dev/null ||
  fail "the second drop wrote no note for $second"
grep -q 'series: "\[\[Read a novel\]\]"' "$run/note-dated-second.md" ||
  fail "the second note does not link its evergreen"
check_note "Read a novel $second.md" dated-second

"$drive" has "evergreen:Read a novel" || fail "the second drop took the chip out of the strip"
"$drive" note "Dock/Read a novel.md" novel-after >/dev/null
cmp -s "$run/note-novel-before.md" "$run/note-novel-after.md" ||
  fail "a drop changed the evergreen note"
check_note "Read a novel.md" novel-after

count=$(adb shell ls "$dock" | tr -d '\r' | grep -c '^Read a novel ' || true)
[ "$count" -eq 2 ] || fail "expected two dated notes, found $count"

adb shell wm density reset >/dev/null
"$drive" log >/dev/null

echo "pass: the strip at 360dp, two held drags onto $first and $second wrote two dated tasks that link the evergreen, the evergreen note stayed byte for byte, and vault-check read every note"
echo "evidence: $run"
