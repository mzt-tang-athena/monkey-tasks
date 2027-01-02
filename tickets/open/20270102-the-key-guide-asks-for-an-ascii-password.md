---
title: The key guide asks for an ASCII password
created: 2027-01-02
priority: low
assignee:
pr:
depends: []
---

## Spec

This guide is in PR 426, which is not merged.

`docs/guides/keep-the-release-key.md` tells the owner to make a password
of at least six random words. It does not say that the password must be
ASCII. A word list in another language can give other letters. `keytool`
then fails after it has generated the key pair:

```text
keytool error: java.security.KeyStoreException: Key protection
algorithm not found: ... Password is not ASCII
```

Reproduction: run the guide's `keytool` step into a scratch folder with a
throwaway password such as `pässwörd-long`.

## Acceptance

- [ ] Step 1 of the guide says that the password must be ASCII
- [ ] The guide's table of errors names `Password is not ASCII`

## Outcome

(filled in before moving to done/)
