# A stall ends with its step

- **Status:** accepted
- **Date:** 2027-01-02

## Context

Vitest gives up on a test or a hook at its time limit. It cannot stop
the code, so the code runs on. A component test often waits inside
React's `act`, and that `act` stays open.

React keeps one count of open `act` calls for the whole file. The count
sits in a private variable in React's own module. Above zero, React
queues each render and draws nothing. Calls that overlap and close out
of order leave it above zero for good.

One slow test then broke each test after it. In one gate the machine
slept. One test timed out, and 81 more failed on an empty page.

## Decision

A **step** is one test body or one hook of the four named below. When a
step fails or times out, the harness does two things:

1. It ends the `act` and `waitFor` calls the step left open, innermost
   first. React then counts back to zero.
2. It refuses each later `act`, `waitFor` and event from that step.

The parts sit in `app/src/testing/`:

- `case-runner.ts` is a Vitest runner. It makes each body, `beforeAll`,
  `beforeEach`, `afterEach` and `afterAll` a step.
- `case-step.ts` holds the rule. Node's `AsyncLocalStorage` tells it
  which step a call belongs to.
- `case-act.ts` replaces `React.act` before Testing Library reads it.
- `dom-setup.ts` passes `waitFor` through the rule. A wait also looks
  again when the page changes, so its observer stays with its step.

Cleanup moved from `afterEach` to `aroundEach`. Vitest skips the other
`afterEach` hooks once one fails, and the next test then found the old
page. `aroundEach` always runs its end.

Lint refuses these calls, which this cannot reach:

- `act` from `react`, which is the old one.
- `onTestFinished`, `onTestFailed` and a cleanup that a hook returns.
  Vitest's public API does not hand those to a runner.

We rejected these:

- **Vitest's `signal`.** It aborts on a timeout, not on an error. A test
  has one for its body and hooks, and it fires once. `beforeAll` and
  `afterAll` have none.
- **A shared cleanup hook.** It runs after the file's own hooks, and
  their `act` calls overlap the open one first. It cannot tell an old
  test's late call from a new test's call either.
- **Setting React's count back.** No export reaches it.
- **One file per test, or a fresh React per test.** That hides the leak
  and pays the setup time for each test.
- **A longer limit or a retry.** A machine can sleep longer than any
  limit.

## Consequences

A stall costs one test. A stalled `beforeAll` costs the tests of its own
`describe`, which Vitest skips. A stalled `afterAll` fails the file and
no test.

The harness leaves a step that passes alone. A failed step still throws
its own error, so nothing turns green. A throw in the cleanup after a
failed `afterEach` now shows on that test. Before, it showed on the next
one.

Each test starts on an empty page. The harness removes a tree that a
`beforeAll` renders before the first test. No test relies on one.

A few leaks stay:

- A stalled step that waits on a plain timer runs on until its next
  `act`, `waitFor` or event. It can still change a variable the file
  shares.
- An `act` that nobody awaits never closes, with or without a stall.
  React warns about it.
- A stalled `aroundEach` or `aroundAll` still breaks later tests. Only
  `dom-setup.ts` has an `aroundEach`. No test uses `aroundAll`.

`case-step.test.tsx` stalls real tests and hooks. Read it first when it
fails after an upgrade:

- **Vitest:** `runTask` and `onBeforeRunSuite` still run, and
  `TestRunner.getSuiteHooks` still returns the list that Vitest runs.
- **React:** we can still replace `React.act`, and it still closes when
  its work rejects.
- **Testing Library:** it still reads `React.act` at import. It runs
  `waitFor` through `asyncWrapper`. It takes `MutationObserver` from the
  document's window.

Drop the runner if Vitest can one day end a timed-out test's work. Drop
it too if React stops sharing one count.
