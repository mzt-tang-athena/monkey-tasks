# Make and keep the release key

One private key signs every release. Only the owner has it. ADR
`20270102-a-private-key-signs-the-releases` has the reasons.

**Do not start yet.** The ADR has two designs, and the owner picks one
first. Design A costs one reinstall per phone. Design B is a normal
update, and it leaves the public key a way into the app. Making the key
and its backups is the same for both. Step 3 below follows design B.

## When a phone is safe

A phone refuses a fake update **only after it took its first release
with the new key**. Until then it also takes any APK that the public key
signed. In design B, a phone on Android 7 to 8.1 (API 24 to 27) never
refuses one.

Install the first release with the new key on every phone, soon. Take it
from this repo's GitHub releases page and nowhere else. In design B
it installs as an update. A phone that refuses it may already hold a
fake. Stop there, and do not uninstall before you looked into it. In
design A every phone refuses it until you uninstall the app.

## Before you type the password

Agents never run these steps. They need the password, and no agent may
see it. Use a terminal you opened yourself, on the machine that builds
the releases.

That machine also runs agents in your account. One of them could change
a tool so that it keeps what you type. It could also swap the APK that
you sign. The scripts catch the simple ways only, and the ADR lists what
stays open. Stop the agents first. If a script says that a file changed,
find out why before you go on.

## Make the key, once

1. Pick the password in your own password manager. Let it generate at
   least six random words. Save it there, in a vault that the build
   machine has no login for. Print it on paper too.

2. Make the folder and the key:

   ```bash
   mkdir -p -m 700 ~/.config/monkey-tasks
   ~/Android/jdk/bin/keytool -genkeypair -storetype PKCS12 \
     -keystore ~/.config/monkey-tasks/release-key.p12 -alias release \
     -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 36500 \
     -dname "CN=monkey-tasks"
   chmod 600 ~/.config/monkey-tasks/release-key.p12
   ```

   You see `Enter keystore password:` and `Re-enter new password:`. The
   password does not show as you type it. Then you see a line that
   starts with `Generating`.

3. In a checkout of this repo that has `app/node_modules`, make the
   three public files:

   ```bash
   scripts/release-signing.sh adopt ~/.config/monkey-tasks/release-key.p12
   ```

   You see `Password of the release key:`, then `wrote` with three
   paths, then `certificate` with 64 letters and digits. That is the
   fingerprint. Write it on the paper beside the password.

   `signing/apksigner.sha256` holds the checksums of the tool that gets
   your password. Compare them with the same build tools on another
   machine, if you have one.

4. Back up the key and test both backups, as the next sections say. Do
   this before you commit anything.

5. Commit `signing/` and push it. All three files are public:

   ```bash
   git add signing
   git commit -m "feat: [Release] Name the release key"
   git push
   ```

Commit them before the first release with the new key, and never make
them twice. A second key needs its own plan, because phones follow the
first one.

### If `adopt` stops halfway

Run `adopt` again. It fills a folder beside `signing/` and moves it in
place at the end, so a stop leaves no `signing/`.

If a script says `signing/ is half written`, a file went missing later:

- If you committed `signing/`, bring it back. Run
  `git checkout -- signing`. Never adopt again.
- If no one committed it, no release used it. Run `rm -r signing`, then
  `adopt` again.

### If the build tools change

A script says that `apksigner` is not the one that `signing/` records.
If you did not move to other build tools, do not type the password. Find
out what changed the file. If you did, run
`scripts/release-signing.sh record-tools` and commit the change.

## Back it up in two places

The key file is useless without the password, and the password is useless
without the file. Keep them apart.

| What | First copy | Second copy |
| --- | --- | --- |
| Key file | a USB stick at home | a USB stick in another building |
| Password | your own password manager | the paper, not beside a stick |

Copy the file to each stick, and eject the stick:

```bash
cp ~/.config/monkey-tasks/release-key.p12 <stick>/
udisksctl unmount -b <stick's partition, such as /dev/sdb1>
```

Pull the stick out and put it back in before you test it. Otherwise the
test can read the copy in memory, and a bad stick passes.

## Test a backup

Test each stick with any released APK. Type the password from the paper
for one stick, and from the password manager for the other. That tests
all four copies:

```bash
scripts/release-signing.sh try-key <stick>/release-key.p12 <released.apk>
```

You see `Password of the release key:`, then `signed by` with the
fingerprint, then `works: it signs as the release key`. The script signs
a copy of the APK, checks it and deletes it. Any other ending means the
backup is bad, so make that copy again. Test them once a year.

### Sign from a stick

