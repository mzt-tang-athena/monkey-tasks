# 0037. Writes are mutations behind a vault adapter

- **Status:** accepted
- **Date:** 2026-10-26

## Context

ADR 0017 made every write local first. The row changes in the same
frame as the tap, and the app writes the note behind it. ADR 0023 moved the
vault read into TanStack Query. It kept the write path by hand. That
path had a promise queue per note and a ref that mirrors the cache. It
had a counter that makes a read retry when a write overlaps it. It had
one error string for every action, and a context of actions.

An audit on 2026-10-26 reproduced a dozen write-path bugs with tests.
A capture made during a read vanishes. A third overlapping read lands
old text. An earlier write's result flickers over a later tap. The app
loses a read that lands just before a tap. A recurring double tap spawns a
second note. Every tap rebuilds every alarm, and two rebuilds can ring
one reminder twice. The next success wipes one failure's message.
Each comes from a rule the hand-made parts depend on: bump
the counter, read the ref, clear the string. A new write path has to
remember all three.

The browser preview has a second problem. It has no folder, so every
action has a mock branch that edits sample rows in memory. The preview
never runs the real write path, and the rebuild's Playwright suite
(ADR 0038) needs one.

## Decision

Every vault write is a TanStack `useMutation` hook, one per use case,
in `src/stores/tasks/mutations/`. They all share one scope,
`{ id: "vault" }`, so writes run one at a time in call order.

The hooks keep ADR 0017's rules:

- `onMutate` cancels a read in flight, then applies the same
  `applyPatch` the write runs. It builds on the cache, so a second tap
  builds on the first.
- A read waits until no vault write is pending. When the last write
  settles, it runs again any read a write cancelled. No other read
  follows a write.
- A failed write rolls back only the rows that still hold its change.
  We never restore a snapshot of the whole list.
- Alarms follow the task. A write syncs that task's alarms. A full
  rebuild runs only after a read from disk. All alarm work runs on one
  serial chain.

A row's id stays the same for the session. The read carries ids forward
by uri. A write queued behind a capture looks up the real uri when it
runs. Failures are the failed mutations, read with `useMutationState`.
Each one has its own label, dismiss and retry.

Every file call goes through a `VaultAdapter` port in
`src/lib/vault/`. Android uses the SAF adapter, which wraps today's
code. The web preview, component tests and Playwright use a memory
adapter. Its seed comes from `.md` sample notes. It takes injected latency
and failures, and exposes `globalThis.__vault` in dev and test builds
only. The store has no mock branch.

We considered three other paths and rejected them:

- **Keep the hand-made queue and fix each bug in place.** Each fix
  works, but the rules that caused the bugs stay. ADR 0023 rejected
  mutations because "the queue and the provisional row would still be
  ours". A mutation scope replaces the queue. Only the provisional id
  stays, and it shrinks to a lookup by id.
- **One scope per note.** Writes to different notes could run in
  parallel. `useMutation` fixes the scope per hook, so each call would
  need its own observer. A recurring tick, a reorder drop and a capture
  each touch more than one note. Per-note scopes would not order them.
  Rows are optimistic either way, so parallel writes buy little.
- **Keep the mock branches and add a store for the preview later.** Two
  write paths stay, and the preview keeps testing the wrong one.

## Consequences

The store loses the queue, the ref, the counter, the error string, the
actions context and the mock branches. A new use case is a new hook.
The preview and Playwright run the same write path as the phone.

One global scope means a slow write delays every later write, even to
another note. A cloud provider can take a second per write. The user
does not see the delay, because rows stay optimistic. A failure arrives
later, though, and a refresh waits for the queue to drain.

The memory adapter must behave like the provider. It renames a taken
name to "x (1).md" and takes the name before it awaits anything. One
contract test runs against both adapters, so a gap shows up in the
suite and not on the phone.

The test hooks must never ship. They switch on with `__DEV__` or with
`EXPO_PUBLIC_VAULT_TEST_HOOKS=1` at build time, and a release APK sets
neither.

Tickets 0051 (the adapter) and 0052 (the mutations) carry the work. ADR
0017 and ADR 0023 each have a dated amendment that points here.

## Amendment, 2026-10-27: one CI-only APK carries the test hooks

Ticket 0064 runs the 0051 contract suite against the SAF adapter on an
Android emulator. The suite needs the test hooks in an APK that the
emulator installs. One build may then set
`EXPO_PUBLIC_VAULT_TEST_HOOKS=1`: the x86_64 APK that
`android-e2e.yml` builds when its `saf-contract` input is on. That APK
never leaves the job. The workflow uploads no artifact of it, and
`android.yml` never sets the flag. Every release APK that reaches a
phone still has no hooks.

