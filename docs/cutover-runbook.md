# Tasks cutover runbook

Live run: move tasks, lists, deeds, quests and series from markdown notes
to the SQLite copy on athena. Run the steps in order on athena as
`monkey`, unless a step names the desktop. None needs sudo.

A rehearsal on 2026-12-16 ran the server, phone and web steps. It used
scratch data, a scratch server and an emulator. It ran the import, the
first export and the web export. It ran the 1.5.0 to 1.6.0 upgrade,
sync, a ring's Done and the web sync. It did not run the LiveSync or
Obsidian steps, the tailscale serve page, the release script or the
role run. Those steps carry no rehearsal time and no rehearsal evidence.

Times in this runbook are from that rehearsal. The scratch copy was
`~/vault/main` on that date. The import found 418 notes, 107
tasks and 1 list, with 0 failed. The live count can differ if the vault
changed. Judge by `failed` and `edited`, never by an exact total.

## Before the run

The athena server and the app PRs are in. The operator does the rest.

1. Check athena runs schema 0.11.0. Prep deployed it to athena.

   ```sh
   docker exec tasks-server node -e \
     "console.log(require('/app/node_modules/@mzt-tang-athena/schemas/package.json').version)"
   ```

   Check the output reads `0.11.0`. Rehearsal: under 1 s.

2. Merge the prep PRs into `epic/20261214-tasks-on-the-db`. They
   include the release-smoke-on-the-db fix, which step 4 needs.
   Merge the epic into `main` with a merge commit.

3. Cut the release PR on `main`, as 1.5 did. Create and claim
   `tickets/doing/<date>-release-1-6.md`. Date the 1.6.0 section with
   the run date. Land both through a PR and merge it. Pull `main` and
   run `scripts/gate.sh full` on that head.

   Check: the 1.6.0 heading has a date. The receipt is for that head.

4. Cut the release on `main`. The script runs the emulator smoke and
   publishes the tag and APK.

   ```sh
   scripts/release.sh 1.6.0
   ```

   Check: it ends with `1.6.0 is live at v1.6.0`. The receipt must pass
   for the head. Stop on a failed smoke or download check.

5. Build and copy the web build. The server serves it over https on the
   tailnet. Rehearsal: 55 s for the export.

   ```sh
   cd ~/code/monkey-tasks/main/app
   npx expo export --platform web --output-dir dist
   rsync -a --delete dist/ ~/services/tasks-server/web/
   ```

6. Turn on the https page. Run this once. Only one serve entry changes.

   ```sh
   tailscale serve --bg --https=8792 http://100.124.248.125:8790
   ```

   Check: load `https://athena.tail41a2d1.ts.net:8792/` in a browser.
   The page must load. Plain http on the tailnet address is not secure.

7. Connect the phone to adb on athena. Every adb block in this runbook
   runs on athena. `adb` is not on the PATH there, so each block sets
   it. Plug the phone into athena by USB. Or pair Wireless debugging
   with `adb pair` and `adb connect`.

   ```sh
   PATH="$HOME/Android/Sdk/platform-tools:$PATH"
   adb devices
   ```

   Check: the phone shows as `device`, not `unauthorized`.

## 1. Freeze the vault and turn LiveSync off

Turn LiveSync off on both devices first, then on athena. No device edit
can then reach the vault behind the import.

1. Stop editing task notes on the phone and the desktop. Wait one
   minute, so LiveSync sends the last edits and pulls the rest.
2. On the desktop, open Obsidian Settings, then Community plugins. Turn
   off Self-hosted LiveSync. Now write down the clock time. This is the
   freeze time. A pull during the wait cannot postdate it.
3. On the phone, turn off Self-hosted LiveSync the same way. Close
   Obsidian and the app.
4. Mark the freeze on the phone. Run this on athena:

   ```sh
   PATH="$HOME/Android/Sdk/platform-tools:$PATH"
   adb shell touch /sdcard/Documents/cutover-freeze-mark
   ```

   The mark sits outside the vault. LiveSync is already off, so no pull
   can postdate it. The return check compares notes to it.
