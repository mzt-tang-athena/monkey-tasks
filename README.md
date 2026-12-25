# monkey-tasks

Personal tasks, reminders, and calendar, built on the Obsidian vault. The
phone vault folder `Documents/obsidian-vault` is the store. The app is a
standalone Android app for one person who keeps tasks, a journal and
inbox notes in Obsidian. Its browser build is the desktop client and a
preview.

## Status

In daily use on one phone, at version 1.5.0. Tasks, lists and deeds
move into SQLite next. The [roadmap](docs/roadmap.md) has the themes.

## Quick start

1. Put a token that can read packages in your user `~/.npmrc` once per
   machine. The note schemas and the prose rules come from GitHub
   Packages. The
   [toolchain guide](docs/guides/toolchain.md#set-up-the-package-token)
   has the steps.
2. Install. In a fresh worktree, run `scripts/worktree-setup.sh`
   instead.

   ```bash
   npm ci
   cd app
   npm ci
   ```

3. Start the browser preview, or the Android build, from `app`:

   ```bash
   npm run web
   npm run android
   ```

The preview runs on a memory vault seeded from sample notes, so it
needs no phone. Notifications need a device. The
[run guide](docs/guides/run-the-app.md) has the details, and
[the phone guide](docs/guides/install-on-a-phone.md) puts an APK on a
phone.

## Develop

Agents read `AGENTS.md` first. Work starts as a ticket in `tickets/`.

Run these from the repo root:

```bash
make hooks               # the commit and push hooks, once per clone
(cd app && npm test)     # unit and component tests
(cd app && npm run e2e)  # Playwright on the web build
make lint                # shared checks, the docs check and the prose lint
scripts/gate.sh full     # make ci, with a receipt for the head commit
```

The Playwright suite needs its browser once:
`cd app && npx playwright install chromium`.

CI runs the web suite in two shards on every PR. The merge bar is the
local receipt plus CI's e2e-web green on the same head.
[The commit checks guide](docs/guides/commit-checks-and-the-gate.md)
covers the hooks and the gate.
[The toolchain guide](docs/guides/toolchain.md) covers the prose lint,
the template sync and the docs check.

## Docs

Start at [the docs index](docs/README.md). It links every guide and
reference page, the roadmap, the history and the decision record.