`RELEASE_KEYSTORE` can name the file on a stick. Most sticks are FAT,
which has no file permissions. Linux then often shows the file as
readable by everyone. `release.sh` refuses such a file, and `chmod`
changes nothing. Mount the stick for yourself only:

```bash
udisksctl mount -b <stick's partition> -o umask=077
```

No one has tried this on the build server. `try-key` does not check the
permissions, so it works from any stick.

## If you lose the key or the password

No one can make another update for the phones that have the new key.
Android offers no way around it. You would make a new key, uninstall the
app on each phone, and install it again.

The uninstall deletes what the app keeps to itself. That is the
settings, the sync token, the folder grant and open typing. Any change
that has not reached the server goes too. The notes in the vault stay.

## If someone else gets the key

With the file alone they can only guess at the password. With both, they
can sign an update your phone accepts. Stop installing updates, and ask
an agent to plan a move to another key.

## Check an APK yourself

`signing/release-certificate.sha256` holds the fingerprint. Each GitHub
release shows it too, under Signature. Compare it with the APK:

```bash
PATH=~/Android/jdk/bin:$PATH ~/Android/Sdk/build-tools/37.0.0/apksigner \
  verify --min-sdk-version 28 --print-certs <apk>
```

The `certificate SHA-256 digest` line must match. A digest that starts
with `fac61745` is the public debug key. Every release up to 1.5.3 has
that one, and so does every test build.

## Draft: reinstall the app with the new key

This draft is for design A only. Android refuses the new
key as an update, so each phone needs one uninstall. Finish one phone
before you start the next.

### What the uninstall deletes

| On the phone | After the uninstall |
| --- | --- |
| Notes in the vault folder: tasks, journal, inbox | stay, they are in shared storage |
| App settings: theme, week start, lists, sort order | gone, back to the defaults |
| Sync server and token | gone, you type them again |
| Access to the vault folder | gone, you choose it again |
| Changes that the sync has not sent | gone for good |
| Text that you typed and did not send or save | gone for good |
| A Journal line or a tap on a reminder that has not landed | gone for good |
| The phone's permissions and sound choices for the app | gone, you set them again |
| The crash log | gone |

The notes are the only part outside the app's private storage. Android's
own backup does not bring the rest back. In Android's source, a backup
goes only to an app with the same signer.

### Before

1. Find the sync server's address and the token where you keep them. The
   app shows the token as dots, and you cannot copy it from there.
2. On a computer, download the new APK from the releases page. Check it
   as the section above says. Then download it on the phone too.
3. Open the app. Retry or discard each text marked "not saved".
   Open Add in Lists, the Planner and the Inbox. Send the text in each
   one, or empty the field. Open the Journal and check that your last
   lines are on the page.
4. Open Settings and go to Sync. Tap **Sync now** with the tailnet on.
   The sync has finished when you see these four:

   - Last sync: `Just now`
   - Not sent yet: `Nothing waiting`
   - Last error: `None`
   - no list with the title Held back

   If Held back shows, settle each line first. Retry sends it again.
   Drop gives up this phone's change. If the Server field is empty, this
   phone does not sync, so go on.
5. Take a screenshot of Settings, for the choices you made there.
6. Open Obsidian and let LiveSync finish. The notes stay on the phone.
   This gives you a second copy in case something goes wrong.

### The reinstall

1. Uninstall monkey-tasks: hold its icon, then tap Uninstall.
2. Open the downloaded APK and tap Install. Android may ask you to allow
   installs from that app.
3. Open the app and allow notifications when it asks.
4. Tap **Connect your vault folder**. Choose `Documents`, then
   `obsidian-vault`. Tap **Use this folder**, then **Allow**. Your tasks
   show.
5. Open Settings and go to Sync. Type the server and the token, and tap
   **Save**. Last sync says `Just now`.
6. Under Alerts, open **Alarms and reminders** and **Alerts past Do Not
   Disturb**. Each one that is on says `Granted`.
7. Set the other settings again from your screenshot.

The app plans its reminders again when it reads the vault in step 4. No
reminder rings between the uninstall and that step.

### What no one has tried

| Step | Tried on an emulator |
| --- | --- |
| The phone refuses the new key without an uninstall | yes, API 35 |
| A new install, and choosing the folder | yes, with the public key |
| Typing the server and the token | yes, on 1.5.2 |
| An install of an APK that only the private key signed | no |
| The whole sequence, from a phone with data | no |
| The notes stay, and the reminders come back | no |
| What the Sync card shows with a real server | no |
| Android's own backup after the reinstall | no |
| Any Android version but 15 | no |
