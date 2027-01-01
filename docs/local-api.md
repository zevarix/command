# Local seat API

Use this Node adapter to test a controller against a live, unranked duel. Importing it opens no sockets. Only the test host starts the match, owns both credentials and closes the listener. Each controller gets its own bearer token and the loopback origin. Keep credentials in memory and out of prompts, URLs, logs and recordings.

Run the complete two-controller example from the project root with dependencies installed.

```sh
npx tsx --test tests/local-api.test.ts
```

The tests play a full match through ordinary HTTP, compare every view and event with offline play, exercise defender reactions, and check authorization, reconnects, races and retries.

## Host and client

This example runs one decision. The trusted host supplies the startup configuration. The controller uses a matching local copy of the public card definitions. A full runner hands each decision to the seat named by `view.decision`, stopping at `view.outcome`.

```ts
import { startLocalMatch, type SeatResponse } from './src/local-api'
import { pack, setup } from './src/pack'
import { hash } from './src/replay'
import { choose } from './src/bot'

async function playOne(origin: string, token: string) {
  const headers = { Authorization: 'Bearer ' + token }
  const res = await fetch(origin + '/v1/seat', { headers })
  if (!res.ok) throw Error('Observation unavailable')
  const { format, match, content, view }: SeatResponse = await res.json()
  if (format !== 'command.seat/1' || content !== hash(pack)) throw Error('Incompatible content')
  if (view.outcome || view.decision !== view.self) return
  const move = { match, content, seat: view.self, revision: view.revision, action: choose(pack, view).id }
  const receipt = await fetch(origin + '/v1/decision', {
    method: 'POST', headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify(move),
  })
  if (!receipt.ok) throw Error('Decision rejected')
  return receipt.json()
}

const host = await startLocalMatch(pack, setup(25))
try {
  await playOne(host.origin, host.tokenFor('A'))
} finally {
  await host.close()
}
```

## Wire contract

Both endpoints require `Authorization: Bearer <seat-token>`. The server binds only to an ephemeral port on `127.0.0.1`. Requests carrying an Origin header or a different Host are refused. There is no browser integration, external service, provider key, spectator endpoint, replay export or persistent storage.

| Route | Contract |
| --- | --- |
| `GET /v1/seat` | Returns `format`, random match ID `match`, pack fingerprint `content`, versioned `pack` name, `map`, `rules`, public event array `history` and the authenticated seat's `view`. Reconnect with the same token for the current revision. |
| `POST /v1/decision` | Send exactly `match`, `content`, `seat`, `revision` and `action` as JSON. Copy the string action ID from the current legal list. The response is the accepted revision, for example `{"revision":1}`. |

Cells are zero-based row-major indices. Terrain and deployment zones come from the map. The view includes pieces, HP, scores, CP, activation AP, pending attacks, your hand and fully specified legal options. The activation owner can differ from the decision owner during a reaction. Only the decision owner receives options. Opposing hands and all draw piles are represented by counts. The fingerprint detects content drift. Authentication depends on the random seat credential.

Each match revision admits one decision. If a reply is lost, retry the same five fields with the same credential. Even after subsequent moves, an exact retry returns its original receipt without advancing play. Fetch the seat again to learn the live revision. Avoid idle polling.

Errors use a short `error` string. Status 400 indicates invalid input, 401 invalid credentials, 403 insufficient permission, 404 unknown method or path, 409 a match, content or revision conflict or a finished game, 413 an oversized body, 415 a wrong media type and 422 an illegal action.

Use fixed-length, uncompressed UTF-8 JSON up to 1,024 bytes. The server limits headers to 8 KiB, concurrent connections to eight and request time to five seconds. The local recording limit is 2,048 accepted decisions. Closing the host ends the session and invalidates both tokens. Keep this development harness on a trusted machine.
