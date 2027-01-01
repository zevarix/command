# Operating the private room ledger

[The migration](../supabase/migrations/20270101000100_command_pilot.sql) starts with **zero enrolled players and admission closed**. It is for the invitation-only Supabase pilot. Static offline play and the local room server use none of these tables. Applying this SQL alone does not publish a game server.

## Operator controls

1. Apply the migration as the database owner in one transaction. Keep `command_private` outside the [exposed schemas](https://supabase.com/docs/guides/api/securing-your-api). Only the trusted worker needs the server credential. Never put it in a web bundle, screenshot, URL, game log or repository.
2. Use Supabase Auth to create or verify the invited players. In a private SQL session substitute the confirmed Auth user UUID and a free lifetime slot from 1 to 4 below. Enroll each participant separately. The default list is empty. Do not reuse, delete or reset spent slots.
3. Check usage and the remaining free allowance before enabling new rooms. Keep admission closed when usage is stale or the service is unhealthy. There is no automatic plan change, fallback service or quota reset here.

```sql
-- Run as operator. Replace the placeholder with a verified account ID.
insert into command_private.pilots (slot, user_id)
values (1, '<confirmed-user-uuid>'::uuid);

-- Check balances privately without selecting the game or session credentials.
select slot, enabled, calls, 2048 - calls as calls_left
from command_private.pilots order by slot;
select accepting, admissions, version, bytes_written,
       coalesce(octet_length(state::text), 0) as snapshot_bytes
from command_private.control;

-- Open new admissions only when ready.
update command_private.control set accepting = true where id;
```

To stop new matches, set `accepting = false`. A reserved second seat can still join. Existing matches can continue within their budgets. To revoke access immediately for one player, disable that slot. For a complete stop, disable all enrolled slots and stop the worker.

```sql
update command_private.control set accepting = false where id;
update command_private.pilots set enabled = false where slot = 1;
```

The worker validates the access token and passes its authenticated user ID and [session ID](https://supabase.com/docs/guides/auth/sessions). Every read and commit checks the enabled slot, session ownership and expiration, account status and email or phone confirmation. The Edge client currently requires confirmed email. Signing out removes that Auth session. A new sign-in requires a new session ID. A session row alone cannot prove token validity or enforce every Auth timeout. Disabling a slot also blocks future sign-ins from using the game. Revocation takes effect on subsequent requests and cannot retract data already returned.

## What the worker may do

Only `service_role` has application access to the two [RPCs](https://supabase.com/docs/guides/database/functions). Browser roles lack execute rights, and the private tables have RLS enabled with no client policies. The public wrappers are invokers. A private definer with an empty search path and qualified table names owns the narrow transaction. The worker must treat the full checkpoint, invite codes, session identifiers, seeds, commands and reports as private.

- `command_open(p_user, p_session)` returns a server timestamp in milliseconds, the private checkpoint or null, a revision, and permission to admit **new rooms**. It consumes one successful read even when no update follows.
- `command_commit(p_user, p_session, p_version, p_state, p_new)` uses the latest open for this slot and session within 60 seconds. Only one write can win at that revision across all workers. The worker validates the checkpoint by replaying the room engine and sends only each seat's projection to the client. SQL enforces size, count and admission bounds independently.
- After `conflict`, read the current position before deciding whether the command is still legal. `closed` blocks new rooms. `denied`, `capacity` and `rate` require a stop or cooldown. Never spin on a failure. The single control row serializes short transactions. A worker never holds its lock during a game decision.

## Fixed budgets

| Limit | Across the pilot |
| --- | --- |
| Players | 4 lifetime slots, 120 opens per slot per minute |
| Admissions | 4 total including cancellations, 2 rooms at once, 8 reports |
| Accepted operations | 2,048 opens per slot, at most one successful commit per open |
| New rooms close early | Any enabled slot exceeds 1,024 opens or writes reach 64 MiB |
| Storage | 128 KiB per checkpoint, 128 MiB of cumulative accepted checkpoint text |
| Checkpoint transfer | At most 8,192 successful opens × 128 KiB = 1 GiB of checkpoint text |

The database counts UTF-8 bytes of PostgreSQL's JSONB text. The worker must separately bound its client response. A 32 KiB ceiling per successful open gives 256 MiB of projected payloads across four accounts. This arithmetic excludes HTTP headers, envelopes, TLS, authentication, rejected calls, retries before admission, worker invocations, backups and WAL. These limits constrain accepted game activity. They do not cap infrastructure traffic or provider charges. Monitor actual usage and keep the pilot on the free plan.

## Reproduce the database tests

From a checkout with Docker, Python 3, Node.js and `npm ci`, run `python3 scripts/test-online-db.py`. It starts a disposable PostgreSQL 17 container with a Unix socket, isolated memory storage and no network, mounts or published ports. Minimal Auth tables and deliberately broad default grants exercise role restrictions. The script accepts no project URL or credentials. It checks revocation between reads and writes, concurrent writers in separate database sessions, quotas and room recovery through a complete recorded duel.

On PostgreSQL 17.12, the Relay Station fixture resumed a pending reaction at decision 15 and finished at decision 42 in 37 commits. Accepted checkpoints totaled **34,065 bytes** of text. The final checkpoint used 1,023 bytes of text and 1,559 bytes of stored JSONB. Combined table, index and TOAST space grew from 73,728 bytes after admission to 114,688 bytes at the end. Allocation varies with database version, scheduling and vacuum. These figures describe one local run.

A separate local Supabase check exercised real Auth sign-in and sign-out through the gateway. It verified direct RPC denial for anonymous and signed-in clients, rejected an unenrolled account, allowed an enrolled account, disabled and re-enabled it, and denied both operations with a signed-out session even after a new sign-in. The temporary identity and slot were removed.
