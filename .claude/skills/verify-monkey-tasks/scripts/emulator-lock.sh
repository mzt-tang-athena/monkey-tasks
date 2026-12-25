. "$(dirname "${BASH_SOURCE[0]}")/lock-holder.sh"
emulator_lock=${MONKEY_EMULATOR_LOCK_FILE:-/tmp/monkey-tasks-emulator.lock}
if [ -z "$(lock_ancestor_holder "$emulator_lock")" ]; then
    exec flock -o "$emulator_lock" "$0" "$@"
fi
