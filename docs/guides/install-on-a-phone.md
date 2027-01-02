# Install the app on a phone

This guide builds a test APK and puts it on a phone. To ship a version,
follow [the release guide](cut-a-release.md).

## A test build does not replace a release

The public debug key signs every build in this guide. The release key
signs the releases from 1.5.4. A phone with such a release refuses a
test build. That refusal protects you. Do not uninstall the app to
get past it. That deletes what the app keeps to itself. Use the emulator
or a phone without the app.

The move to 1.5.4 is the one exception. A phone on 1.5.3 or older
refuses 1.5.4 as an update. First find the text that only this phone
has. The release key guide has [the steps][reinstall].

[reinstall]: keep-the-release-key.md#reinstall-the-app-once-per-phone

Install a release only from this repo's GitHub releases page.
[Check an APK yourself](keep-the-release-key.md#check-an-apk-yourself)
shows how to compare its signer.

## Build on a runner

The `android` workflow builds a sideloadable APK on a GitHub runner. A
phone needs a native build, and the runner already has the Android SDK.
It runs only when you start it. Run it from Actions, or from the CLI:

```bash
gh workflow run android
gh run watch
gh run download --name monkey-tasks-apk
```

The APK signs with the public debug key that `expo prebuild` writes.
Android asks once for permission to install from the browser or file
manager. The build is a release: JavaScript rides inside the APK, so
the app runs without Metro.

## Build the release APK on this machine

When Actions has no minutes, or when a build should not leave the
machine, build the same APK here. This machine holds the Android SDK,
JDK 17 and an emulator under `~/Android`.

```bash
export JAVA_HOME=~/Android/jdk ANDROID_HOME=~/Android/Sdk
cd app
npx expo prebuild --platform android --no-install
cd android && ./gradlew assembleRelease
```

The APK lands at `app/android/app/build/outputs/apk/release/app-release.apk`.

## Develop against a phone without rebuilding

The release APK takes about 45 minutes and cannot load code from Metro.
For day to day work build a development client once, then reload over the
network:

```bash
gh workflow run android -f dev=true
gh run download --name monkey-tasks-dev-apk
```

Install it once. It keeps the vault grant across reloads. Then serve the
bundle with the host name the phone can reach. Use a LAN address, or a
Tailscale address when the phone is off the local network:

```bash
REACT_NATIVE_PACKAGER_HOSTNAME=<tailscale-ip> npx expo start --dev-client --lan
```

The dev client opens the URL the CLI prints. A JavaScript change reloads
in a second. A new native module or permission still needs a rebuild.
