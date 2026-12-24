#!/usr/bin/env bash
set -euo pipefail

TLA_VERSION=1.7.4
TLA_SHA256=936a262061c914694dfd669a543be24573c45d5aa0ff20a8b96b23d01e050e88
TLA_URL="https://github.com/tlaplus/tlaplus/releases/download/v${TLA_VERSION}/tla2tools.jar"
JAVA_TOOL=java@temurin-25

usage() {
  cat <<'USAGE'
usage: check.sh [--deep] [--keep DIR] [CHECK...]

Runs TLC on each check in checks/expected.txt and compares the result
with the expected one. A check named on the command line runs alone.
--deep adds the checks marked deep. --keep DIR keeps each TLC output
in DIR, for /statechart or a trace read.
USAGE
}

here=$(cd "$(dirname "$0")/.." && pwd)
deep=0
keep=""
picked=()
while [ $# -gt 0 ]; do
  case "$1" in
    --deep) deep=1 ;;
    --keep)
      [ $# -ge 2 ] || { usage >&2; exit 2; }
      keep=$2
      shift
      ;;
    -h|--help) usage; exit 0 ;;
    -*) usage >&2; exit 2 ;;
    *) picked+=("$1") ;;
  esac
  shift
done

sha256() {
  if command -v sha256sum >/dev/null 2>&1; then
    sha256sum "$1" | cut -d' ' -f1
  else
    shasum -a 256 "$1" | cut -d' ' -f1
  fi
}

find_jar() {
  if [ -n "${TLA2TOOLS:-}" ]; then
    echo "$TLA2TOOLS"
    return
  fi
  local cache="${XDG_CACHE_HOME:-$HOME/.cache}/monkey-tasks"
  local jar="$cache/tla2tools-${TLA_VERSION}.jar"
  if [ ! -f "$jar" ] || [ "$(sha256 "$jar")" != "$TLA_SHA256" ]; then
    mkdir -p "$cache"
    curl -fsSL "$TLA_URL" -o "$jar.part"
    if [ "$(sha256 "$jar.part")" != "$TLA_SHA256" ]; then
      rm -f "$jar.part"
      echo "check.sh: tla2tools.jar checksum mismatch" >&2
      exit 2
    fi
    mv "$jar.part" "$jar"
  fi
  echo "$jar"
}

find_java() {
  if [ -n "${JAVA:-}" ]; then
    echo "$JAVA"
    return
  fi
  if java -version >/dev/null 2>&1; then
    echo java
    return
  fi
  if command -v mise >/dev/null 2>&1; then
    mise install --quiet "$JAVA_TOOL" >&2
    mise which java --tool "$JAVA_TOOL"
    return
  fi
  echo "check.sh: no Java 11 or later. Install one, or mise, or set JAVA." >&2
  exit 2
}

jar=$(find_jar)
java=$(find_java)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
out_dir=${keep:-$(mktemp -d "${TMPDIR:-/tmp}/check-sync-model.XXXXXX")}
mkdir -p "$out_dir"

for p in ${picked[@]+"${picked[@]}"}; do
  if ! awk -v n="$p" '$1 == n {found=1} END {exit !found}' "$here/checks/expected.txt"; then
    echo "check.sh: no check named $p in checks/expected.txt" >&2
    exit 2
  fi
done

outcome() {
  local log=$1 cfg=$2
  if grep -q "Model checking completed. No error has been found." "$log"; then
    echo pass
  elif grep -qE "^Error: (Invariant|Action property) [A-Za-z0-9_]+ is violated" "$log"; then
    grep -m1 -oE "^Error: (Invariant|Action property) [A-Za-z0-9_]+ is violated" "$log" | awk '{print $(NF-2)}'
  elif grep -q "Temporal properties were violated" "$log"; then
    awk '/^PROPERTIES/{p=1; next} /^[A-Z]/{p=0} p && NF {print $1}' "$cfg" | paste -sd, -
  else
    echo error
  fi
}

failed=0
total_start=$(date +%s)
printf '%-44s %-36s %-36s %6s\n' CHECK EXPECTED GOT SECONDS
while read -r name module expected mode; do
  [ -z "$name" ] && continue
  if [ ${#picked[@]} -gt 0 ]; then
    match=0
    for p in "${picked[@]}"; do [ "$p" = "$name" ] && match=1; done
    [ $match -eq 1 ] || continue
  elif [ "${mode:-}" = deep ] && [ $deep -eq 0 ]; then
    continue
  fi
  log="$out_dir/$name.out"
  run_dir="$work/$name"
  mkdir -p "$run_dir"
  cp "$here/models/$module.tla" "$here/checks/$name.cfg" "$run_dir/"
  start=$(date +%s)
  (cd "$run_dir" && "$java" -XX:+UseParallelGC -Xss16m -cp "$jar" tlc2.TLC \
    -workers auto -metadir "$run_dir/meta" -config "$name.cfg" "$module.tla") \
    > "$log" 2>&1 || true
  got=$(outcome "$log" "$here/checks/$name.cfg")
  seconds=$(( $(date +%s) - start ))
  printf '%-44s %-36s %-36s %6s\n' "$name" "$expected" "$got" "$seconds"
  if [ "$got" != "$expected" ]; then
    failed=1
    echo "  TLC output: $log" >&2
  fi
done < "$here/checks/expected.txt"
echo "total: $(( $(date +%s) - total_start ))s"
if [ $failed -ne 0 ]; then
  echo "check.sh: a check did not match its expected result. TLC output is in $out_dir" >&2
  exit 1
fi
[ -n "$keep" ] || rm -rf "$out_dir"
