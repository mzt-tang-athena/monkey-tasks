seconds_since() {
    awk -v from="${1/,/.}" -v to="${EPOCHREALTIME/,/.}" 'BEGIN { printf "%.1f", to - from }'
}
expect_file() {
    local ok=$1 bad=$2 start=$EPOCHREALTIME waited
    shift 2
    until "$@"; do
        waited=$(seconds_since "$start")
        if awk -v w="$waited" -v limit="${FILE_WAIT:-20}" 'BEGIN { exit !(w >= limit) }'; then
            fail "$bad after ${waited} s"
            return 0
        fi
        sleep 0.2
    done
    waited=$(seconds_since "$start")
    if awk -v w="$waited" 'BEGIN { exit !(w > 2) }'; then
        echo "PASS (slow, ${waited} s): $ok"
    else
        pass "$ok (${waited} s)"
    fi
}
