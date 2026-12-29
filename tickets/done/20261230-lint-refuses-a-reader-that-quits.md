---
title: The lint refuses a pipe into a reader that quits early
created: 2026-12-30
priority: normal
assignee: work-laptop
pr: 415
depends: [20261230-worktree-setup-reads-the-whole-list]
---

## Spec

A reader such as `head` or `grep -q` can close a pipe before the writer
ends. The writer gets SIGPIPE, and `pipefail` fails the script or takes
the wrong branch. Nothing refuses a new pipe of that shape.

## Acceptance

- [x] a check fails on a bash pipe into a reader that can quit early
- [x] `make lint` and CI run the check
- [x] the check fails on the lines the worktree setup fix replaced
- [x] every pipe it finds gives the same answer as before, or a
      difference this ticket names
- [x] the check refuses a form whose answer needs `pipefail`
- [x] the release smoke fails on a phone that saves nothing, and a test
      proves it
- [x] the idle watcher stops an idle emulator and ends, and a test proves
      it

## Outcome

`scripts/check-pipes.mjs` reads every tracked bash script and refuses a
pipe into `head`, `grep -q`, `grep -m`, `grep >/dev/null`,
`cat >/dev/null`, or an `awk` or `sed` that stops early. `make lint`,
`make ci` and the CI docs job run it. ShellCheck has no rule for this
shape.

The rule is the same for every script. It never looks at `pipefail`,
because a sourced function takes that option from its caller.

A test for a match is now `grep -q x < <(command)` in 29 places. The
answer is grep's own, whatever options the caller set. The first version
used `grep x | cat >/dev/null`, which answers 0 without `pipefail`. With
it the release smoke passed on a phone that saved nothing, and the idle
watcher never stopped the emulator. `test-android-release-smoke.sh` and
`test-android-idle-watch.sh` now fail on that version. CI runs both.

### Where an answer differs from the old pipe

Both cases need `pipefail`. In a script without it, no answer changed.

- The writer prints the match, then exits with an error. The old pipe
  said no match and the new form says match. A check that waits for text
  now passes, because the text was there. A check that text is absent now
  fails, where the old one passed.
- The writer has more output after the match. The old pipe could die on
  SIGPIPE and say no match. The new form says match.

A writer that fails and prints no match gives the same answer as before.
A check for absent text still passes there, as it did.

### What to know about the form

- Bash only. `sh` and `dash` refuse the syntax.
- `set -e` stays on inside `< <(...)`, so a function there stops at its
  first failed command. That changes no writer in the repo.
- The watcher's writer is `exec pgrep`, as a guard for Linux. Without
  `exec`, bash 3.2 keeps a subshell with the script's own command line
  as the parent of `pgrep`. A `pgrep` that counts its ancestors takes it
  for a running script.
- On macOS `exec` changes nothing, because `pgrep -f` leaves ancestors
  out there. Without `exec` it gave 0 false matches in 200, on bash 3.2
  and on 5.3.
- With ancestors added by `pgrep -fa`, bash 3.2 gave 200 in 200 and bash
  5.3 gave 0.
- Linux `pgrep` counts ancestors by default. The watcher accepts bash 5.0
  to 5.2, and nobody has measured those.

### What the check misses

- It reads text, not a shell syntax tree. A reader behind a variable, a
  function, `xargs`, `sudo` or `if` passes.
- It does not know `read`, `cmp`, `grep -l`, `egrep`, `gawk`, or
  `>"/dev/null"` in quotes.
- It refuses some text that is not a pipe, such as a quoted string, a
  heredoc or `case a|head)`. The repo has none.
- It does not see other pipes whose status hides a failure, such as
  `command | tee log` without `pipefail`.
- It skips the files `scripts/template-files.txt` lists, which a repo
  must not edit. That leaves one pipe in `check-records.sh` and two in
  `check-tickets.sh`, each fed by a file name or a ticket.
  `check-secrets.sh` was not read.

No emulator ran the changed journeys or scripts.
