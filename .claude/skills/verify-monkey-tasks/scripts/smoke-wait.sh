expect_file() {
    local ok=$1 bad=$2 start=$SECONDS
    shift 2
    until "$@"; do
        if ((SECONDS - start >= ${FILE_WAIT:-20})); then
            fail "$bad after $((SECONDS - start))s"
            return 0
        fi
        sleep 0.2
    done
    pass "$ok"
}
