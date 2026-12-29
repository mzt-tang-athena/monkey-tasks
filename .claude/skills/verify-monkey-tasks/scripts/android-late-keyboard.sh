#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
source "$here/android-env.sh"

source_dir="$here/../late-keyboard"
out="${1:?usage: android-late-keyboard.sh <out.apk>}"
tools="$ANDROID_HOME/build-tools/$(ls "$ANDROID_HOME/build-tools" | sort -V | tail -1)"
platform="$ANDROID_HOME/platforms/android-35/android.jar"
work=$(mktemp -d "${TMPDIR:-/tmp}/late-keyboard.XXXXXX")
trap 'rm -rf "$work"' EXIT
mkdir "$work/classes" "$work/dex"

"$JAVA_HOME/bin/javac" -nowarn --release 17 -classpath "$platform" -d "$work/classes" \
  "$source_dir"/src/dev/monkey/latekeyboard/LateKeyboard.java
find "$work/classes" -name '*.class' -print0 |
  xargs -0 "$tools/d8" --release --min-api 33 --lib "$platform" --output "$work/dex"
"$tools/aapt2" compile --dir "$source_dir/res" -o "$work/res.zip"
"$tools/aapt2" link -I "$platform" --manifest "$source_dir/AndroidManifest.xml" \
  -o "$work/base.apk" "$work/res.zip"
(cd "$work/dex" && "$JAVA_HOME/bin/jar" uf "$work/base.apk" classes.dex)
"$tools/zipalign" -f 4 "$work/base.apk" "$work/aligned.apk"
"$JAVA_HOME/bin/keytool" -genkeypair -keystore "$work/key.jks" -storepass latekeyboard \
  -alias late -keyalg RSA -validity 10000 -dname "CN=late keyboard" 2>/dev/null
"$tools/apksigner" sign --ks "$work/key.jks" --ks-pass pass:latekeyboard \
  --min-sdk-version 33 --out "$out" "$work/aligned.apk"
echo "$out"
