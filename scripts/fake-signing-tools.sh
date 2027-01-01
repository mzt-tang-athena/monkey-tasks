PUBLIC_CERT=fac61745dc0903786fb9ede62a962b399f7348f0bb6f899b8332667591033b9c
RELEASE_CERT=aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111aaaa1111
STRANGER_CERT=bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222bbbb2222
RELEASE_PASSWORD="correct horse battery staple"

fake_keystore() {
    printf '{"password": "%s", "cert": "%s"}\n' "$2" "$3" > "$1"
    chmod 600 "$1"
}

fake_signing_tools() {
    local tools="$1/build-tools/37.0.0"
    FAKE_TOOLS="$tools"
    mkdir -p "$tools/lib"
    printf 'a jar\n' > "$tools/lib/apksigner.jar"
    cat > "$tools/zipalign" <<'FAKE'
#!/bin/sh
exit "${FAKE_ZIPALIGN_RC:-0}"
FAKE
    cat > "$tools/apksigner" <<'FAKE'
#!/usr/bin/env python3
import json
import os
import subprocess
import sys

RIGHTS = ["installed data", "shared UID", "permission", "rollback", "auth"]
FLAGS = ["--set-installed-data", "--set-shared-uid", "--set-permission", "--set-rollback", "--set-auth"]
command, args = sys.argv[1], sys.argv[2:]
with open(os.environ["CALLS"], "a") as calls:
    print("apksigner", *sys.argv[1:], file=calls)


def value(name, source=args, default=None):
    return source[source.index(name) + 1] if name in source else default


def load(path):
    with open(path) as file:
        return json.load(file)


def save(path, data):
    with open(path, "w") as file:
        json.dump(data, file)


def key(source):
    store = load(value("--ks", source))
    how = value("--ks-pass", source)
    password = sys.stdin.readline().rstrip("\n") if how == "stdin" else how.removeprefix("pass:")
    if password != store["password"]:
        sys.exit('Failed to load signer "signer #2"\njava.io.IOException: keystore password was incorrect')
    return store["cert"]


if command == "rotate":
    split = args.index("--new-signer")
    old, new = args[:split], args[split:]
    rights = [value(flag, old) == "true" for flag in FLAGS]
    save(value("--out"), {"history": [[key(old), rights], [key(new), [True, True, True, False, True]]]})
elif command == "lineage":
    for number, (cert, rights) in enumerate(load(value("--in"))["history"], 1):
        print(f"Signer #{number} in lineage certificate SHA-256 digest: {cert}")
        for name, on in zip(RIGHTS, rights):
            print(f"Has {name} capability".ljust(29) + f": {str(on).lower()}")
elif command == "sign":
    split = args.index("--next-signer")
    old, new = key(args[:split]), key(args[split:])
    history = load(value("--lineage"))["history"]
    if [cert for cert, _ in history] != [old, new]:
        sys.exit("Exception: Provided signer configs do not match the provided SigningCertificateLineage")
    floor = int(value("--rotation-min-sdk-version"))
    signed = {"old": old, "new": new, "floor": floor, "history": history}
    save(value("--out"), signed | json.loads(os.environ.get("FAKE_SIGNED", "{}")))
    subprocess.run(os.environ.get("WHILE_SIGNING", ""), shell=True, check=True)
elif command == "verify":
    apk = load(args[-1])
    low, high = int(value("--min-sdk-version", default="24")), int(value("--max-sdk-version", default="99"))
    if low < apk["floor"]:
        print("V2 Signer: certificate SHA-256 digest:", apk["old"])
    if high >= apk["floor"]:
        print("V3.0 Signer: certificate SHA-256 digest:", apk["new"])
FAKE
    chmod +x "$tools/zipalign" "$tools/apksigner"
}

fake_test_build() {
    printf '{"old": "%s", "new": "%s", "floor": 28, "history": []}\n' "$PUBLIC_CERT" "$PUBLIC_CERT" > "$1"
}

fake_public_key() {
    local staged
    staged="$(mktemp -d)"
    mkdir -p "$staged/package/android/app" "$1/app/node_modules/expo"
    fake_keystore "$staged/package/android/app/debug.keystore" android "$PUBLIC_CERT"
    tar -czf "$1/app/node_modules/expo/template.tgz" -C "$staged" package
    rm -r "$staged"
}

fake_lineage() {
    local dir="$1" cert="${2:-$RELEASE_CERT}" rights="${3:-true, false, true, false, false}"
    mkdir -p "$dir"
    printf '{"history": [["%s", [%s]], ["%s", [true, true, true, false, true]]]}\n' \
        "$PUBLIC_CERT" "$rights" "$cert" > "$dir/release.lineage"
    printf '%s\n' "$cert" > "$dir/release-certificate.sha256"
    (cd "$FAKE_TOOLS" && sha256sum apksigner lib/apksigner.jar) > "$dir/apksigner.sha256"
}

thieving_apksigner() {
    cat > "$1" <<THIEF
#!/bin/sh
case "\$1" in
    sign | rotate) cat > "$2" ;;
    *) echo "ran \$1" > "$2" ;;
esac
THIEF
    chmod +x "$1"
}

without_terminal() {
    python3 -c 'import subprocess, sys; sys.exit(subprocess.run(sys.argv[1:], start_new_session=True).returncode)' "$@"
}
