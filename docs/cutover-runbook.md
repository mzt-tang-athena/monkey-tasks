# Tasks cutover runbook

Live run: move tasks, lists, deeds, quests and series from markdown notes
to the SQLite copy on athena. Run the steps in order on athena as
`monkey`. None needs sudo. The rehearsal ran every step on scratch data
and a scratch server. The times below come from that rehearsal.

Times in this runbook are from the rehearsal of 2026-12-16. The scratch
copy was `~/vault/main` on that date. The import found 418 notes, 107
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

2. Merge the prep PRs into `epic/20261214-tasks-on-the-db`. Merge the
   epic into `main` with a merge commit.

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

## 1. Freeze the vault and stop the phone

- On the phone, close the app and Obsidian. LiveSync off.
- On the desktop, stop editing task notes in Obsidian.
  Keep LiveSync on, so the copy reaches Obsidian.
- Ask other vault writers to stop until the run ends.
- On athena, stop the vault commit timer and LiveSync.

  ```sh
  systemctl --user stop vault-git-push.timer vault-git-push.service
  systemctl --user stop livesync-cli.service livesync-hc.service
  ```

  Check: `systemctl --user is-active` reads `inactive` for all three
  units `vault-git-push.timer`, `livesync-cli.service` and
  `livesync-hc.service`.

- Check the vault is clean and record its SHA.

  ```sh
  cd ~/vault/main
  git status --short Tasks Tasks/Lists Deeds
  git rev-parse HEAD
  ```

  Record the SHA it prints. Commit any note the status lists first.
  Rollback restores these folders from that SHA.

Check: nobody writes `Tasks/`, `Tasks/Lists/` or `Deeds/` from now on.
The import is safe to repeat. A phone write after the import misses the
import. That write stays a note and the export replaces it later.
The phone's LiveSync stays off, so it cannot push old notes over the
adopted copies. Athena's LiveSync is off, so the vault stays frozen.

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
- Rehearsal: `notes` 108, `written` 108, `edited` 0.

Start LiveSync on athena, so the copy reaches desktop Obsidian. Start
both units. A plain start of cli leaves hc stopped.

```sh
systemctl --user start livesync-cli.service livesync-hc.service
```

Check: `systemctl --user is-active` reads `active` for both units.

Check on the desktop: Obsidian shows the copy under `Tasks/`,
`Tasks/Lists/` and `Deeds/`. Rehearsal: 108 files, same names as the
notes. The export rewrote all 108 notes in place.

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
find ~/vault/main/Tasks ~/vault/main/Tasks/Lists ~/vault/main/Deeds \
  -type f | wc -l
```

Check:

- The role ends with `tasks server baseline OK`.
- `docker exec tasks-server printenv TASKS_EXPORT` reads `on`.
  If it reads nothing, run `$tasks up -d` and check again.
- The log shows an export job line:
  `docker logs --since 5m tasks-server | grep export`.
- No `export-edited` line appears. The job saw no hand edit.
- The find count matches `notes` in the export job line.
- `ls ~/vault/main/Deeds | wc -l` matches the deed notes.
- `ls ~/vault/main/Tasks/Lists | wc -l` reads 1.
- The Healthchecks `tasks-export` check reads Up.
- Obsidian on the desktop still shows the copy.

## 5. Set up the phone

Ask the operator to read the token on athena. Never send it through
chat or an agent. The command prints it to the operator's screen only.

```sh
grep '^TASKS_TOKEN=' ~/services/tasks-server/.env | cut -d= -f2-
```

1. Install the 1.6.0 release APK on the phone. Use the GitHub release
   `v1.6.0`, or `adb install -r` with the archive APK.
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
6. Tap Save sync settings.
   Check: Last sync reads `Just now`, unsent reads `Nothing waiting`,
   and error reads `None`. Rehearsal: 60 s for typing and the pull.
7. Return to Lists. Tabs show the imported rows on Main, the list and
   Board. Check a known task name from the vault.
   Check: the phone holds the full import. Rehearsal: 107 tasks and
   1 list, the same rows as the server.

## 6. Check a reminder and Done

1. Add a reminder on the phone for 2 minutes ahead, or use one that is
   due soon. Give it a due time and a reminder in the task editor.
2. Lock the phone. Wait for the ring. Rehearsal: 150 s to the ring.
3. Press Done on the notification without opening the app.
4. Open the app. The task shows Done under Completed.
   Rehearsal: 17 s from the press to the completed row on athena.
   A ring after the update carries the row id, not a note path.
   Check: the server row has `completed` set. The old note stays as is.

## 7. Check the desktop web build

1. Open `https://athena.tail41a2d1.ts.net:8792/` in a browser.
   The page needs https or localhost. A tailnet http address fails.
