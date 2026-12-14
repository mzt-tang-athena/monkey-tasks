# 0003. Offline first, no dedicated backend

- **Status:** accepted
- **Date:** 2026-10-17

## Context

Email and calendar integrations and agent capture need an always-on
machine. athena fills that role. The concern was coupling the app to
athena's uptime. A custom backend would live on athena anyway, so a
controller and API layer would buy nothing today.

## Decision

The app is offline first and has no dedicated backend. The vault folder on
the device is the working truth. athena stays an integration layer that
writes results into the vault as notes. Agents reach the data through a
future MCP server there.

## Consequences

Tasks, alarms, and triggers work with athena down. Integrations pause when
athena is down and catch up later. As a rule of thumb, a feature that must
run at 3 am lives on athena. A feature that must work when athena is dead
lives in the app.

## Amendment, 2026-12-14: one small server on athena

ADR `20261214-tasks-live-in-sqlite` adds a small sync server on
athena. The app still works offline. SQLite on the phone is the
working truth, so a dead athena delays sync and nothing else.
