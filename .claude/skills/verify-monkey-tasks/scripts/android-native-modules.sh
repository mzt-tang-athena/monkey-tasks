#!/usr/bin/env bash
# Fails when a logcat names an Expo native module that did not register.
# A module built for another expo-modules-core can fail to register, and
# a release build then skips it or closes at launch.
# Usage: android-native-modules.sh <logcat file>
set -euo pipefail
log=${1:?logcat file}
[ -r "$log" ] || { echo "android-native-modules: cannot read $log" >&2; exit 2; }
missing=$(sed -nE \
  -e "s/.*An error occurred while requiring the '([^']+)' module.*/\1/p" \
  -e "s/.*Cannot find native module '([^']+)'.*/\1/p" \
  "$log" | sort -u | paste -sd ' ' -)
if [ -n "$missing" ]; then
  echo "native modules did not register: $missing"
  exit 1
fi
echo "every native module registered"
