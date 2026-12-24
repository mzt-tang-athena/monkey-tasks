#!/usr/bin/env bash
set -uo pipefail

repeat="${STRESS_REPEAT:-10}"
workers="${STRESS_WORKERS:-4}"
burners="${STRESS_BURNERS:-8}"
log="${STRESS_LOG:-$(mktemp)}"

cd "$(dirname "$0")/.."

if [ "$#" -eq 0 ]; then
  specs=()
  while IFS= read -r spec; do
    specs+=("$spec")
  done < <(grep -lE 'sectionHeader|row\(|listTab|openMain' e2e/specs/*.spec.ts)
else
  specs=("$@")
fi

pids=()
cleanup() {
  for pid in "${pids[@]}"; do
    kill "$pid" 2>/dev/null
  done
}
trap cleanup EXIT

for _ in $(seq "$burners"); do
  (while :; do :; done) &
  pids+=("$!")
done

npx playwright test -c e2e/playwright.config.ts \
  --repeat-each="$repeat" --workers="$workers" --reporter=list "${specs[@]}" \
  >"$log" 2>&1
status=$?

strict=$(grep -c 'strict mode violation' "$log")
echo "log: $log"
echo "specs: ${#specs[@]}"
echo "strict mode violations: $strict"
grep -E '^\s+[0-9]+ (passed|failed|flaky|skipped)' "$log"
exit "$status"
