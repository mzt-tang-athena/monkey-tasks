. "$(dirname "${BASH_SOURCE[0]}")/lock-holder.sh"
emulator_lock=${MONKEY_EMULATOR_LOCK_FILE:-/tmp/monkey-tasks-emulator.lock}
if [ -z "$(lock_ancestor_holder "$emulator_lock")" ]; then
    flock -n "$emulator_lock" true 2>/dev/null ||
        echo "$(basename "$0"): another lane holds $emulator_lock; waiting for it" >&2
    exec flock -o "$emulator_lock" "$0" "$@"
fi
