---
title: Pager previews leave the accessibility tree
created: 2026-12-24
priority: normal
assignee: work-laptop
pr: 370
depends: []
---

## Spec

A pager mounts a picture of the next page while a swipe runs. That
preview renders real content, so the accessibility tree holds a second
`h1` reading "Today" beside the live one. A screen reader user can land
on the copy. The strict mode violations in the e2e specs came from the
same two copies. #361 only hides them from the specs' queries.

In `app/src/components/motion/pager.tsx` the `preview:N` view wraps
`renderPreview(...)`. Hide that view from assistive tech: `aria-hidden`
or `inert`, whichever React Native Web and Android both honour. On
Android that is `importantForAccessibility="no-hide-descendants"`.
Pick one prop set per platform, and say why in the PR.

Keep the preview's look unchanged. It must still match the landed page,
which the pager specs check.

## Acceptance

- [x] A web accessibility snapshot taken mid-swipe holds one `h1`
      "Today". Before the fix it holds two.
- [x] The pager specs still pass, including the preview-matches-landed
      scenarios.
- [ ] TalkBack on athena's emulator: swipe from Today to the next page
      and read the screen mid-drag. It reads the live page only and
      never the preview's heading. Record the check in the PR.
- [x] If `livePage` in `app/e2e/locators.ts` no longer earns its place,
      the PR says so and proposes its removal as a ticket.

## Outcome

A preview cell now carries `aria-hidden` and `inert` on web,
`importantForAccessibility="no-hide-descendants"` on Android and
`accessibilityElementsHidden` on iOS. Mid-swipe, the web tree held
two "Today" headings before the fix and one after.

The web side passes its checks. The TalkBack box stays open: it needs
athena's emulator, and the PR names the check.

`livePage` keeps its place. A text or test id query still sees a
preview, which `aria-hidden` does not change. Its `getByRole` filter
is now redundant, which a follow-up ticket can trim.
