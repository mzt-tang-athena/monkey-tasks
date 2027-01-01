# Make and keep the release key

One private key signs every release. Only the owner has it. A phone with
the app takes an update only when that key signed it. ADR
`20270102-a-private-key-signs-the-releases` has the reasons.

Agents never run these steps. They need the password, and no agent may
see it. Use a terminal you opened yourself, on the machine that builds
the releases.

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

3. In a checkout of this repo that has `app/node_modules`, make the two
   public files:

   ```bash
   scripts/release-signing.sh adopt ~/.config/monkey-tasks/release-key.p12
   ```

   You see `Password of the release key:`, then `wrote` with two paths,
   then `certificate` with 64 letters and digits. That is the
   fingerprint. Write it on the paper beside the password.

4. Back up the key and test both backups, as the next sections say. Do
   this before you commit anything.

5. Commit `signing/` and push it. Both files are public:

   ```bash
   git add signing
   git commit -m "feat: [Release] Name the release key"
   git push
   ```

Commit them before the first release with the new key, and never make
them twice. A second key needs its own plan, because phones follow the
first one.

## Back it up in two places

The key file is useless without the password, and the password is useless
without the file. Keep them apart.

| What | First copy | Second copy |
| --- | --- | --- |
| Key file | a USB stick at home | a USB stick in another building |
| Password | your own password manager | the paper, not beside a stick |

Copy the file to each stick:

```bash
cp ~/.config/monkey-tasks/release-key.p12 <stick>/
```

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
apksigner verify --min-sdk-version 28 --print-certs <apk>
```

The `certificate SHA-256 digest` line must match. A digest that starts
with `fac61745` is the public debug key. Every release up to 1.5.3 has
that one, and so does every test build.
