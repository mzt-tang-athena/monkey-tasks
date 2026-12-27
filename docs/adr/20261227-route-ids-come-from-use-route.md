# Route ids come from useRoute

- **Status:** accepted
- **Date:** 2026-12-27

## Context

Our note and task routes carry a vault uri as one path segment. An
Android uri holds escapes of its own, such as `%3A` and `%2F`.
expo-router decodes a segment once when it matches the path.
`useLocalSearchParams` then decodes it a second time. The uri changes,
so no Inbox note opened on Android.

## Decision

We read the `[id]` param with `useRouteId`, which takes it from
`useRoute().params`. Each writer still encodes once. We did
not encode twice to cancel the second decode, because links made with
one encoding would then stop working.

## Consequences

A route that carries a uri or a typed name must use `useRouteId` or
`useRoute`. `useLocalSearchParams` stays fine for fixed values, such as
`mode` and `day`. A new expo-router version may change either read. The
route tests then fail.