5. Ask other vault writers to stop until the run ends.
6. On athena, stop the vault commit timer and LiveSync.

   ```sh
   systemctl --user stop vault-git-push.timer vault-git-push.service
   systemctl --user stop livesync-cli.service livesync-hc.service
   ```

   Check: `systemctl --user is-active` reads `inactive` for all three
   units `vault-git-push.timer`, `livesync-cli.service` and
   `livesync-hc.service`.

7. Commit the vault only when dirty. Then record its SHA.

   ```sh
   cd ~/vault/main
   if [ -n "$(git status --porcelain)" ]; then
     git add -A
     git commit -m "vault: snapshot before the tasks cutover"
   fi
   git status --porcelain
   git rev-parse HEAD
   ```

   Check: the status prints nothing. Record the SHA it prints. Rollback
   restores `Tasks/` and `Deeds/` from that SHA.

8. Record the note count in each folder.

   ```sh
   cd ~/vault/main
   for d in Tasks Tasks/Lists Deeds; do
     echo "$d $(find "$d" -maxdepth 1 -type f -name '*.md' | wc -l)"
   done
   ```

   Record the three counts and their sum. Rehearsal: `Tasks 46`,
   `Tasks/Lists 1`, `Deeds 61`, sum 108.

Check: nobody writes `Tasks/`, `Tasks/Lists/` or `Deeds/` from now on.
The import is safe to repeat. LiveSync is off on athena, the desktop and
the phone. A device edit stays on that device. The return check catches
it before that device's LiveSync comes back.

## 2. Import the live vault

Run on athena. The vault mounts read only. Rehearsal: under 1 s.

```sh
cd ~/code/athena-infra/main
scripts/tasks-server-import.sh ~/vault/main
```

Check the JSON output:

- `failed` is an empty list. Stop if it lists a note.
- `created` is `tasks` plus `lists`.
- Rehearsal: `notes` 418, `tasks` 107, `lists` 1, `created` 108,
  `ignored` 310, `failed` 0.

## 3. First export with --adopt

This is the first write to the vault. Rehearsal: under 1 s.

```sh
tasks="docker compose -f $HOME/services/tasks-server/compose.yaml"
$tasks run --rm --no-deps -v "$HOME/vault/main:/vault" server \
  node src/cli.mjs export --to /vault --adopt
```

Check the JSON output:

- `edited` is an empty list. Stop if it names a note.
- `removed` is an empty list.
- `missingLinks` is 0.
- `notes` matches the sum from step 1.
- Rehearsal: `notes` 108, `written` 108, `edited` 0.

Check every note is now a copy:

```sh
grep -rl '^generated:' ~/vault/main/Tasks ~/vault/main/Deeds | wc -l
```

Check: it matches `notes`. Rehearsal: 108.

Start LiveSync on athena. Start both units. A plain start of cli leaves
hc stopped.

```sh
systemctl --user start livesync-cli.service livesync-hc.service
```

Check: `systemctl --user is-active` reads `active` for both units.
Wait one minute, so athena sends the copy to CouchDB.

