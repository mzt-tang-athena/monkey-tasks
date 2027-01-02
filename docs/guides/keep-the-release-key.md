# Make and keep the release key

One private key signs every release from 1.5.4. ADR
`20270102-a-private-key-signs-the-releases` has the reasons.

The owner does three things, in this order:

1. [Make the key](#make-the-key-once) on the build server, once.
2. Let the release run. [Cut a release](cut-a-release.md) has the steps.
3. [Reinstall the app](#reinstall-the-app-once-per-phone) on each phone,
   once.

Every later release is a normal update.

## Who can sign

The build server holds the key file and its password. Any process in
that account can sign a release at any time, and so can an agent there.
It can also copy the key with its password.

Nobody outside the server can sign an update. That is what the key buys.

## Make the key, once

Only the owner runs these steps, in a terminal on the **build server**.
No agent runs them, and no agent sees you type.

1. **Any device of yours.** Make a password in your own password
   manager. Let it generate at least six random words. Save it in a
   vault that the build server has no login for. Print it on paper too.
   Step 8 makes a second copy for the server.

2. **Build server.** Go to your checkout of this repo on `main`, and
   update it:

   ```bash
   git pull --ff-only
   ```

   You see `Already up to date.` or a list of files.

3. **Build server.** Make a folder for the key:

   ```bash
   mkdir -p -m 700 ~/.config/monkey-tasks
   ```

   You see nothing.

4. **Build server.** Make the key:

   ```bash
   ~/Android/jdk/bin/keytool -genkeypair -storetype PKCS12 \
     -keystore ~/.config/monkey-tasks/release-key.p12 -alias release \
     -keyalg RSA -keysize 4096 -sigalg SHA256withRSA -validity 36500 \
     -dname "CN=monkey-tasks"
   ```

   You see `Enter keystore password:` and `Re-enter new password:`. The
   password does not show as you type it. Then you see a line that
   starts with `Generating`.

5. **Build server.** Close the file to other users:

   ```bash
   chmod 600 ~/.config/monkey-tasks/release-key.p12
   ```

   You see nothing.

6. **Build server.** Write the two public files:

   ```bash
   scripts/release-signing.sh adopt ~/.config/monkey-tasks/release-key.p12
   ```

   You see `to sign: empty.apk`, then `Password of the release key:`.
   Then you see `wrote` with two paths, and `certificate` with 64 letters
   and digits. That is the fingerprint. Write it on the paper beside the
   password.

7. **Build server.** [Back the key up](#back-it-up-in-two-places), and
   [test both backups](#test-a-backup). Do not go on before both work.

8. **Build server.** Store the password for the build server. The next
   section has this step and its check.

9. **Build server.** Put the two public files in git:

   ```bash
   git switch -c release-key
   ```

   You see `Switched to a new branch 'release-key'`.

   ```bash
   git add signing
   ```

   You see nothing.

   ```bash
   git commit -m "feat: [Release] Name the release key"
   ```

   You see `2 files changed`.

   ```bash
   git push -u origin release-key
   ```

   You see `release-key -> release-key`.

   ```bash
   gh pr create --fill
   ```

   You see the link of the pull request. Merge it once CI is green.

Never make these files twice. Phones follow the first key, so a second
one needs its own plan.

### Store the password for the build server

Your own copy stays in your vault and on paper. The server gets a second
copy, in a place its helper can read. Give the helper access to that one
item only.

The my-home repo has the steps, in `docs/guides/release-key-password.md`.
Not every reader can open that repo, so this page has no link. Follow
that guide now.

The helper is the command that hands the password to the release script.
`RELEASE_KEY_PASSWORD_COMMAND` holds its full path, in login shells and
agent shells on the server. In a shell without that variable, the script
asks on the terminal. With no terminal either, it refuses and names the
variable.

**Nobody runs the helper on its own in an agent session.** Its output is
the password, and the session would keep it. That holds for you and for
an agent.

Then check it in a **new** terminal on the build server:

```bash
echo "$RELEASE_KEY_PASSWORD_COMMAND"
```

You see a full path. Do not run that path. Let this check run it:

```bash
scripts/release-signing.sh check
```

You see `the password command works: it opens the release key`. The
check signs an empty file and deletes it. It never shows the password.

| You see | What to do |
| --- | --- |
| an empty line, or `no password command is set` | the variable is not set, so do that guide again |
| `That password does not open the key.` | the stored copy is wrong, store it again |
| `the password command failed` | read the line above it, and that guide |
| `not the full path of an executable file` | fix the variable |

## Back it up in two places

The key file is useless without the password, and the password is useless
without the file. Keep them apart.

| What | First copy | Second copy |
| --- | --- | --- |
| Key file | a USB stick at home | a USB stick in another building |
| Password | your own vault | the paper, not beside a stick |

The server's copies are not backups. Do not count them.

Do this for each stick, on the **build server**. Plug the stick in, and
find its name and its folder:

```bash
lsblk -o PATH,LABEL,SIZE,MOUNTPOINT
```

You see the stick with a path such as `/dev/sdb1`, and a folder beside
it. A server without a desktop shows no folder. Then mount the stick
yourself:

```bash
udisksctl mount -b <path of the stick>
```

You see `Mounted`, the path and the folder. It may ask for your login
password first. Copy the key to that folder:

```bash
cp ~/.config/monkey-tasks/release-key.p12 <folder of the stick>/
```

You see nothing. Eject the stick:

```bash
udisksctl unmount -b <path of the stick>
```

You see `Unmounted`. Pull the stick out and put it back in. Without that
the test can read the copy in memory, and a bad stick passes. Run
`lsblk` again, and mount the stick again if it shows no folder. Its path
and folder can change.

## Test a backup

Type the password from the paper for one stick, and from the password
manager for the other. That tests all four copies. On the **build
server**, run this for each stick:

```bash
scripts/release-signing.sh try-key <folder of the stick>/release-key.p12
```

You see `to sign: empty.apk`, then `Password of the release key:`. Then
you see `signed by` with the fingerprint, and `works: it signs as the
release key`. Any other ending means the backup is bad, so make that
copy again. Test them once a year.

The test always asks for the password. It never uses the server's copy.

## Reinstall the app, once per phone

Android refuses the first release with the new key as an update. You
uninstall the app and install it again. Finish one phone before you
start the next.

A phone that runs the release key refuses every other signer. Until
then it also takes a fake update. Do this soon after the release.

### What the uninstall deletes

| On the phone | After the uninstall |
| --- | --- |
| Notes in the vault folder: tasks, journal, inbox | stay, they are in shared storage |
| Tasks on the sync server | stay |
| App settings: theme, week start, lists, sort order | gone, back to the defaults |
| Sync server and token | gone, you type them again |
| Access to the vault folder | gone, you choose it again |
| Text that you typed and did not send or save | gone for good |
| A Journal line or a tap on a reminder that has not landed | gone for good |
| The phone's permissions and sound choices for the app | gone, you set them again |
| The crash log | gone |

Android's own backup does not bring these back. It never copies the
app's settings, your text or the vault folder. It also refuses an app
with another signer. It does no harm either: the new install starts
empty.

### Find text that only this phone has

**No screen in the app lists this text.** Settings, Sync shows
`Nothing waiting` while such text still waits. That line counts only
changes for the sync server. Look in each place, on the **phone**:

1. Hold the app's icon and tap **App info**, then **Force stop**. Open
   the app again. It sends Journal lines and taps on reminders that
   waited. It also opens a sheet you had open.
2. Save what shows. Retry or copy each message that says your text is
   not saved.
3. Repeat steps 1 and 2 until the app opens with no sheet and no
   message.
4. Open Add in Lists, in the Planner and in the Inbox. Send the text in
   each one, or empty the field. Open Add again until it shows no text.
5. **Open each task and Inbox note you typed in lately.** Text can wait
   there, and the row shows no sign of it. This happens when Android
   closed the app while you typed, and a reminder opened it next. Save
   the text if you find some.
6. Open the Journal and check that your last lines are in Obsidian too.

### Before the uninstall

1. **Any device of yours.** Find the address of the sync server and the
   token where you keep them. The app shows the token as dots, and you
   cannot copy it from there.
2. **A computer.** Download the new APK from this repo's GitHub releases
   page. [Check it](#check-an-apk-yourself).
3. **Phone.** Download the same APK from the same page.
4. **Phone.** Do the steps of the section above.
5. **Phone.** Open Settings and go to Sync. Tap **Sync now** with the
   tailnet on. You see these:

   - Last sync: `Just now`
   - Not sent yet: `Nothing waiting`
   - Last error: `None`
   - no list with the title Held back

   If Held back shows, settle each line first. Retry sends it again.
   Drop gives up this phone's change. If the Server field is empty, this
   phone does not sync, so go on.
6. **Phone.** Take a screenshot of each part of Settings.
7. **Phone.** Open Obsidian and let LiveSync finish. The notes stay on
   the phone. This gives you a second copy.

### The reinstall

Every step here is on the **phone**.

1. Hold the app's icon and tap **Uninstall**, then **OK**. Do not choose
   to keep the app's data, if Android asks.
2. Open the downloaded APK and tap **Install**. Android may ask you to
   allow installs from that app. You see `App installed`.
3. Open the app and tap **Connect your vault folder**. Choose
   `Documents`, then `obsidian-vault`. Tap **Use this folder**, then
   **Allow**. Your tasks show.
4. The app asks to send notifications. Tap **Allow**.
5. Open Settings and go to Sync. Type the server and the token, and tap
   **Save**. Last sync says `Just now`.
6. Under Alerts, open **Alarms and reminders** and **Alerts past Do Not
   Disturb**. Each one that is on says `Granted`.
7. Set the other settings again from your screenshots.

The app plans its reminders again in step 3. No reminder rings between
the uninstall and that step.

If a phone refuses a **later** release, stop. The APK may be a fake. Do
not uninstall the app before you checked the APK.

## If you lose something

| Lost | What you do |
| --- | --- |
| The server's copy of the password | store it again from the password manager |
| The server's key file | copy it back from a stick, then run `chmod 600` on it and the check |
| One backup | make it again from the other copy, and test it |
| Every copy of the key, or every copy of the password | make a new key, and reinstall on every phone |

In the last case no one can make another update for the phones. Android
offers no way around it. Move the old key file out of the folder, and
delete `signing/` from git. Then start this guide again from the top.

## If someone else gets the key

With the file alone they can only guess at the password. With both, they
can sign an update that your phone accepts. Stop installing updates.
Then make a new key, as if you lost the old one.

## Check an APK yourself

`signing/release-certificate.sha256` holds the fingerprint. Each GitHub
release shows it too, under Signature. On a computer with this repo and
the build tools, run:

```bash
scripts/release-signing.sh verify <apk>
```

You see `signed by` with the fingerprint. Compare it with your paper.
Any other answer means: do not install it.

## If a script refuses

**`signing/ is half written`.** A file went missing. If you committed
`signing/`, run `git checkout -- signing`. Never adopt again. If no one
committed it, no release used it. Delete the folder and run `adopt`
again.

**`adopt` stopped halfway.** Run it again. It moves `signing/` in place
at the end, so a stop leaves no folder.

**`apksigner` is not the one whose checksums `signing/` holds.** If you
did not move to other build tools, do not release. Find out what changed
the file. If you did, run `scripts/release-signing.sh record-tools` and
commit the change.

**Other users can reach the key file.** Run `chmod 600` on it.

## What ran, and what did not

An API 35 emulator ran the reinstall with throwaway keys, from the
published 1.5.2. These have no run:

- the steps on a real phone, and any Android version but 15
- a USB stick on the build server
