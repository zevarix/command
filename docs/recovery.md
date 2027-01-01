# Room recovery

## What players can recover

The local launch command saves waiting rooms, live duels, pending reactions and recently finished games in `~/.command/rooms-v1.sqlite`. Reconnect to the same host from the same browser profile with its session cookie. Acknowledged decisions survive a process kill. A disconnected player can read the current view to check whether a pending order succeeded. Refreshing or restarting never pauses the five-minute clock. A finished match expires five minutes after its finish time, including time spent offline.

A lost cookie has no recovery code. The host only retains a digest of the random bearer. An invite is single-use and has no power to reclaim an occupied seat. Offline saves and replays are separate.

## How a checkpoint works

`Rooms.exportState()` produces a private `command.rooms/1` object. It includes admission counters, per-session limits, invitation codes, room ordering, seat associations, deadlines, reports and compact game recordings. Each recording stores the shuffle seed, the chosen action index at each engine revision and a replay ID covering the content, rules, events and state history. Keep it off the wire. Anyone with the file can reconstruct hidden cards.

`Rooms.restore(value, options)` checks the envelope, constraints and checksum. It rebuilds each game from its seed using the same rules, validates the replay ID and reconstructs accepted order receipts. A first order must replay with its activation. Expired deadlines take effect before the recovered service admits players. Capacity settings can tighten existing limits. A restart cannot refill a spent allowance. Each seat’s first report remains recorded, even after room expiry.

JSON object key order may change in a database. The checksum sorts keys and helps detect corruption. It provides no protection against a malicious operator with database access. Only a trusted server adapter may call `identify(subject)`, after authenticating the subject itself. Subjects, session cookies and private snapshots never belong in a room command.

## Storage and operations

The local CLI uses SQLite on the host’s local disk. `startHost({database:path})` selects a private path for an embedding application. Omitting the option creates a temporary in-memory host. The room authority has no dependency on SQLite, filesystem access or the HTTP host.

A single SQLite transaction serializes capacity, queue and seat claims, accepted moves, report deduplication and request limits. Writers lock before reading, check for updates by other processes and commit with full synchronization before replying. A failed write discards the tentative state. The report ledger is durable. Terminal notifications are best effort. The small database favors correctness at the four-room limit and is unsuitable for a network share or high-volume server.

The database contains private plaintext. Keep the home directory and backups private. Stop every host cleanly before copying it. Leave any crash journal beside the database so SQLite can recover it on next open. Unknown versions, missing checkpoints or replay mismatches stop recovery. Preserve the database and use a matching build or a known-good backup. Restoring an old backup rewinds moves and quotas, so retire the affected local series first. Never publish a checkpoint, database, cookie or journal as a test fixture.

## Verification

From the source checkout, run `node --import tsx --test tests/recovery.test.ts tests/rooms.test.ts`. Tests use isolated temporary files. They kill and restart an HTTP worker during a defense and after the outcome, compare both views with a deterministic offline match, retry earlier orders, race independent processes on the same file, inject a write failure and reject damaged data. They also cover queue recovery, subject and bearer isolation, reordered JSON keys, disconnections and expired deadlines.