2. Open Settings. Set Server to the page address and paste the token.
   Tap Save sync settings.
   Check: Last sync reads `Just now` and error reads `None`.
   Rehearsal: 3 s to sync. The pull came in pages of 500 changes.
   The pull covered all 108 imported rows.
3. Return to Lists. The page shows the same rows as the phone.
4. Tick a task on the page. Wait 3 seconds, a push runs 2 s after the
   edit. Check the server and the phone see it done.
   Rehearsal: the web tick reached the server and the phone.
5. Tick a different task on the phone. Reload the page or bring it
   forward. Check the page shows it done.
   Rehearsal: 2.5 s for the reload pull; the phone's Done arrived.

## 8. Final checks

- The 1.6.0 release download check passed.
- The phone runs 1.6.0 and passed the checks in steps 5 to 7.
- The log has no `export-edited` line.
- Obsidian on the desktop shows the read-only copy.
- `Tasks/`, `Tasks/Lists/` and `Deeds/` hold exported notes.
- A reminder rings with buttons, and Done writes the row.
- The phone and the web page show the same rows.
- Each side reaches the other within about 5 seconds.

Restart the hourly vault commit timer, so it commits the copy.

```sh
systemctl --user start vault-git-push.timer
```

Check: `systemctl --user is-active vault-git-push.timer` reads
`active`. Turn LiveSync back on for the phone.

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
| Upgrade install with adb -d | 1 s |
| First 1.6.0 launch clears old state | under 12 s |
| Settings, token, save and first pull | 60 s |
| Phone reopen and pull | 8 s |
| Press Done on a row-id ring and push | 17 s |
| Web settings and full pull | 3 s to sync |
| Web tick to the server | about 3 s |
| Reload pull after a phone edit | under 3 s |

Operator time on the live run is about 15 minutes in total:

- Athena steps: about 3 minutes, import to role run.
- Phone steps: about 6 minutes, install to Settings.
- Desktop steps: about 2 minutes.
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
   git restore --source="$pre_sha" --staged --worktree -- Tasks Tasks/Lists Deeds
   git clean -fd -- Tasks Tasks/Lists Deeds
   git status --short Tasks Tasks/Lists Deeds
   ```

   Check: the status shows no change when both logs are empty. If a log
   lists a snapshot, the timer committed the export or pushed it to
   origin. Then commit the restore and push it after that snapshot.
   Do not force-push.

   ```sh
   git commit -m "rollback: restore task notes before the cutover"
   git push origin HEAD
   ```

   Check: `git status --short` shows no change under those folders.
   Obsidian on the desktop shows the old notes again.

3. Reinstall 1.5.0 on the phone. `-d` allows the version code drop.

   ```sh
   adb install -r -d ~/code/monkey-tasks/archive/release-1.5.0/monkey-tasks-1.5.0.apk
   ```

   Check: the app opens on the old vault notes and schedules rings from
   them. The 1.5.0 app ignores the SQLite file and the Sync section.
   Clear the Token field in Settings if a later build shows it.

4. Turn the web page off, if the run got that far.

   ```sh
   tailscale serve --https=8792 off
   ```

5. Check: the phone reads and writes its old notes. Athena no longer
   holds the imported rows. Nothing else writes `Tasks/` or `Deeds/`.
   Start the vault commit timer and LiveSync units again after the
   check.
