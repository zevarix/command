# Compare two controllers locally

Run from a checkout with Node and the project dependencies installed. No key, browser, online room or model service is required.

```sh
mkdir -p artifacts
npm run --silent controllers -- 25 275 > artifacts/duel.private.json
node -e 'const r = require("./artifacts/duel.private.json"); console.table([r.left, r.right]); console.table(r.games.map(g => [g.seed, g.first, g.seats.A, g.result?.winner, g.trace]))'
```

Pass 1–32 different decimal seeds between 0 and 4294967295. The default is 25. The first controller, Tactical, considers threats, follow-up moves and reactions. The second, Rush, heads directly for scoring tiles and takes available shots. Both use the [same local HTTP seat protocol](local-api.md) as an external bot. The runner creates a fresh loopback match for each game, reads the current decision owner's view, submits one validated action and checks the receipt before continuing. The owner can change mid-attack.

Each seed deals the same Response and Security decks four times. A starts twice and B starts twice. Within each pair the controllers exchange seats, so each plays both factions with and without initiative. Count these four games as one independent shuffle. All comparisons are unranked. They have no route into either ladder.

## Read a report

Keep the report private. With matching code and content its seeds and actions reproduce both hands. The runner never publishes it. Preserve the Git commit and the non-secret model versions assigned to left and right alongside the file. The report accepts no arbitrary adapter labels or raw payloads.

| Field | Interpretation |
| --- | --- |
| `content`, `pack`, `map`, `rules`, `protocol` | Compare only runs with matching definitions and protocol. |
| `left`, `right` | Wins, draws and losses from complete clean seed groups. The p95 time, decision count and failure counts include excluded games. |
| `games[].seats`, `first`, `result`, `vp` | Map seat A or B to a controller. A null result means the game stopped early. A null winner in a finished result means a draw. |
| `games[].decisions[]` | Revision, seat, controller, round, legal option count, accepted action ID and kind, elapsed milliseconds, optional usage, failure category, confirmed revision and resulting event kinds. IDs are specific to a revision. |
| `games[].trace` | Repeatability check over the content fingerprint, setup and accepted commands. Timings vary with load. This check carries no authority. |

A decision timer covers one invocation and reply validation, excluding HTTP transport. The default deadline is 1,000 ms and the supported range is 1–60,000 ms. The runner aborts a late request and ignores its reply. Invalid moves, stale revisions, exceptions and timeouts trigger a legal Pass, Finish or Decline. The row records what actually played and marks the failure. Any fault excludes the entire seed group. Transport failure or more than 1,024 decisions in a game stops the run. The CLI exits unsuccessfully on exclusions or errors.

For a reproducibility check on Foundations `85e09edeeceee484`, seeds 25 and 275 produced eight matches, 1,312 decisions and 31 defense choices. Tactical and Rush won four games each. The first game's trace was `0e5b3aa07a3eef70`. Two seeds are insufficient to conclude equal strength.

## Connect a player-owned controller

Use a local TypeScript entry point with `node --import tsx`. This example replaces Rush with a minimal adapter that prefers attacks, then takes the first legal option.

```ts
import { runControllers, type Controller } from './src/controllers/run'

const mine: Controller = {
  kind: 'local',
  request(view, signal, history) {
    signal.throwIfAborted()
    const choice = view.legal.find(a => a.kind === 'attack') ?? view.legal[0]
    return { seat: view.self, revision: view.revision, action: choice.id }
  },
}
const result = await runControllers({ seeds: [25], controllers: ['tactical', mine] })
console.log(result.scoredGames, result.left.wins, result.right.wins)
```

The trusted adapter receives a frozen seat observation, an abort signal and the public event history. It may return a promise. Use `view.legal` for action IDs and the matching local pack for public definitions. Only the seat's own hand is visible. To keep paired runs fair, start with fresh controller memory for each game and never share observations across seats. A valid reply may include `usage` with nonnegative integer `inputTokens` and `outputTokens` and a nonnegative finite `costUsd`. Missing telemetry remains unknown. Raw responses, exception messages and unrelated metadata are discarded.

The bundled CLI runs local policies only. For metered inference the owner must explicitly authorize the run, identify each metered adapter with `kind: 'paid'` and supply `paid: { allow: true, maxRequests: N }` to `runControllers`. The runner rejects a missing allowance or a limit outside 1–4,096 whole requests before contacting an adapter. Both seats, all games and all seeds share a single counter. It charges each invocation before it starts, including timeouts and failures. On the next required paid decision after exhaustion, `stopped` becomes `budget`, the incomplete seed is excluded and the run ends. Check `paidRequests` alongside `maxRequests`.

This ceiling counts adapter calls. A trusted adapter must issue at most one inference request per call, disable SDK retries, honor cancellation and enforce its own token and spending limits. Only run trusted code in process. A callback can otherwise ignore cancellation, block the event loop or make extra requests. Use a separate controlled process for untrusted models.

Keep any provider credential inside the owner's adapter. Do not put it in arguments, prompts, game messages, telemetry, logs or browser storage. Command supplies no provider SDK and reads no provider keys. Its temporary seat credentials stay in loopback authorization headers. Only accepted game actions travel back to the local match. Test the boundary, including simulated metering, without purchasing inference.

```sh
node --import tsx --test tests/controllers.test.ts
```
