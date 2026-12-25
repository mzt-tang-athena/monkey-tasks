#!/usr/bin/env bash
# Print the pid of an ancestor of this shell that holds the lock file,
# or nothing. lslocks names the holder without taking the lock itself,
# and it ships with flock's own package. A Mac has no lslocks, so there
# an ancestor with the lock file open counts as its holder.
case "$(uname -s)" in
    Darwin)
        lock_resolve() { realpath -- "$1" 2>/dev/null; }
        lock_holders() { lsof -t -- "$1" 2>/dev/null; }
        lock_parent() { ps -o ppid= -p "$1" 2>/dev/null | tr -d ' '; }
        ;;
    *)
        lock_resolve() { realpath -m -- "$1"; }
        lock_holders() {
            lslocks -n -o PID,PATH 2>/dev/null |
                awk -v want="$1" '$2 == want { print $1 }'
        }
        lock_parent() { awk '{ sub(/^.*\) /, ""); print $2 }' "/proc/$1/stat" 2>/dev/null; }
        ;;
esac

lock_ancestor_holder() {
    local lock holder ancestor
    lock=$(lock_resolve "$1") || return 0
    [ -e "$lock" ] || return 0
    while read -r holder; do
        case $holder in
            "" | *[!0-9]*) continue ;;
        esac
        ancestor=$$
        while [ -n "$ancestor" ] && [ "$ancestor" -gt 1 ]; do
            if [ "$ancestor" = "$holder" ]; then
                printf '%s\n' "$holder"
                return 0
            fi
            ancestor=$(lock_parent "$ancestor") || break
        done
    done < <(lock_holders "$lock")
    return 0
}
