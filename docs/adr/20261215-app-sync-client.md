# The app syncs to athena over http, with the token in the keystore

- **Status:** accepted
- **Date:** 2026-12-15
- **Amends:** 20261214-tasks-live-in-sqlite

## Context

The phone now holds tasks in SQLite. Athena holds the central copy.
The app needs a client that pushes its changes and pulls the rest.

No screen writes the database yet. The client must still work when
they do, and must never make a write wait for the network.

The server speaks plain http on the tailnet. The tailnet encrypts
the link. The token is a secret, so it needs a safe place on the phone.

## Decision

The client is small. It lives in `app/src/lib/sync/`.

- **Trigger.** The driver tells a listener after each committed write.
  The listener arms a two second timer. A write never waits for it.
- **Pull.** The app pulls when it opens and when it returns to the
  front. The Settings button pulls too.
- **Backoff.** A failed run keeps its reason and a retry time in the
  database. The wait starts at 5 seconds, doubles, and stops at 2
  minutes. Settings and the pull on open ignore the wait.
- **Headless press.** It pushes once with a 10 second timeout, then
  ends. It starts no pull. The next open sends what failed.
- **Token.** The server address and token live in `expo-secure-store`.
  That is the Android Keystore. They never touch the repo or the vault.
- **Cleartext.** The app allows http. Sync rides the tailnet, which
  encrypts the link, as LiveSync does.
- **Status.** Last sync, unsent count and last error live in the
  database's meta table. A headless press and a screen agree.

We rejected three options.

- An explicit "push now" call in every writer. A later writer could
  skip it. The driver hook runs on every commit.
- A plain JSON file for the token, like the other settings. Anyone with
  the app's files could read it.
- Cleartext for tailnet addresses only. The operator picks the
  address, and the network config cannot match a range.

## Consequences

- Every future writer gets push for free. The cost is one listener
  call per commit, and it reads one indexed count.
- The app allows cleartext http to any host. The app talks to no other
  server today. A later feature that calls a public host should use
  https.
- A device reinstall loses the token. The operator types it again.
- A phone off the tailnet cannot sync. Writes still land, and the
  unsent count shows in Settings.
- The first build with the keystore module is a full native build.
- A change stamped over a day ahead stops all pushes. Settings shows
  the reason. The fix is the phone's clock.

## Amendment, 2026-12-24: a refused push still pulls

A run used to skip its pull when the push failed. One refused change
then kept every other device's edits off the phone. Now a run that
pulls still pulls after a failed push. The one exception is a push
that cannot reach the server or times out. The timer's run and the
headless press still only push. The run still fails with the push's
reason, and Settings shows it.

A change stamped over a day ahead still blocks the push. Fixing the
phone's clock does not clear it yet. The clock keeps its largest
stamp, so each later edit carries a stamp ahead too. Contracts ticket
`20261221-sync-survives-a-bad-change` lets the good changes in a batch
through. It does not change the clock.

## Amendment, 2026-12-26: the app takes schemas 0.13.0

Schemas 0.13.0 judges each change on its own. Contracts ADR
`20261224-one-bad-change-never-blocks-sync` holds the core's rules.
The app now takes that core.

- **Pull.** A pull lands every change the app can read. It parks
  the rest in the local `rejected` table and moves the cursor on.
- **Clock.** Each reply teaches the clock the server's time. An
  unsent edit stamped over a day ahead gets a fresh stamp. Fixing
  the phone's clock is no longer needed.
- **Parked changes.** Settings lists each one with its reason.
  Retry sends it again, and Drop gives it up. The app never
  settles one on its own, because a refused change fails the same
  way each time.
- **A stranger rejection.** A push reply that names a change the
  phone never sent throws `UnsentRejectionError`. The batch stays
  unsent, so every later push waits. The pull still runs. Settings
  shows the error with its way out: fix athena's tasks server, then
  tap Sync now.
- **Order.** The app moves before athena. The contracts ADR
  expected athena first, but either order keeps the wire working.
  A 0.11.0 server answers in the old shape, which 0.13.0 reads. It
  still refuses a whole batch for one bad change. The pull after
  it then restamps an ahead edit, so the next push lands.

We rejected three options.

- Wait for athena to move first. One change the phone cannot read
  would keep stopping every pull until then.
- Retry a parked change on each sync. It fails again, and the user
  never learns why.
- Show a count of parked changes. The user cannot act on a count.

Consequences:

- A refused rule change still blocks a batch until athena runs
  0.13.0. Check `finding-old-server-holds-back-the-batch` in the
  sync model tracks it.
- athena's server must leave out an empty `rejected`. An app on
  0.10.0 refuses a push reply that carries the field.
- The local database moves to schema version 3, with a `makes`
  column and the `rejected` and `dropped` tables.

## Amendment, 2026-12-27: the app takes schemas 0.13.1

In 0.13.0 a Drop of a refused push could blank its cell for good. The
device had no record of the value the server held. Schemas 0.13.1 adds
the `acked` table, which holds the newest change the server took for
each cell. A Drop now puts that value back, with no sync. An edit made
since the refusal stays.

- **Upgrade.** Migration v4 fills `acked` from the pushed log and
  clears the cursor. The next sync pulls the whole feed once. That
  pull also heals a cell the old Drop blanked. It needs the new node
  id that `clockOf` takes at each start. athena leaves out the changes
  of the node that asks, and the lost value can be the phone's own.
  Until that pull, `acked` holds only what this phone sent. A Drop of
  another device's cell clears it, and the pull fills it again.
- **Pages.** athena answers a pull with at most 500 changes. A run now
  asks again until a page is short. Each page commits with its cursor,
  so a cut pull goes on from where it stopped. Before this, the pull
  after an upgrade would stop at 500 and wait for the next sync. The
  core judges one page at a time. It holds back a change whose rule
  needs a cell from the next page, and Retry lands it.
- **The held back text.** It says what each button does. A pulled
  change that breaks a rule can land once the item allows it. A pulled
  change this app cannot take never lands after a Drop, so it has its
  own text.
- **Who refused.** A Retry can fail on the phone, before the app sends
  anything. The `rejected` table does not say which side refused. The text
  for a push now names the reason and blames neither side.
- **Order.** The app still moves before athena. A server on 0.11.0
  serves the full pull.

We rejected keeping the server's name in the push text and adding a
column to say who refused. The user acts on the reason, not on the
side that gave it.
