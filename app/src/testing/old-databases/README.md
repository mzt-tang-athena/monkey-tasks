# Databases from older apps

`upgrade.test.ts` opens these dumps with today's app. Each pair holds
one phone and the athena server it synced with.

| Dump | Made by | Phone schema version |
| --- | --- | --- |
| `*-0.13.0.sql` | The app at `98932fa5`, on schemas 0.13.0 | 3 |
| `*-0.10.0.sql` | The app at `fdcc0adb`, on schemas 0.10.0 | 1 |

A script drove that app's own sync service and driver against its fake
server. `sqlite3 .dump` then wrote the text. The script runs only in a
checkout of that app, so PR #388 holds it. Never edit a dump by hand.
A real phone file is the point of the test.

The 0.13.0 phone holds each kind of change an upgrade could lose:

- unsent edits on "Call Mum" and "Book flights"
- held back changes on "Water plants" and "Paint the fence"
- a dropped change on "Buy milk"
- the blanked `due` of "Pay rent", which the 0.13.0 Drop left behind

The 0.10.0 phone holds unsent edits only. That app had no held back
changes.

Release 1.5.0 has no task database, so it needs no dump.
