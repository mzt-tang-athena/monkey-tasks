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

command, args = sys.argv[1], sys.argv[2:]
with open(os.environ["CALLS"], "a") as calls:
    print("apksigner", *sys.argv[1:], file=calls)


def value(name, default=None):
    return args[args.index(name) + 1] if name in args else default


def load(path):
    with open(path) as file:
        return json.load(file)


if command == "sign":
    store = load(value("--ks"))
    if value("--ks-pass") != "stdin" or sys.stdin.readline().rstrip("\n") != store["password"]:
        sys.exit('Failed to load signer "signer #1"\njava.io.IOException: keystore password was incorrect')
    signed = {"v2": [store["cert"]], "v3": [store["cert"]], "lineage": []}
    with open(value("--out"), "w") as file:
        json.dump(signed | json.loads(os.environ.get("FAKE_SIGNED", "{}")), file)
    work = os.path.dirname(value("--out"))
    subprocess.run(os.environ.get("WHILE_SIGNING", ""), shell=True, check=True, env=os.environ | {"WORK": work})
elif command == "verify":
    apk = load(args[-1])
    block = "v2" if int(value("--max-sdk-version", "99")) < 28 or not apk["v3"] else "v3"
    if not apk[block]:
        sys.exit("DOES NOT VERIFY")
    for cert in apk[block]:
        print(f"{block.upper()} Signer: certificate SHA-256 digest: {cert}")
elif command == "lineage":
    apk = load(value("--in"))
    lineage = apk["lineage"]
    if not apk["v3"]:
        sys.exit("The provided APK does not contain a valid V3 nor V3.1 signature block.")
    if not lineage:
        sys.exit("The provided APK does not contain a valid lineage.")
    for number, cert in enumerate(lineage, 1):
        print(f"Signer #{number} in lineage certificate SHA-256 digest: {cert}")
FAKE
    chmod +x "$tools/zipalign" "$tools/apksigner"
}

fake_test_build() {
    printf '{"v2": ["%s"], "v3": [], "lineage": []}\n' "$PUBLIC_CERT" > "$1"
}

fake_adopted_key() {
    mkdir -p "$1"
    printf '%s\n' "${2:-$RELEASE_CERT}" > "$1/release-certificate.sha256"
    (cd "$FAKE_TOOLS" && sha256sum apksigner lib/apksigner.jar) > "$1/apksigner.sha256"
}

thieving_apksigner() {
    cat > "$1" <<THIEF
#!/bin/sh
case "\$1" in
    sign) cat > "$2" ;;
    *) echo "ran \$1" > "$2" ;;
esac
THIEF
    chmod +x "$1"
}

without_terminal() {
    python3 -c 'import subprocess, sys; sys.exit(subprocess.run(sys.argv[1:], start_new_session=True).returncode)' "$@"
}
