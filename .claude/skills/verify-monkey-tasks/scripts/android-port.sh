# Sourced by android-env.sh and by the wrappers that queue for the heavy
# lock, so a port adb cannot keep fails before any wait. Returns 1 with
# the reason on stderr. SKILL.md's Android section names the cause.
EMU_PORT_MIN=5554
EMU_PORT_MAX=5584
EMU_PORT="${ANDROID_VERIFY_PORT:-5580}"

emu_port_refusal() {
  if [[ ! "$EMU_PORT" =~ ^[1-9][0-9]{0,4}$ ]]; then
    echo "it is not a port number."
  elif ((EMU_PORT % 2)); then
    echo "it is odd. The console takes an even port and adb the odd one above it."
  elif ((EMU_PORT < EMU_PORT_MIN || EMU_PORT > EMU_PORT_MAX)); then
    echo "the adb server looks for emulators only on ports $EMU_PORT_MIN to $EMU_PORT_MAX." \
      "It loses one outside them after any adb kill-server."
  fi
}

emu_port_reason=$(emu_port_refusal)
if [[ -n "$emu_port_reason" ]]; then
  echo "android-port: ANDROID_VERIFY_PORT=$EMU_PORT is refused: $emu_port_reason" \
    "Pick an even port from $EMU_PORT_MIN to $EMU_PORT_MAX." >&2
  return 1
fi
