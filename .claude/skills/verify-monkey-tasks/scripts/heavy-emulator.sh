#!/usr/bin/env bash
# Run an emulator script under both locks, heavy first and then the
# emulator lock, in its own capped unit, unless a parent holds the
# emulator lock. The emulator it starts outlives the unit, so a later
# pass reuses it. android-launch.sh starts the idle watcher, so an
# emulator nobody uses stops itself.
# Usage: heavy-emulator.sh <script> [args...] [--background]
. "$(dirname "$0")/android-port.sh" || exit 1
emulator_args=()
for emulator_arg in "$@"; do
    [ "$emulator_arg" = --background ] || emulator_args+=("$emulator_arg")
done
if [ ${#emulator_args[@]} -eq 0 ]; then
    echo "usage: heavy-emulator.sh <script> [args...] [--background]" >&2
    exit 2
fi
. "$(dirname "$0")/lock-holder.sh"
emulator_lock=${MONKEY_EMULATOR_LOCK_FILE:-/tmp/monkey-tasks-emulator.lock}
emulator_holder=$(lock_ancestor_holder "$emulator_lock")
if [ -n "$emulator_holder" ]; then
    printf 'heavy-emulator: %s held by ancestor %s; running in place\n' \
        "$emulator_lock" "$emulator_holder"
    exec "${emulator_args[@]}"
fi
. "$(dirname "$0")/heavy.sh" emulator --keep-child "$@" || exit 1
exec flock -o "$emulator_lock" "$@"
