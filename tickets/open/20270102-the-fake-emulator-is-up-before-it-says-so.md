---
title: The fake emulator is up before it says so
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

In `test-android-launch-ready.sh`, in
`.claude/skills/verify-monkey-tasks/scripts/`, the fake `emulator` writes
`up` to the `booting` pipe and then touches `emulator-up`. The fake `adb`
reads the pipe only when that file is missing. Say one `wait-for-device`
takes the line. A second one that comes before the file exists then blocks
on an empty pipe. The launch fails after 3 minutes.

Reproduction: put a `sleep` between the two lines of the fake, and run
the test.

Touch the file first.

## Acceptance

- [ ] With the pause held between the two steps, the test passes
- [ ] The test adds no sleep, retry or longer deadline

## Outcome

(filled in before moving to done/)
