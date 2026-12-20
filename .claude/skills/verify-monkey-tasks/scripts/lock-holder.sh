#!/usr/bin/env bash
# Lock-holder check shared by heavy.sh and heavy-emulator.sh. Source it,
# then call lock_ancestor_holder <lock file>.

# Print the pid of an ancestor of this shell that holds the lock file,
# or nothing. lslocks reads /proc/locks, so it names the holder without
# taking the lock itself, and it ships with flock's own package.
lock_ancestor_holder() {
    local lock=$1 holder ancestor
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
            ancestor=$(awk '{ sub(/^.*\) /, ""); print $2 }' \
                "/proc/$ancestor/stat" 2>/dev/null) || break
        done
    done < <(lslocks -n -o PID,PATH 2>/dev/null |
        awk -v want="$lock" '$2 == want { print $1 }')
    return 0
}
