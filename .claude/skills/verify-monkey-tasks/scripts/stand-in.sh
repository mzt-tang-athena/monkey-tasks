stand_in() {
    mkfifo "$tmp/stand-in-up"
    perl -e 'print "up\n"; close STDOUT; sleep 120' -- "$@" >"$tmp/stand-in-up" &
    stand_in_pid=$!
    pids+=("$stand_in_pid")
    read -r _ <"$tmp/stand-in-up" || fail "the stand-in for '$*' did not start"
    rm "$tmp/stand-in-up"
}