Bring the desktop's LiveSync back. Follow
[Bring the desktop back](#bring-the-desktop-back).

Check on the desktop: Obsidian shows the copy under `Tasks/`,
`Tasks/Lists/` and `Deeds/`. The file count matches `notes`, with the
same names as before. The export rewrote each note in place. The
rehearsal's scratch export wrote 108.

## 4. Turn on the export job

Ask the operator to add a Healthchecks check `tasks-export`. Give it
a 10 minute period. The export job pings it on each run.

Ask the operator to edit `~/services/tasks-server/.env` themselves.
Never print the file. Add these two lines:

```sh
TASKS_EXPORT=on
TASKS_EXPORT_HOST_DIR=/home/monkey/vault/main
```

Run the tasks server role from `~/code/athena-infra/main`. That tree
ships schemas 0.11.0. It picks up the new `.env`.

```sh
cd ~/code/athena-infra/main
ansible athena -m include_role -a name=tasks-server
```

Check the container runs schemas 0.11.0 after the role run:

```sh
docker exec tasks-server node -e \
  "console.log(require('/app/node_modules/@mzt-tang-athena/schemas/package.json').version)"
```

Check: the output reads `0.11.0`.

Check the copy files match the export job:

```sh
cd ~/vault/main
for d in Tasks Tasks/Lists Deeds; do
  echo "$d $(find "$d" -maxdepth 1 -type f -name '*.md' | wc -l)"
done
find Tasks Deeds -type f -name '*.md' | wc -l
```

Check:

- The role ends with `tasks server baseline OK`.
- `docker exec tasks-server printenv TASKS_EXPORT` reads `on`.
  If it reads nothing, run
  `docker compose -f ~/services/tasks-server/compose.yaml up -d`.
  Then check again.
- The log shows an export job line:
  `docker logs --since 5m tasks-server | grep export`.
- No `export-edited` line appears. The job saw no hand edit.
- Each folder count matches its count from step 1.
  Rehearsal: `Tasks 46`, `Tasks/Lists 1`, `Deeds 61`.
- The last line matches `notes` in the export job line.
  Rehearsal: 108.
- The Healthchecks `tasks-export` check reads Up.
- Obsidian on the desktop still shows the copy.

## 5. Set up the phone

Ask the operator to read the token on athena. Never send it through
chat or an agent. The command prints it to the operator's screen only.

```sh
grep '^TASKS_TOKEN=' ~/services/tasks-server/.env | cut -d= -f2-
```

1. Install the 1.6.0 release APK on the phone. Use the GitHub release
   `v1.6.0`, or the archive APK by adb on athena:

   ```sh
   PATH="$HOME/Android/Sdk/platform-tools:$PATH"
   adb install -r ~/code/monkey-tasks/archive/release-1.6.0/monkey-tasks-1.6.0.apk
   ```

   Rehearsal: 1 s by adb; allow about 1 minute by hand.
2. Open the app. The first launch clears old alarm state.
   Check: the list is empty and the app stays open. No old ring fires.
   The first launch cancels every ring, then plans from rows.
   Rehearsal: cleared inside 12 s, 3 old rings gone and 3 old files gone.
3. Open Settings from the list menu, or by swiping down on Add.
4. Set Server. Use the tailnet URL. Either works:
   - `http://100.124.248.125:8790`
   - `https://athena.tail41a2d1.ts.net:8792`
5. Paste that token into Token.
6. Tap Save under Token.
   Check: `Last sync` reads `Just now`, `Not sent yet` reads
   `Nothing waiting`, and `Last error` reads `None`.
   Rehearsal: 60 s for typing and the pull.
7. Turn on Board under Built-in lists in Settings. Board starts off.
   Only that tab shows deeds.
8. Return to Lists. The tabs read Today, Main, Board, then Focus.
   Check a known task on Main or Focus, and a known deed on Board.
   Check: the phone holds the full import. Rehearsal: 107 tasks and
   1 list, the same rows as the server.

## 6. Check a reminder and Done

1. Add a reminder on the phone for 2 minutes ahead, or use one that is
   due soon. Give it a due time and a reminder in the task editor.
2. Lock the phone. Wait for the ring. Rehearsal: 150 s to the ring.
3. Press Done on the notification without opening the app.
4. Open the app. Completed starts folded, so tap its header. The task
   shows there as done.
   Rehearsal: 17 s from the press to the completed row on athena.
   A ring after the update carries the row id, not a note path.
   Check: the server row has `completed` set. Within about 5 minutes,
   the export job rewrites the task's copy note with `completed`.
   Obsidian then shows that line in the note.

## 7. Check the desktop web build

1. Open `https://athena.tail41a2d1.ts.net:8792/` in a browser.
   The page needs https or localhost. A tailnet http address fails.
2. Open Settings. Set Server to the page address and paste the token.
   Tap Save under Token.
   Check: `Last sync` reads `Just now` and `Last error` reads `None`.
   Rehearsal: 3 s to sync. The pull came in pages of 500 changes.
   The pull covered all 108 imported rows.
3. Turn on Board under Built-in lists in Settings. Board starts off
   on the web build too. Today list starts on, as on the phone.
4. Return to Lists. The page shows the same tabs and rows as the
   phone. Check the known deed on Board.
5. Tick a task on the page. Wait 3 seconds. A push runs 2 s after the
   edit. Check the server sees it done.
6. The phone pulls only when it opens or comes to the front. Reopen
   the app, or bring it to the front. Check the phone shows it done.
   Rehearsal: the web tick reached the server, then the phone.
7. Tick a different task on the phone. Reload the page or bring it
   forward. Check the page shows it done.
   Rehearsal: 2.5 s for the reload pull; the phone's Done arrived.

## 8. Final checks

Bring the phone's LiveSync back. Follow
[Bring the phone back](#bring-the-phone-back).
The 1.6.0 app never writes task notes, so only Obsidian edits count.

- The 1.6.0 release download check passed.
- The phone runs 1.6.0 and passed the checks in steps 5 to 7.
- The log has no `export-edited` line.
- Obsidian on the desktop and the phone shows the read-only copy.
- `Tasks/`, `Tasks/Lists/` and `Deeds/` hold exported notes.
- A reminder rings with buttons, and Done writes the row.
- The phone and the web page show the same rows.
- A web edit reaches the server within about 3 seconds.
- The phone shows it within about 10 seconds of a reopen.
  Rehearsal: 8 s.
- A phone edit shows on the page after a reload.

Restart the hourly vault commit timer, so it commits the copy.

```sh
systemctl --user start vault-git-push.timer
```

Check: `systemctl --user is-active vault-git-push.timer` reads
`active`.

## Bring a device's LiveSync back

A device keeps its frozen notes while its LiveSync is off. On restart,
Obsidian scans those files before it pulls. A note changed since the
freeze becomes a new version with no conflict check. It can beat the
copy, and a conflict setting can drop a version. Check the device
first. Run only the part for the device you bring back.

If a check names a note, fix it while LiveSync is still off. `<path>`
is the note's path in the vault, such as `Tasks/<name>.md`. The frozen
text lives in git on athena, at the SHA from step 1.

- Save the device's note outside the vault, to redo the change later.
- Put back the frozen text, or restore a note the device lost.
- A note git does not hold is new since the freeze. Delete it.
- Make each saved change again in the app once it syncs.

The device then holds only frozen text. LiveSync then sees no local
change and makes no conflict.

### Bring the desktop back

Check the desktop in its file manager. Open the vault folder. Sort
`Tasks`, `Tasks/Lists` and `Deeds` by date modified.

Check: no desktop note is newer than the freeze time. Each folder holds
its count from step 1.

To fix a note, open a terminal on the desktop. It reaches athena by
ssh. Fill in the SHA and the path. This fetches the frozen text to
`~/frozen.md`.

```sh
(
  pre_sha='<sha from step 1>'
  p='<path>'
  ssh monkey@athena "cd ~/vault/main &&
    git rev-parse -q --verify '$pre_sha^{commit}' >/dev/null || exit 3
    git cat-file -e '$pre_sha:$p' 2>/dev/null || exit 4
    git show '$pre_sha:$p'" > ~/frozen.md
  case $? in
    0) [ -s ~/frozen.md ] && echo "FETCHED $p" || echo "STOP: empty text" ;;
    4) echo "NEW since the freeze: $p" ;;
    *) echo "STOP: check pre_sha and ssh" ;;
  esac
)
```

On `FETCHED <path>`, copy the desktop note outside the vault. Then copy
`~/frozen.md` over the note in the vault folder. On `STOP`, leave the
note as is and fix the cause. On `NEW since the freeze`, copy the note
outside the vault, then delete it from the vault folder.

Turn LiveSync on for the desktop. Open Obsidian Settings, then
Community plugins. Turn on Self-hosted LiveSync. Keep Obsidian open and
wait one minute.

Check: open a known task note in Obsidian on the desktop. Its
`generated` line matches athena's note. Athena prints it with
`grep '^generated:' ~/vault/main/Tasks/<name>.md`. No line on athena
means none on the desktop.

### Bring the phone back

Check the phone with adb on athena:

```sh
PATH="$HOME/Android/Sdk/platform-tools:$PATH"
v=/sdcard/Documents/obsidian-vault
adb shell find "$v/Tasks" "$v/Deeds" -name "'*.md'" \
  -newer /sdcard/Documents/cutover-freeze-mark
adb shell find "$v/Tasks" "$v/Deeds" -name "'*.md'" | wc -l
```

Check: the first prints nothing. The second matches the sum from step 1.

To fix a note, run this on athena. Fill in the SHA and the path. It
saves the phone's note, then puts back the frozen text and checks it.

```sh
(
  PATH="$HOME/Android/Sdk/platform-tools:$PATH"
  v=/sdcard/Documents/obsidian-vault
  pre_sha='<sha from step 1>'
  p='<path>'
  git -C ~/vault/main rev-parse -q --verify "$pre_sha^{commit}" >/dev/null \
    || { echo "STOP: pre_sha is not a commit"; exit 1; }
  mkdir -p ~/cutover-phone-edits
  adb pull "$v/$p" ~/cutover-phone-edits/
  if ! git -C ~/vault/main cat-file -e "$pre_sha:$p" 2>/dev/null; then
    echo "NEW since the freeze: $p"
    exit 0
  fi
  git -C ~/vault/main show "$pre_sha:$p" > /tmp/frozen.md \
    || { echo "STOP: git show failed"; exit 1; }
  [ -s /tmp/frozen.md ] || { echo "STOP: frozen text is empty"; exit 1; }
  adb push /tmp/frozen.md "$v/$p"
  adb shell cat "'$v/$p'" | diff - /tmp/frozen.md && echo "RESTORED $p"
)
```

Check: it ends with `RESTORED <path>`. On `STOP`, fix the cause and run
it again. Nothing reached the phone.

On `NEW since the freeze`, the block saved the note in
`~/cutover-phone-edits`. Delete it on the phone, then run the find check
again:

```sh
~/Android/Sdk/platform-tools/adb shell rm "'/sdcard/Documents/obsidian-vault/<path>'"
```

Turn LiveSync on for the phone. Open Obsidian Settings, then Community
plugins. Turn on Self-hosted LiveSync. Keep Obsidian open and wait one
minute.

Check: open a known task note in Obsidian on the phone. Its `generated`
line matches athena's note. Athena prints it with
`grep '^generated:' ~/vault/main/Tasks/<name>.md`. No line on athena
means none on the phone.

## Rehearsal timings

All scratch: a server on 127.0.0.1:18791 and an emulator on port 5582.
The phone had 1.5.0 installed and then upgraded to the 1.6.0 APK.

| Step | Rehearsal time |
|---|---|
| Import the vault copy | under 1 s |
| First export with --adopt | under 1 s |
| Build the web export | 55 s |
| Install 1.5.0 on the emulator | 5 s |
| First launch and old rings scheduled | 20 s |
| Press Done on a ring, success and failure | 22 s and 16 s |
| Upgrade install to 1.6.0 | 1 s |
| First 1.6.0 launch clears old state | under 12 s |
| Settings, token, save and first pull | 60 s |
| Phone reopen and pull | 8 s |
| Press Done on a row-id ring and push | 17 s |
| Web settings and full pull | 3 s to sync |
| Web tick to the server | about 3 s |
| Reload pull after a phone edit | under 3 s |

Operator time on the live run is about 20 minutes in total:

- Athena steps: about 3 minutes, import to role run.
- Phone steps: about 6 minutes, install to Settings.
- Desktop steps: about 2 minutes.
- LiveSync off and back on: about 5 minutes, waits included.
- Waits: up to 3 minutes for one reminder to ring.

## Rollback

Do these in order. Keep the phones off the tailnet while you restore.
Stop the vault commit timer and LiveSync units before the restore:

```sh
systemctl --user stop vault-git-push.timer vault-git-push.service
systemctl --user stop livesync-cli.service livesync-hc.service
```

1. Turn the export off and reset the server database. Ask the operator
   to edit `.env` and set `TASKS_EXPORT=off`. Run the role from
   `~/code/athena-infra/main`:

   ```sh
   cd ~/code/athena-infra/main
   ansible athena -m include_role -a name=tasks-server
   ```

   Check the container runs schemas 0.11.0 after the role run:

   ```sh
   docker exec tasks-server node -e \
     "console.log(require('/app/node_modules/@mzt-tang-athena/schemas/package.json').version)"
   ```

   Check: the output reads `0.11.0`. Then reset the database:

   ```sh
   tasks="docker compose -f $HOME/services/tasks-server/compose.yaml"
   $tasks stop
   cd ~/services/tasks-server/data
   mv tasks.db "tasks.db.rolled-back-$(date +%s)"
   mv tasks.db-wal "tasks.db-wal.rolled-back-$(date +%s)" 2>/dev/null || true
   mv tasks.db-shm "tasks.db-shm.rolled-back-$(date +%s)" 2>/dev/null || true
   mv backups "backups.rolled-back-$(date +%s)" 2>/dev/null || true
   $tasks start
   ```

   Check: `curl -fsS http://100.124.248.125:8790/healthz` reads
   `{"ok":true}`. The database is new and empty. Old backups remain on
   disk under `backups.rolled-back-*`.

2. Restore the vault folders from the pre-cutover SHA. This brings back
   the old task notes. Use the SHA recorded in step 1 before the import.

   ```sh
   cd ~/vault/main
   pre_sha=<sha from step 1>
   git fetch origin
   git log --oneline "$pre_sha"..HEAD
   git log --oneline "$pre_sha"..origin/main
   ```

   If origin has a snapshot this clone lacks, run `git pull --ff-only`.
   Then restore the folders:

   ```sh
   (
     cd ~/vault/main || exit 1
     pre_sha='<sha from step 1>'
     git rev-parse -q --verify "$pre_sha^{commit}" >/dev/null \
       || { echo "STOP: pre_sha is not a commit"; exit 1; }
     git restore --source="$pre_sha" --staged --worktree -- Tasks Tasks/Lists Deeds \
       || { echo "STOP: restore failed"; exit 1; }
     git clean -fd -- Tasks Tasks/Lists Deeds
     git status --short Tasks Tasks/Lists Deeds
   )
   ```

   The status shows no change when both logs are empty. If a log lists
   a snapshot, the timer committed the export or pushed it to origin.
   Then commit the restore and push it after that snapshot. Do not
   force-push. The commit runs only when the status lists a change:

   ```sh
   cd ~/vault/main
   if [ -n "$(git status --porcelain -- Tasks Deeds)" ]; then
     git commit -m "rollback: restore task notes before the cutover"
     git push origin HEAD
   fi
   git status --short Tasks Deeds
   grep -rl '^generated:' Tasks Deeds | wc -l
   ```

   Check: the status prints nothing. The grep count reads 0, so no copy
   remains.

3. Start LiveSync on athena, so the old notes reach CouchDB.

   ```sh
   systemctl --user start livesync-cli.service livesync-hc.service
   ```

   Check: `systemctl --user is-active` reads `active` for both units.
   Wait one minute.

4. If the desktop's LiveSync is still off, follow
   [Bring the desktop back](#bring-the-desktop-back).

   Check: Obsidian on the desktop shows the old notes again. A known
   task note has no `generated` line.

5. Put the phone back on the tailnet. If its LiveSync is still off,
   follow [Bring the phone back](#bring-the-phone-back).
   Open Obsidian on the phone and wait one minute.

   Check: a known task note on the phone has no `generated` line. The
   phone now holds the old notes, whichever copy it held before.

6. Remove 1.6.0 from the phone, then install 1.5.0 by adb on athena.
   1.6.0 keeps its rows in a SQLite file in the app data. It keeps the
   server and token in Android secure storage, under the app's
   Keystore key. A plain downgrade keeps both. A later return to 1.6.0
   would then push stale rows to the new server. The uninstall deletes
   the app data and the Keystore key. The vault notes sit outside it.

   ```sh
   PATH="$HOME/Android/Sdk/platform-tools:$PATH"
   adb uninstall dev.monkey.monkeytasks
   adb shell pm path dev.monkey.monkeytasks
   adb install ~/code/monkey-tasks/archive/release-1.5.0/monkey-tasks-1.5.0.apk
   ```

   Check: `pm path` prints nothing and `install` reads `Success`.
   `uninstall` reads `Success`, or a failure if no app is there.
   Open the app. Tap Connect your vault folder and pick
   `Documents/obsidian-vault`. Tap Use this folder, then Allow.
   Grant notifications, exact alarms and Do Not Disturb access again.
   The uninstall reset them. The app shows the old vault notes and
   schedules rings from them.

7. Turn the web page off, if the run got that far.

   ```sh
   tailscale serve --https=8792 off
   ```

8. Check: the phone reads and writes its old notes. Athena no longer
   holds the imported rows. Nothing else writes `Tasks/` or `Deeds/`.
   Start the vault commit timer again after the check.

   ```sh
   systemctl --user start vault-git-push.timer
   ```
