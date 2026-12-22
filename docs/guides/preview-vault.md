# Seed and drive the preview's vault

This guide changes the sample notes the browser preview runs on, and
drives that vault from a test.

## The memory vault

Every file call goes through one `VaultAdapter` port in `src/lib/vault`
(ADR 0037). Android uses the SAF adapter. The browser preview, the
component tests and Playwright use the memory adapter.

The preview seeds the memory adapter from the sample notes in
`src/lib/vault/sample/<seed>/`. The note dates count from 2026-10-26.
The preview moves every frontmatter date forward by the days since
then. That keeps every group on the list full.

| Seed | Holds |
|---|---|
| `default` | 17 tasks and 8 list notes in the old folders. A task and a list note in `Dock/`. One journal day and two references. `vault:check` finds nothing. |
| `repair` | `Broken note.md`, `Descale the kettle.md` and `Lists/Garden.md`, for the repair block. |
| `inbox` | Seven `Inbox/` notes with the name shapes the cards must read. |
| `deeds` | A plain task, a deed with a status and a deed without one, for the deed journey. |
| `board` | Two tasks and six deeds in the old folders, and a deed in `Dock/`, for the Board. |
| `quests` | Five quests in `Dock/`. |
| `evergreens` | Three evergreens in `Dock/`. |
| `legacy` | A task and a deed in the old folders. |

With no `?vault=` in the page address, the preview loads `default`,
then `repair`, then `inbox`. `?vault=deeds` loads the deed seed alone.

## Change a sample note

Metro cannot import a `.md` file, so the notes reach the app through
the generated `sample/index.ts`. After a change to a sample note, run
this from `app`:

```bash
npm run sample:build
```

A test fails when `index.ts` is out of date with the notes.

## Test hooks

A dev build has the vault test hooks. A build made with
`EXPO_PUBLIC_VAULT_TEST_HOOKS=1` has them too, and `npm run web:export`
sets that flag. A release APK has neither. A build without hooks
ignores the page query, and `globalThis.__vault` stays undefined.

| Page query | Effect |
|---|---|
| `?vault=<seed>` | Load these seeds, as a comma list. `?vault=` loads an empty vault. |
| `?latency=<ms>` | Delay every vault call. |
| `?fail=<call>:<file name>` | Fail the next call of this kind on this file. The calls are `list`, `findFolder`, `makeFolder`, `read`, `write`, `create` and `remove`. |

`globalThis.__vault` reaches the same vault from a test:

| Member | Effect |
|---|---|
| `files()` | Every file, by path: `"Tasks/Call Mum.md"` to its text. |
| `read(path)` | The text of one file, or null. |
| `write(path, text)` | Write a file and its folders, as another app would. |
| `reset(seed)` | Replace every file with a seed name, a comma list of seeds, or a map of files. |
| `setLatency(ms)` | Delay every later call. |
| `failNext(call, name)` | Fail the next call of this kind on the file with this name. |
