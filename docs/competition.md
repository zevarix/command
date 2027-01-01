# Closed competition

This is a local tournament authority for an organizer with a verified roster. It runs in Node and opens no network listener. Community rooms, invitations, solo games, campaign saves, benchmarks and public replays stay unranked. The public site neither issues identities nor accepts results.

## Try a paired AI series

Run these from the checkout with its dependencies installed.

```sh
npm run competition
node --import tsx --test tests/competition.test.ts
```

The [demo](../src/competition/demo.ts) pairs the bundled Tactical and Cadet controllers, plays both games to completion and prints adjudicated outcomes, decision counts and provisional ratings. Each new series has a fresh shuffle. No model, credentials or provider account are involved.

## Start a season

An organizer creates a [Competition](../src/competition/index.ts) for a single in-memory event with up to eight distinct, pre-approved IDs. The host must verify participants, control the clock and bind each seat to a trusted session. For AI play admit only audited, stateless controllers. Use a new versioned ID for a new policy. The paired shuffle assumes no information passes from the first game to the second. The built-in controllers meet this condition. Never run uploaded scripts with the host's privileges or grant a player access to the organizer object.

```ts
import { Competition, lock } from './src/competition'

const league = new Competition([
  { id: 'north', pool: 'human' }, { id: 'south', pool: 'human' },
])
const north = league.seat('north')
const south = league.seat('south')
north.join(lock)
south.join(lock)
const timer = setInterval(() => league.tick(), 250)

// Each participant gets only their own seat handle.
const turn = north.read()
if (turn.status === 'playing' && turn.view.self === turn.view.decision) {
  const { match, leg, view } = turn
  // Replace the first option with the player's selection.
  north.order({ match, leg, revision: view.revision, action: view.legal[0].id })
}

// Keep dispatching orders until the host settles the series.
// At the end of the event call clearInterval(timer).
```

Only the organizer can issue handles, signal connection events, inspect private evidence or resolve appeals. There is no self-enrollment and no API to upload a score, recording or starting position. The human pool tests use scripted orders. Public identity verification, supervision of human play, isolated third-party model execution and persistent rankings remain prerequisites for a public ladder. Restarting the process discards the season and all evidence. Resolve disputes before shutdown.

## Eligibility and scoring

- **Build** — Relay 07 v1, Foundations 0.1.0, Standard duel v1, Response in A and Security in B. The [season lock](../src/competition/leg.ts) pins SHA-256 digests of the resolved pack and engine sources with normalized line endings. Any mismatch blocks startup. Requalify changes against the replay fixtures and run the full suite before pinning a new season. These checks detect drift in a trusted installation. They do not establish the identity of a remote player.
- **Admission** — The exact season ticket is required. Extra settings, branches, exhibitions, alternate decks and custom content are refused. One entry per person or policy. The first eligible waiting opponent in the same pool gets the match. An unpaired entrant can cancel. Each pair meets at most once, including voided series. Neither seat selects its side, first mover or shuffle.
- **Series** — Humans play one game. AI plays two games with identical shuffles and swapped seats. Each game scores 1 for a win, ½ for a draw or 0 for a loss. A completed pair uses the mean. A forfeit ends the whole series as a loss, including in the second game.
- **Ratings** — Each pool starts independently at 1500. Ratings are provisional through two counted series. Each series updates Elo once, in close order. The first game's A participant gains the nearest integer to `24 × (score − 1 / (1 + 10^((ratingB − ratingA)/400)))`. B gets the opposite change. Pending and void results have no effect. Standings are recomputed from the closed series when a ruling changes.

## Clock and disputes

The authority takes time from a monotonic server clock. The deciding player has 90 seconds per order in human matches and 30 seconds in AI matches, including reactions. Only an accepted decision restarts the clock. Tell the organizer about a dropped connection with `league.connection(id, match, leg, false)`. Use `true` on return. A drop allows 20 seconds to rejoin, without extending the current decision deadline. A fourth drop in one game forfeits immediately. At the earliest deadline the responsible player forfeits. Identical deadlines for both seats produce an unrated no contest. Keep calling `tick()` while the participants are silent.

1. Use `league.results('human')` or `league.results('ai')` to find the closed series ID. These summaries omit shuffles, private hands, orders and snapshots.
2. Either participant may open one case for a series via `north.dispute(id, 'clock')`, with reason `clock`, `integrity` or `conduct`. The disputed series immediately leaves the standings pending review.
3. A trusted reviewer calls `league.review(id)` to replay every accepted order and connection event against the original clock. Check the decision owner and deadlines, the full engine transcript and the final verdict. This verification also runs before automatic settlement. The review contains hidden information. Keep it private.
4. Call `league.rule(id, 'confirm')` to validate the evidence again and reinstate the outcome, or `league.rule(id, 'void')` to exclude it permanently. A reviewer cannot assign a different winner. Rulings are final for that season.
