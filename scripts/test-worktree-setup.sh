#!/usr/bin/env bash
set -euo pipefail

here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
tmp="$(mktemp -d)"
trap 'rm -rf "$tmp"' EXIT
tmp="$(cd "$tmp" && pwd -P)"

fail() {
    printf 'FAIL: %s\n' "$1" >&2
    exit 1
}

main="$tmp/main checkout"
lane="$tmp/lane"
mkdir -p "$main/node_modules" "$lane" "$tmp/bin" "$tmp/git-dir" "$tmp/common-dir"
touch "$main/node_modules/marker"

{
    printf 'worktree %s\n' "$main"
    for i in $(seq 1 4000); do
        printf 'worktree %s/lanes/%s\nHEAD 0000000000000000000000000000000000000000\ndetached\n\n' "$tmp" "$i"
    done
} > "$tmp/listing"
[ "$(wc -c < "$tmp/listing")" -gt 262144 ] || fail "the listing fits a pipe buffer"

cat > "$tmp/bin/git" <<STUB
#!/usr/bin/env bash
case "\$*" in
    "rev-parse --git-dir") echo "$tmp/git-dir" ;;
    "rev-parse --git-common-dir") echo "$tmp/common-dir" ;;
    "rev-parse --show-toplevel") echo "$lane" ;;
    "worktree list --porcelain") exec cat "$tmp/listing" ;;
    *) echo "unexpected git \$*" >&2; exit 2 ;;
esac
STUB
chmod +x "$tmp/bin/git"

rc=0
out="$(cd "$lane" && PATH="$tmp/bin:$PATH" bash "$here/worktree-setup.sh" 2>&1)" || rc=$?

[ "$rc" -eq 1 ] || fail "expected exit 1 at the missing app/node_modules, got $rc: $out"
grep -qxF "worktree-setup: linked node_modules from $main" <<<"$out" ||
    fail "the main checkout path was not read whole: $out"
grep -qxF "worktree-setup: $main has no app/node_modules; run npm ci here" <<<"$out" ||
    fail "setup did not stop where expected: $out"
[ -f "$lane/node_modules/marker" ] || fail "node_modules was not linked"

echo "test-worktree-setup: ok"