We rejected a second, flagged artifact from `android.yml`. That
workflow also builds the phone APK, so one wrong download would put
the hooks on a phone. We rejected a debug build on the emulator. It
runs JavaScript in development mode, so it tests less of what ships.

## Amendment, 2026-10-31: every web export carries the test hooks

Ticket 0051 built the adapter. It made two choices that this record
keeps.

`npm run web:export` sets `EXPO_PUBLIC_VAULT_TEST_HOOKS=1`, so every
web export has the hooks. The web build is a preview. No user gets it,
and its changes last until the page reloads. Playwright and CI run on
this export. We rejected a second script for a web export with no
hooks, because nothing uses one. A web build that ships to users needs
its own script with no flag. Such a build ignores the page query, and
`globalThis.__vault` stays undefined.

The app picks the adapter by platform file. `default-adapter.ts` gives
the SAF adapter, and Metro takes `default-adapter.web.ts` for the web.
The memory adapter, the sample notes and the hooks never reach the
Android bundle. We rejected a `Platform.OS` test in one file. Metro
would then put the memory adapter and the sample notes into the APK,
with the hooks code beside them.

## Amendment, 2026-11-03: how the mutation hooks behave

Ticket 0052 built the hooks. It made six choices that the decision
above leaves open.

`onMutate` cancels a read in flight and then changes the rows, and both
steps run before `mutate()` returns. Only then does it await the
cancel. A cancel takes effect at once, so no read result can land over
the change. We rejected an `await` on the cancel before the change.
Two taps in one frame would then apply in the order their cancels
resolve. That order rests on promise timing, not on call order.

A finished write leaves the mutation cache when it reaches its
`success` state, unless its result carries a notice. A subscription on
the cache does this. We rejected the `MutationCache` `onSuccess`
option. It runs while the write still counts as pending. A remove
there would let a waiting read start before the write lands its
result. The last write would also miss its turn to run a cancelled
read.

The capture bar and the editor show their own failures. Their
mutations still reject, but the failure list leaves them out. We
rejected a second entry in the banner. The capture bar has its own
Retry. One failure would then carry two Retry buttons, and one of them
would stay after the other ran.

Each hook returns a command, such as `toggle(task)`, not the
`useMutation` result. The command reads the row from the cache at call
time. It picks the direction of a tick, makes the next
occurrence's id, and skips a change that changes nothing. We rejected
variables that each screen builds. Every screen would then repeat that
logic, and a stale render would pick the wrong direction.

A toggle that finds its note already in the asked state writes
nothing. A Retry runs the variables of an old tap, and a later tap can
have landed that state since. A second tick would then make a second
next occurrence. Suppose the first try made the next note and could not
delete it. A retry then keeps that note and makes no other. We rejected a
Retry that picks its direction again from the row. It would then undo
a tick that the user made by hand.

The alarm calls follow the adapter's pattern. `notifications.ts` holds
the phone's alarms, and Metro takes `notifications.web.ts` for the web,
where every call does nothing. The web bundle never loads
expo-notifications, so the preview logs no error and no warning. We
rejected a `Platform.OS` test in each function. The web bundle would
still load the module, and the module warns as it loads.

## Amendment, 2026-12-10: one lane under the vault queue

ADR `20261210-how-the-app-writes-the-vault` keeps this record's one
vault scope, its read gate and its failure list. It adds one lane
under the scope. The reminder presses share that lane, so a press and
a tap never write at once. Every task patch also checks the note and
retries. The read gate waits for the lane too. The adapter port
splits in two: a reader the app holds, and a writer only the lane
holds. The memory adapter stays.

## Amendment, 2026-12-28: the screen names a tick's direction

The command `toggle(task)` becomes `tick(task, to)`, with `to` as done or
open. The screen passes the opposite of the row that it drew. The command
no longer picks the direction from the cache.

The first decision feared a stale render. The cache turned out to be the
wrong source. A save or a read can move the cached row between the tap and
the command. The tick then took the opposite of what the user tapped, and
a repeating task ended with two open notes. A stale render now costs
nothing, because a tick that finds its state on disk writes nothing.

`tickTargetOf` in `app/src/lib/work-rules.ts` holds the one line that every
screen shares. Two taps on one drawn row now ask for the same state, so
the second no longer undoes the first.
