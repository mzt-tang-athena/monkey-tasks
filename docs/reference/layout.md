# Code layout

Where the app code lives, and the import rules that hold it in place.

## Folders

The app code in `app/src` follows the Bulletproof React layout
(ADR 0039).

| Folder | Holds |
|---|---|
| `app` | expo-router routes and the providers. A route re-exports one screen or composes features in a few lines. |
| `features/<name>` | The UI of one feature: `capture`, `command`, `diagnostics`, `gallery`, `inbox-notes`, `journal`, `lists`, `planner`, `settings`, `snooze`, `task-editor`. |
| `components` | Shared UI. `components/ui` holds the primitives. |
| `components/motion` | The motion surfaces (ADR 0046): `Pager`, `createDragSurface`, `Split`, `Landing`, `MotionScrollView` and the tick's `Celebration`. `ScrollEdge` is the hairline where content scrolls under a header. `TabUnderline` tracks a `Pager` through the `PageFollow` its screen creates. They own every gesture, worklet and thread crossing, so a feature passes data and plain functions. `internal/` is private to the folder. |
| `hooks` | Shared hooks. |
| `stores/tasks` | The task query and one mutation hook per write in `mutations/` (ADR 0037). The failure list, pure row updaters, selectors and the reminder sync. |
| `stores/journal` | The daily note query, the reference read and the edit mutation. It shares the vault scope and reads no task state. |
| `stores/inbox-notes` | The Inbox query and its create and save mutations. It shares the vault scope and reads no task state. |
| `stores/references` | The References folder's notes, read once for the editor, the picker and the viewer. |
| `lib` | App libraries with no feature knowledge. `vault` holds the adapter port, its SAF and memory adapters, and the sample notes. `journal` holds the note grammar, the line edit plan and the file I/O. `inbox-notes` holds the card model and the Inbox file I/O. `references` holds the task body's reference links and the picker's search. `unsaved` holds the queue of text that is not saved. `task-db` holds the task database driver, and `sync` the sync client. `react-query`, `recurrence`, `notifications` and `alerts` hold their own setup. `lib/motion` holds the motion tokens, the pure worklet math with its tests, and the clocks (`timing`, `spring`, `useProgress`). |
| `types` | Shared types, such as `TaskItem`. |
| `utils` | Pure helpers: dates, YAML, schema errors. |
| `theme` | Design tokens. |
| `testing` | Test setup and regression tests that cross layers. |

The app's own native modules live in `app/modules`: `alarm-access` and
`tick-feedback`. `app/metro.config.js` resolves each from its source
folder. A build that links `node_modules` from another checkout would
otherwise follow a symlink out of the project.

Inside a feature, `components/` holds its UI, `hooks/` its stateful
glue, `lib/` its pure helpers and `model.ts` its rules (ADR 0022).

## Imports

Imports follow four zones:

1. A feature imports no other feature.
2. A feature imports nothing from `app`.
3. The shared folders import no feature and nothing from `app`. The
   shared folders are `components`, `hooks`, `lib`, `stores`, `theme`,
   `types` and `utils`.
4. `lib`, `utils`, `types` and `theme` import nothing from
   `components`, `hooks` or `stores`.

An import that leaves its folder uses the `@/` alias. File and folder
names use kebab-case, except the route files under `app`. A module
imports the file it needs, not a barrel file. ESLint checks the zones
with `import/no-restricted-paths` and the names with
`eslint-plugin-check-file`.
