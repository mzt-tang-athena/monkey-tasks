---
title: The model tells a checked heal apart
created: 2026-12-25
priority: normal
assignee: work-laptop
pr: 377
depends: []
---

## Spec

The laptop review of PR #376 approved it with four follow-ups.

1. **A model check that separates the heals.** The #376 ticket says
   no check tells the checked heal from one that skips the check.
   That holds for the existing configs, not for the model. Take a
   spec that stops other writers while the app writes. Its only
   open gap is the one from the heal's read to its check. There the checked
   heal passes and a blind heal loses an edit. Add that spec as a
   check. Add a `mutant-*` check that keeps the blind heal. Fix
   `expected.txt`, `SKILL.md` and the #376 Outcome to match.
2. **No test covers the target's normalisation.** `noteIsGone` in
   `app/src/lib/vault/planned-writes.ts` compares a normalised
   listing with a normalised target. Comparing with the raw target
   still passes every test. Add a test where the plan holds a raw
   or lowercase uri and the provider lists the canonical one.
3. **Other uri spellings.** `spelledOneWay` misses lowercase escapes
   in the tree id, and raw slashes under a folder named `document`.
   `parentUri` in `adapters/saf.ts` misses the last one too. Write
   one document uri normaliser that both use. The review also named
   `+` for a space. A SAF uri spells a space `%20`, and Android's
   `Uri.decode` keeps a raw `+` as a plus, so the normaliser does
   too.
4. **The `write-paths.md` move paragraph** says the note stays
   whole. An older plan for the same note can still be on disk
   after a failed heal. Say what a kill in the move loses then.

Review comment:
https://github.com/mzt-tang-athena/monkey-tasks/pull/376#issuecomment-8044611827

## Acceptance

- [x] A NoteSync check passes with the checked heal. A `mutant-*`
  check with the blind heal fails on a lost edit.
- [x] `expected.txt`, `SKILL.md` and the #376 Outcome match, and
  `check.sh --deep` matches every check.
- [x] A plan saved under a raw or lowercase uri keeps its plan when
  the provider lists the canonical uri. Comparing with the raw
  target fails that test.
- [x] One normaliser serves `noteIsGone` and `parentUri`. A test per
  spelling fails without it.
- [x] `write-paths.md` covers an older plan still on disk.

## Outcome

PR #377.

- `NoteSync.tla` gains `HealRaceSpec`. It stops other writers
  from the app's check to its bytes. Only the gap from the heal's
  read to its check stays open. `note-sync-heal-races-an-edit`
  passes there. `mutant-blind-heal` sets `Variant` to
  `"blindHeal"`. The heal then clobbers an Obsidian edit, and
  `FileAndDatabaseAgree` fails. `check.sh --deep` matches all 25 checks.
- `document-uri.ts` parses a SAF document uri into its root, tree
  id and document id. `noteIsGone` and `parentUri` both use it. It
  decodes the tree id and ends it at the first `/document/`. A raw
  `+` stays a plus, as in Android's `Uri.decode`.
- `saf.test.ts` has a test per spelling. The lowercase tree and
  `document` folder tests fail on main. The raw plus tests keep
  main's reading, and mapping `+` to a space fails them. A
  plan saved under a lowercase or raw uri heals against a canonical
  listing. Comparing with the raw target fails that test.
- `write-paths.md` says what a kill in the plan's move loses when a
  failed heal left an older plan on disk.

Follow-up: `20261225-a-plan-keys-on-the-canonical-uri`, since
`plannedFile` keys a plan on the raw uri.
