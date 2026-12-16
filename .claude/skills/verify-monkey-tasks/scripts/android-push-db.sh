#!/usr/bin/env bash
# Replace the app's task database with a seeded file, with the app
# stopped. The db app reads rows, not vault notes, so the emulator
# checks seed it this way. The task database lives in the app's private
# folder, so the adb shell runs as root; the emulator image allows it.
#
#   android-push-db.sh <tasks.db>
set -euo pipefail
source "$(dirname "$0")/android-env.sh"
db=${1:?usage: android-push-db.sh <tasks.db>}
[ -f "$db" ] || { echo "android-push-db: no db at $db" >&2; exit 1; }
dir="/data/data/$PKG/files/SQLite"
target="$dir/tasks.db"

adb -s "$SERIAL" root >/dev/null
adb -s "$SERIAL" wait-for-device
adb -s "$SERIAL" shell am force-stop "$PKG"
uid=$(adb -s "$SERIAL" shell stat -c %u "/data/data/$PKG" | tr -d '\r')
adb -s "$SERIAL" shell "mkdir -p '$dir'; chown $uid:$uid '/data/data/$PKG/files' '$dir' 2>/dev/null || true; chown $uid:$uid '$dir'; chmod 700 '$dir'; chcon --reference '/data/data/$PKG/files' '$dir' 2>/dev/null || true"
adb -s "$SERIAL" push "$db" /data/local/tmp/tasks.db >/dev/null
adb -s "$SERIAL" shell "cat /data/local/tmp/tasks.db > '$target'; rm -f /data/local/tmp/tasks.db '$target-wal' '$target-shm'; chown $uid:$uid '$target'; chmod 600 '$target'; chcon --reference '/data/data/$PKG/files/SQLite' '$target' 2>/dev/null || true"
echo "android-push-db: seeded $target from $(basename "$db")"
