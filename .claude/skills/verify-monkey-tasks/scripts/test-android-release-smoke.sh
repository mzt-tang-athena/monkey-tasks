#!/usr/bin/env bash
set -euo pipefail

scripts="$(cd "$(dirname "$0")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT

fail() {
    printf 'test-android-release-smoke: %s\n' "$*" >&2
    exit 1
}

skill=$tmp/repo/.claude/skills/verify-monkey-tasks
sdk=$tmp/home/Android/Sdk
mkdir -p "$skill/journeys" "$sdk/platform-tools" "$sdk/build-tools/1"
cp -R "$scripts" "$skill/scripts"

for stub in "$skill/scripts/android-launch.sh" "$skill/scripts/android-cleanup.sh" \
    "$skill/journeys/android-editor-keyboard.sh" "$sdk/platform-tools/sleep"; do
    printf '#!/bin/sh\nexit 0\n' >"$stub"
    chmod +x "$stub"
done
cat >"$skill/scripts/android-color.mjs" <<'EOF'
console.log(process.argv[2].includes("midnight") ? "luma 10" : "luma 200");
EOF
cat >"$skill/scripts/android-drive.sh" <<'EOF'
#!/usr/bin/env bash
case "$*" in
    run) echo "$PHONE" ;;
    has\ *) exit 1 ;;
    "type "*) echo "$2" >>"$PHONE/typed" ;;
    "tap Delete") touch "$PHONE/deleted" ;;
    "bounds resize timeline") echo "0 $(cat "$PHONE/grip" 2>/dev/null || echo 500)" ;;
    "swipe resize timeline 0 -"*) echo 100 >"$PHONE/grip" ;;
    "swipe resize timeline 0 "*) echo 900 >"$PHONE/grip" ;;
    bounds\ *) echo "0 100 0 2300 0 2200" ;;
    dump\ *) echo 'desc="Lists" desc="Planner" desc="Journal" desc="Inbox Notes" note-card:a.md id="command:a"' >"$PHONE/$2.txt" ;;
esac
EOF
cat >"$sdk/platform-tools/adb" <<'EOF'
#!/usr/bin/env bash
typed() { cat "$PHONE/typed" 2>/dev/null; }
case "$*" in
    *"date +%F") echo 2026-12-30 ;;
    *"overlay enable"*threebutton) echo 0 >"$PHONE/nav" ;;
    *"overlay enable"*gestural) echo 2 >"$PHONE/nav" ;;
    *"get secure navigation_mode") cat "$PHONE/nav" ;;
    *"ls "*"/Inbox/ | wc -l") echo 5 ;;
    *"ls "*"/Tasks/ | wc -l")
        if [[ $PHONE_WORKS = yes && -e $PHONE/deleted ]]; then echo 4; else echo 5; fi
        ;;
    *"cat '"* | *"grep -l"* | *"-b events -d")
        [[ $PHONE_WORKS = yes ]] || exit 1
        case "$*" in
            *"grep -l"*) echo /vault/Inbox/note.md ;;
            *"-b events -d") echo "wm_on_create_called: dev.monkey.monkeytasks.MainActivity" ;;
            *Daily*)
                typed | sed -n 's/^Release smoke entry/- &/p'
                typed | sed -n 's/^ with milk .*/- [[oatmeal]]& #food/p'
                echo '![[daily.base]]'
                ;;
            *Inbox*) echo "Release smoke note$(typed | grep '^ and edit')" ;;
            *) echo "completed: 2026-12-30" ;;
        esac
        ;;
esac
EOF
cat >"$sdk/build-tools/1/aapt2" <<'EOF'
#!/bin/sh
case "$2" in
    resources) for r in backup_rules data_extraction_rules; do printf 'xml/secure_store_%s\n (file) res/a.xml type=XML\n' "$r"; done ;;
    xmltree) echo 'domain="sharedpref"' ;;
esac
EOF
chmod +x "$skill/scripts/android-drive.sh" "$sdk/platform-tools/adb" "$sdk/build-tools/1/aapt2"

smoke() {
    rm -rf "$tmp/phone"
    mkdir "$tmp/phone"
    rc=0
    out=$(HOME=$tmp/home PHONE=$tmp/phone PHONE_WORKS=$1 FILE_WAIT=0 MONKEY_HEAVY_LOCK=1 ANDROID_VERIFY_PORT=5584 \
        bash "$skill/scripts/android-release-smoke.sh" app.apk 2>&1) || rc=$?
    fails=$(sed -n 's/ after [0-9.]* s$//;s/^FAIL: //p' <<<"$out")
}

smoke yes
[[ $rc = 0 && -z $fails && $out == *"smoke: pass"* ]] || fail "a phone that works did not pass (exit $rc): $out"

smoke no
expected='tick did not write completed
delete removed nothing
journal entry missing
food entry missing
embed moved
captured note missing
the note file does not hold the old and the typed text
font size 1.15 did not recreate the activity
font size 1.15 did not recreate the activity
the capture did not save
font size 1.0 did not recreate the activity'
[[ $rc = 1 ]] || fail "a phone that saves nothing exited $rc: $out"
[[ $fails = "$expected" ]] || fail "a phone that saves nothing gave other failures: $(diff <(echo "$expected") <(echo "$fails"))"

echo "test-android-release-smoke: ok"
