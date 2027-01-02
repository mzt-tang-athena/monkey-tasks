shade="$SKILL_DIR/scripts/android-shade.mjs"

within() {
  local deadline=$((SECONDS + $1))
  until "${@:2}"; do
    ((SECONDS < deadline)) || return 1
    sleep 1
  done
}
in_tray() { grep -q "NotificationRecord(.*${1// /%2520}.md:" < <(adb shell dumpsys notification --noredact); }
app_in_front() {
  grep -q "mCurrentFocus.*$package" < <(adb shell dumpsys window)
}
tap_reminder() {
  local at verb x y
  adb shell cmd statusbar expand-notifications
  for _ in 1 2 3 4 5 6; do
    sleep 3
    app_in_front && return 0
    "$drive" peek >/dev/null 2>&1
    read -r verb x y < <(node "$shade" "$UIXML" "$1" Done)
    [[ $verb == none ]] && return 1
    if [[ $verb == press ]]; then
      at=$(node "$UI" "$UIXML" find "$1") || return 1
      read -r x y _ <<<"$at"
    fi
    adb shell input tap "$x" "$y"
  done
  app_in_front
}
opens() {
  "$drive" wait "Task name" 60 >/dev/null 2>&1 && [[ $("$drive" text "Task name") == "$1" ]]
}
