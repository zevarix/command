# Capacity before hosting

Command has no hosted room service. The public site serves static game files. The following test used a local Node server, two standard packs and eight HTTP sessions on loopback. No project, billing integration, automatic upgrade or paid fallback is configured.

## Reproduce the exercise

Run `npm ci`, `npm run build`, then `npm run capacity`. The test opens four private rooms with two clients each using the same browser protocol, attempts a fifth, simulates a nearly exhausted egress allowance, then plays all four games to completion. It expects a 503 for new rooms. Unit tests independently lower each resource below one reservation while a seat is waiting. Joining the reserved seat remains possible. A separate browser check covers the offline link.

| Pack | Host-only test seed | Orders sent | Engine decisions | Reactions | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Foundations | 25 | 137 | 181 | 7 | A |
| Foundations | 275 | 108 | 143 | 2 | B |
| Cloudbreak | 2 | 87 | 112 | 4 | Draw |
| Cloudbreak | 19 | 77 | 99 | 3 | A |

The four concurrent duels used **833 room requests**, including three refused attempts. A waiting opponent held one change request per active duel, peaking at four simultaneous long reads. The harness submitted 409 orders for 535 replay decisions. A first unit order includes activation. The games finished with 16 reactions.

| Measurement | Four games | Per game, rounded up |
| --- | ---: | ---: |
| Room response JSON | 2,137,385 bytes | 534,347 bytes |
| HTTP responses including headers | 2,600,566 bytes | 650,142 bytes |
| Private record at admission | 1,193 bytes | 299 bytes |
| Final private records | 98,833 bytes | 24,709 bytes |

Node 22 measures HTTP response bytes written on the local socket, including error replies. The storage figure is the UTF-8 size of serialized private transcripts, measured in memory. It excludes database rows, indexes, write logs, runtime state and backups. Static content stays outside the room allowance. Header sizes vary. TLS, public traffic, reconnection patterns and database costs are unmeasured. The local protocol uses no Realtime subscriptions and no Edge Functions. Requests are a planning proxy for invocations only. The automated players answer quickly. A human can spend minutes deciding, so a hosted implementation should send change notifications in place of long reads.

## Admission policy

A [local budget](../src/connected/budget.ts) reserves **64 MB egress, 4,096 requests and 1 MB record storage** for each room before anyone waits. These are conservative test allocations, not measured worst-case guarantees. New admissions are the minimum of 24 and each remaining resource divided by its reservation, rounded down. Invalid capacity observations close admission. Decreases can close the gate even with seats free. They cannot remove an existing reservation or restore a spent one. At most four rooms exist together. Each local series admits at most 24 rooms, including cancellations. Already reserved opponents can join at the ceiling.

The benchmark creates a fresh in-memory ledger on each run. The [local launch command](rooms.md) keeps its ledger and matches in [SQLite](recovery.md) across restarts and processes. A hosted pilot needs a separate transactional ledger that includes idle time, authentication, abuse and non-game traffic. Read remaining **unreserved** allowance before each admission and fail closed when metering is missing or stale. Retain the full in-flight reserve. Test limits on actual outbound bytes and retries before inviting players. An admission model alone cannot enforce provider billing.

## Supabase Free evaluation

[Published plan](https://supabase.com/pricing) · [Edge invocations](https://supabase.com/docs/guides/platform/manage-your-usage/edge-function-invocations) · [Realtime connections](https://supabase.com/docs/guides/platform/manage-your-usage/realtime-peak-connections)

| Resource | Published Free allowance at review | Local pilot allocation |
| --- | ---: | ---: |
| Uncached egress | 5 GB | 1.536 GB for 24 reservations |
| Edge invocations | 500,000 | 98,304 requests for 24 reservations |
| Database size | 500 MB | 24 MB of records before overhead |
| Peak Realtime connections | 200 | 8 player sessions in four simultaneous rooms |

Use decimal units. Never count cached egress toward room responses. Allowances can be shared with other activity. Recheck the actual account, plan and usage before any deployment. Free projects can pause, and remaining allowance is never assumed to be available. Keep internet admissions at zero until authenticated seats, abuse controls, durable reservations, measured service costs, reconnection and an operational shutdown have been verified. The local game needs none of those services.
