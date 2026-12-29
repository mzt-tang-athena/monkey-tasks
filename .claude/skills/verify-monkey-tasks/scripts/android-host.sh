case "$(uname -s)/$(uname -m)" in
  Linux/x86_64)
    HOST_ABI=x86_64
    HOST_ACCEL=KVM
    HOST_ACCEL_FIX='The user needs the kvm group: sudo usermod -aG kvm $USER, then log in again.'
    HOST_TOOLS=""
    HOST_AVD_PROPS=""
    HOST_MEMORY_MB=2048
    HOST_QEMU_OWN_MB=512
    HOST_MEMORY_FIX='Stop something, or set ANDROID_VERIFY_MEMORY lower.'
    host_accel_usable() { emulator -accel-check 2>/dev/null | grep "is installed and usable" | cat >/dev/null; }
    host_sdk_install() { printf "sdkmanager '%s'" "$1"; }
    host_cmdline() { [[ -r /proc/$1/cmdline ]] && tr '\0' ' ' <"/proc/$1/cmdline" 2>/dev/null; }
    host_mem_available_mb() { awk '/MemAvailable/ { print int($2 / 1024) }' /proc/meminfo; }
    host_qemu_missing() {
      local qemu="$ANDROID_HOME/emulator/qemu/linux-x86_64/qemu-system-x86_64-headless"
      LD_LIBRARY_PATH="$ANDROID_HOME/emulator/lib64:$ANDROID_HOME/emulator/lib64/qt/lib" ldd "$qemu" 2>/dev/null | awk '/not found/ { print $1 }' | tr '\n' ' '
    }
    host_mtime() { stat -c %Y "$1"; }
    host_now() { date -Is; }
    host_detach() { exec setsid "$@"; }
    host_load() { cut -d' ' -f1 /proc/loadavg; }
    host_load_bar() { :; }
    ;;
  Darwin/arm64)
    HOST_ABI=arm64-v8a
    HOST_ACCEL=Hypervisor.Framework
    HOST_ACCEL_FIX='The emulator needs Apple silicon and macOS 12 or later.'
    HOST_TOOLS="timeout flock perl"
    HOST_AVD_PROPS="hw.keyboard=yes"
    HOST_MEMORY_MB=4096
    HOST_QEMU_OWN_MB=1024
    HOST_MEMORY_FIX='Free some memory, or stop a leftover emulator: run android-cleanup.sh in the worktree that started it, on its ANDROID_VERIFY_PORT. Keep ANDROID_VERIFY_MEMORY at 4096 or more, because a smaller guest drops its adb link.'
    host_accel_usable() { [[ "$(emulator -accel-check 2>/dev/null | sed -n 2p)" == 0 ]]; }
    host_sdk_install() { printf 'android --sdk=%s sdk install %s' "$ANDROID_HOME" "${1//;//}"; }
    host_cmdline() { ps -ww -o command= -p "$1" 2>/dev/null; }
    host_mem_available_mb() {
      vm_stat | awk '
        /page size of/ { for (i = 1; i <= NF; i++) if ($i == "of") size = $(i + 1) }
        /^Pages (free|inactive|speculative):/ { gsub(/\./, "", $NF); pages += $NF }
        END { print int(pages * size / 1048576) }'
    }
    host_qemu_missing() {
      local qemu="$ANDROID_HOME/emulator/qemu/darwin-aarch64/qemu-system-aarch64-headless"
      [[ -x "$qemu" ]] || printf '%s ' "$qemu"
    }
    host_mtime() { date -r "$1" +%s; }
    host_now() {
      local stamp
      stamp=$(date +%Y-%m-%dT%H:%M:%S%z)
      printf '%s:%s\n' "${stamp%??}" "${stamp: -2}"
    }
    host_detach() {
      exec perl -MPOSIX -e 'POSIX::setsid(); exec { $ARGV[0] } @ARGV or die "exec $ARGV[0]: $!\n"' "$@"
    }
    host_load() { sysctl -n vm.loadavg | awk '{ print $2 }'; }
    host_cpus() { sysctl -n hw.ncpu; }
    host_load_bar() { echo $(($(host_cpus) * 3 / 2)); }
    ;;
  *)
    echo "android-host: no emulator profile for $(uname -s) $(uname -m). Linux x86_64 and macOS arm64 have one." >&2
    return 1
    ;;
esac
