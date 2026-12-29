drive="$SKILL_DIR/scripts/android-drive.sh"
package=$PKG
fail=0
if ! timeout 30 adb wait-for-device; then
  echo "fail: $SERIAL did not answer, so nothing was checked" >&2
  exit 1
fi
run=$("$drive" new-run)
echo "run: $run"
adb shell settings put secure show_ime_with_hard_keyboard 1 >/dev/null

report() {
  if "${@:2}"; then
    echo "ok: $1"
  else
    echo "fail: $1" >&2
    fail=1
  fi
}

start_app() { adb shell monkey -p "$package" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1; }
shows() { "$drive" has "$1" >/dev/null 2>&1; }
shown() { "$drive" wait "~$1" 25 >/dev/null 2>&1; }

change_font_size() { adb shell settings put system font_scale 1.15; }
kill_in_background() {
  "$drive" key HOME >/dev/null
  sleep 2
  adb shell am kill "$package"
  sleep 2
  [[ -z $(adb shell pidof "$package") ]] || echo "the app is still running" >&2
  start_app
}
force_stop() {
  adb shell am force-stop "$package"
  start_app
}

draft_gone() {
  local deadline=$((SECONDS + 10))
  while adb shell "ls /data/data/$package/files" | grep "^monkey-tasks-draft-" | cat >/dev/null; do
    ((SECONDS < deadline)) || return 1
    sleep 0.2
  done
}
