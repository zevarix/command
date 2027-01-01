# Invitation-only online duels

Online Play I is a controlled, unranked test. The public site explains the closed state and offers a route back to offline play. It contains **no project URL or credentials** and makes no requests to a game service. The desktop HTML, local room package and saved campaigns all work independently. [Local rooms](rooms.md) let two profiles play on one computer.

## For invited players

During a test, use the sign-in page provided by the organizer. Both players need their own confirmed pilot email and password. Pick the same pack. One player creates a private room and shares its short code with the other player. The other enters the code and joins. The community queue on this build only pairs testers on the same host.

The current player acts first. Playing a card hands control over. Selecting units is free. Your first unit order commits the unit, which can spend its remaining action points before handing over. On an attack, watch the **Your reaction** prompt. Each decision has five minutes, including time spent reconnecting. Switch to the overhead grid for a lighter view.

The host retains the match and deadlines. Refresh and sign in with the same account to recover your seat. The client only keeps its access token in memory. Reloading discards it locally. Use **Sign out** to revoke the session on the server before leaving a shared computer. A room code, the other player's login or the URL cannot restore your seat. Reports are saved for the operator, without automated penalties.

## Operator checklist

1. Use a separate project on the Free plan. Review the account and available quota. Disable public signup in the Auth dashboard for ongoing operation. Use confirmed, non-anonymous email accounts. There is no in-game enrollment. The game checks its own allowlist regardless of the project's Auth signup setting.
2. Follow the [database instructions](pilot-database.md) to apply the migration and authorize individual testers. Keep the admission switch off. Never expose the private schema or give clients the server key.
3. Run `npm ci` and `npm run build`. Deploy `artifacts/command-edge/index.ts` as the Supabase function named `command`. Keep runtime secrets in the project's function environment. The bundle includes a Deno entry point and validates the user's bearer token via Auth before SQL. Use in-function verification instead of the gateway's legacy JWT check. SQL checks active session ownership before reads and writes.
4. For an invitation build only, supply `COMMAND_PILOT_URL` and the **publishable** `COMMAND_PILOT_KEY` to `node scripts/pilot.mjs` after the build. Serve the staged site from the operator's trusted origin. The repository defaults to the project Pages origin. A loopback test can set `COMMAND_PILOT_ORIGIN=http://127.0.0.1:57151` when building the matching worker. A browser origin check is additional protection, never proof of identity. Keep other software on that origin trusted. The normal Pages build receives neither variable.
5. Test one invited account and one rejected request while closed. Open only for the planned matches. Close admissions as soon as the rooms are reserved. Monitor remaining calls, stored bytes and service usage. Disable slots after the test and retire temporary Auth accounts. Pause the isolated project between test periods. Never enable billing automatically.

Each command operates on a validated private checkpoint and commits only at the version it read. Concurrent changes trigger up to two additional reads. An ambiguous network failure prompts a fresh read. Unchanged polls return 204, with a full presence update approximately every 18–26 seconds. Hidden tabs stop polling. A successful response is limited to 32 KiB. New requests are limited to 1,024 bytes. Tests cover retries, stale turns, logout and independent processes.

The ledger allows two simultaneous rooms, four total admissions and four lifetime slots. At 2,048 accepted reads per slot the response limit bounds projected game payloads to 256 MiB across all slots. This excludes headers, traffic before admission, authentication, rejected requests, database traffic, provider logs and other usage. It does not guarantee a bill or capacity. There is no paid fallback. Keep the pilot private, close it on uncertain usage, and qualify any future public service separately.

## Verification

Run `npm test` and `python3 scripts/test-online-db.py` for deterministic authority and disposable PostgreSQL checks. Run `npm run build` and `npm run accept` to test the Pages fallback, sign-in flow and local game. The hosted acceptance additionally requires two separate browsers, fresh sign-in during a defense, a completed duel while new admissions are turned off, and rejected requests after revocation. Keep real tokens and private recordings outside version control.
