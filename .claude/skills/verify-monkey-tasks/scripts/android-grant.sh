open_app_to_the_vault() {
  collapse_shade
  adb shell monkey -p "$PKG" -c android.intent.category.LAUNCHER 1 >/dev/null 2>&1
  local deadline=$((SECONDS + 240))
  until "$drive" has "~task-row:" || "$drive" has "connect vault folder"; do
    if ((SECONDS >= deadline)); then
      "$drive" dump start-stuck >/dev/null
      echo "the app showed neither a task row nor the connect notice. See $run/start-stuck.txt" >&2
      return 1
    fi
    sleep 1
  done
}

on_screen() { node "$UI" "$UIXML" find "$1" >/dev/null; }
tap_at() {
  local at
  at=$(node "$UI" "$UIXML" find "$1") || return 1
  set -- $at
  adb shell input tap "$1" "$2"
}

grant_the_vault() {
  local header deadline=$((SECONDS + 180))
  "$drive" tap "connect vault folder" >/dev/null
  "$drive" peek
  until on_screen ALLOW; do
    if ((SECONDS >= deadline)); then
      "$drive" dump picker-stuck >/dev/null
      echo "the folder picker did not reach Allow. See $run/picker-stuck.txt" >&2
      return 1
    fi
    header=$(node "$UI" "$UIXML" text "~Files " || true)
    case "$header" in
      "Files in obsidian-vault") tap_at "USE THIS FOLDER" || true ;;
      "Files in Documents") tap_at "dir_list>>obsidian-vault" || true ;;
      "Files on "*) tap_at "dir_list>>Documents" || true ;;
      "") tap_at "connect vault folder" || tap_at "Show roots" || true ;;
      *) tap_at "~sdk_gphone" || true ;;
    esac
    for _ in 1 2 3 4 5 6 7 8 9 10; do
      sleep 1
      "$drive" peek
      on_screen ALLOW && break
      [[ "$(node "$UI" "$UIXML" text "~Files " || true)" != "$header" ]] && break
    done
    if [[ -z "$header" ]] && on_screen "~sdk_gphone"; then
      tap_at "~sdk_gphone" || true
      sleep 2
      "$drive" peek
    fi
  done
  tap_at ALLOW
}
