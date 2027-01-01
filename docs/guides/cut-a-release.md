# Cut a release

`CHANGELOG.md` lists what each release adds or changes, in plain words.
Each GitHub release repeats its section.

`scripts/release.sh <version>` runs the eight release steps in order.
Releases 1.0 to 1.2 ran them by hand. A local script beat release-it,
semantic-release and EAS. The app has no store listing and no npm
package. The smoke must pass before we publish
(ADR `20261121-one-script-runs-a-release`).

## Steps

1. Set `expo.version` in `app/app.json`.
2. Date the section for the version in `CHANGELOG.md`.
3. Land both through a pull request and merge it.
4. Pull main, run `scripts/gate.sh full` and wait for the receipt.
5. The owner runs `scripts/release.sh <version>` in a terminal.

The owner runs step 5 because the script asks for the password of the
release key. An agent can do the other steps and a `--dry-run`. It
cannot sign, and a run without a terminal stops before the build.
[Make and keep the release key](keep-the-release-key.md) has the key.

The script ships the tip of main. From the bump PR in step 1 to the tag,
merge nothing meant for the next version. On 2026-11-24 a 1.4 feature
merged early, and 1.3 had to take it.

## What the script checks

It refuses unless main is clean, checked out and level with
`origin/main`. The app version must match. The changelog section needs a
date for the release. A full gate receipt must also pass for HEAD. It
lists merged PRs since the last tag with no changelog line. It stops
when one changed app code a user can see.

It also refuses a missing key file, and one that other users can read.
`signing/` must hold the lineage, the fingerprint and the checksums of
`apksigner`, and all three must match. The lineage is the old key's
signed note that names the new key. It refuses when git has an order to
ignore changes to a file, because a clean tree then proves nothing.

A merged PR with no line can still pass. A later squash commit that
changes `CHANGELOG.md` can carry the trailer line `Changelog-for: #123`.
That covers PR 123. One commit may carry one trailer line per PR. The
commit must come after the PR's merge and after the last tag. A
trailer on a commit that leaves the changelog alone covers nothing.
A trailer has to reach main, so check that the squash body keeps it.

## What the script does

It then:

- tags the gated commit.
- builds for every CPU type.
- asks for the password and signs the APK with the release key.
- checks the signer, and keeps the signed APK in a folder of its own.
- copies the APK and its checksum to the archive.
- runs the release smoke on the emulator.
- cuts the notes from the tag's changelog, and adds the fingerprint.
- checks the signer and the checksum again, and pushes the tag.
- checks both once more, and makes the GitHub release.
- downloads it, and checks the checksum and the signer.

The password prompt comes after the build, so come back for it. Three
wrong passwords stop the run. A failing smoke stops it before the
release, and it exits non-zero.

If the APK changed before the push, the script publishes nothing and
deletes its local tag. If it changed during the push, the script makes
no release. It prints the command that deletes the pushed tag.

If the download check fails, the release is already live. The script
exits 1, names the mismatch, and prints what to do, in order. Hide the
release first, with `gh release edit --draft`. Delete it last. The
script does neither, and it keeps the downloaded files for you.

```bash
scripts/release.sh 1.5.0 --dry-run     # print every step, change nothing
scripts/release.sh 1.5.0 --no-publish  # rehearse the local steps
scripts/release.sh 1.5.0               # the real release
```

`--no-publish` signs too, so it also needs the owner. It makes the tag
only in this clone. It stops before the
push and the release, then deletes the tag. `RELEASE_ARCHIVE` moves the
output folder, which defaults to
`~/code/monkey-tasks/archive/release-<version>`.
