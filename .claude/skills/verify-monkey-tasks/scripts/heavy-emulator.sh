#!/usr/bin/env bash
# Run an emulator script under both locks, heavy first and then the
# emulator lock, in its own capped unit. The emulator it starts outlives
# the unit, so a later pass reuses it. android-launch.sh starts the idle
# watcher, so an emulator nobody uses stops itself.
#
# A caller that wraps this in its own flock on the emulator lock already
# holds it, and the unit's flock would wait on that caller forever. The
# ancestry check spots that holder before the unit starts and runs the
# script in place, with no unit and no heavy lock. Queueing on the heavy
# lock while holding the emulator lock would invert the lock order.
# MONKEY_EMULATOR_LOCK_FILE points the lock at another file, which the
# tests use.
# Usage: heavy-emulator.sh <script> [args...] [--background]
if [ $# -eq 0 ]; then
    echo "usage: heavy-emulator.sh <script> [args...] [--background]" >&2
    exit 2
fi
. "$(dirname "$0")/lock-holder.sh"
emulator_lock=${MONKEY_EMULATOR_LOCK_FILE:-/tmp/monkey-tasks-emulator.lock}
emulator_holder=$(lock_ancestor_holder "$emulator_lock")
if [ -n "$emulator_holder" ]; then
    printf 'heavy-emulator: %s held by ancestor %s; running in place\n' \
        "$emulator_lock" "$emulator_holder"
    emulator_args=()
    for emulator_arg in "$@"; do
        [ "$emulator_arg" = --background ] || emulator_args+=("$emulator_arg")
    done
    exec "${emulator_args[@]}"
fi
. "$(dirname "$0")/heavy.sh" emulator --keep-child "$@" || exit 1
exec flock -o "$emulator_lock" "$@"
