# Command pack format 1

A pack is one JSON object with two decks, one board and the faces for its cards. The [manifest reader](../src/manifest.ts) accepts text only. It never fetches a file, executes a script or asks for a model key. The rules engine, bot and replay reader consume the resulting `Pack` and have no dependency on a specific setting or renderer.

## Make a local example

After installing the repository dependencies, run this from the repository root. It creates an editable copy of [Cloudbreak](../src/second-pack.ts) with its own ID.

```sh
mkdir -p artifacts
node_modules/.bin/tsx -e "import {second} from './src/second-pack'; console.log(JSON.stringify({...second,id:'custom.windward'},null,2))" > artifacts/windward.json
```

Open the JSON in the Workshop. Try changing the movement of Gust Rider at `cards.K01.mov` or replacing a floor tile with cover. Keep a copy of the exact file used to start a game. Changing a name, faction, theme, card, deck order, tile or rule changes the replay fingerprint of a custom pack.

## Loading and identity

Use `parseManifest(raw)` on JSON text up to 262,144 UTF-8 bytes. Check the file size before reading, then validate the content even when the filename ends in `.json`. An untrusted pack must also pass `assertCustom(manifest)` with its own Workshop ID before use. Call `loadManifest(manifest)` to revalidate the edited object and get a detached copy for a match.

These are local, unranked skirmishes. The deck choice for each seat must exist in that same pack. Mirror matches are supported. A shared rules ID alone cannot establish that two packs use compatible cards, terrain, scoring, reactions, team policies or balance. Cross-pack decks remain unavailable. A content fingerprint detects changes. It does not authenticate an author, license content or qualify a pack for competition.

The [Foundations loader](../src/pack.ts) joins the [bundled manifest](../src/stargazer/manifest.json) with its local card faces, decks, faction names and preview catalog. This trusted path retains the original duel data and fingerprint `85e09edeeceee484`. No original recording needs a migration. The workshop cannot import its reserved ID, illustration paths or preview-only cards. New packs include `title`, `mapName`, `factions` and any chosen `audio` under `presentation` in their content identity.

## Top-level fields

| Field | Required value |
| --- | --- |
| `format` | `command.pack/1` |
| `id` | Workshop files use `custom.<slug>`. Bundled content has its own namespace. |
| `version` | String with one to three dot-separated numbers, each one to three digits. Start at `1.0.0`. |
| `title`, `mapName` | Display names of 1–40 characters each |
| `factions` | Two slug keys with 1–28 character labels. An optional `neutral` key names shared cards. |
| `cards` | Object of 1–32 playable definitions keyed by card ID |
| `decks` | Two arrays keyed by their respective faction slugs |
| `map` | Board and deployment data described below |
| `rules` | Duel profile described below |
| `audio` | Optional. Omit it for no pack theme. The only registered theme is `relay`. |

A slug starts with a lowercase ASCII letter and permits lowercase ASCII letters, digits and hyphens, up to 24 characters total. Each ID is local to its pack. Use names such as `kite` and `tide`. Duplicate JSON keys, reserved object keys such as `constructor`, `__proto__` and `prototype`, and unrecognized fields are rejected. Names and descriptions are plain text. Omit markup, control characters, URLs, double quotes, backslashes and backticks. Text lengths use JavaScript string length.

## Board and rules

`map.id` follows the slug convention with a 32-character maximum. `map.version` follows the pack version syntax. Both `width` and `height` must be integers from 4 through 9. `tiles` contains exactly width × height entries. Number cells from zero starting at A1. Count across the row first. On a seven-column board D3 is cell 17.

| Tile | Behavior |
| --- | --- |
| `floor` | Open terrain |
| `wall` | Blocks movement and sight |
| `cover` | Absorbs one damage on ordinary direct attacks |
| `objective` | Awards 1 VP at round end to its mobile holder |
| `relay` | Scores as an objective and adds 1 CP to the next round |

Use one to three scoring tiles in total, including at most one relay. `deployment.A` and `deployment.B` each contain one to width distinct indices on floor or cover. Deployment zones may not overlap. Every scoring site must be reachable from each deployment zone on the empty board by orthogonal movement.

Use this rules object. You can set `goal` and `rounds` independently to integers from 3 through 10. The other fields identify the supported duel profile. The game applies optional directional armor separately and records that choice.

```json
{
  "id": "command.duel", "version": "1",
  "goal": 6, "rounds": 6,
  "cap": 6, "tokenCap": 2, "income": 5, "bank": 2, "handCap": 7
}
```

## Card faces and effects

Use a unique uppercase ASCII letter followed by one to seven uppercase ASCII letters or digits as the key. Match `id` to that key and `faction` to a declared faction. A face contains a `name` (1–28 characters), `role` (1–32), `text` (1–280), `flavor` (0–100) and `art`. Set `art` to the empty string for the local fallback. Use integers for all six stats.

```json
{
  "id": "K01", "faction": "kite", "type": "unit",
  "name": "Gust Rider", "role": "Scout", "art": "",
  "cost": 2, "hp": 3, "atk": 1, "arm": 0, "mov": 3, "rng": 3,
  "effect": "mark",
  "text": "Mark a visible rival within 3 tiles for 1 AP.",
  "flavor": "Two flicks of the pennant mean a clear shot."
}
```

| Type | Cost | HP | ATK | ARM | MOV | RNG |
| --- | --- | --- | --- | --- | --- | --- |
| `unit` | 1–5 | 1–9 | 1–5 | 0–2 | 1–5 | 1–5 |
| `token` | 0 | 1–9 | 1–5 | 0–2 | 1–5 | 1–5 |
| `structure` | 1–5 | 1–9 | 0 | 0–2 | 0 | 0 |
| `tactic` | 1–5 | 0 | 0 | 0 | 0 | 0 |

Each `effect` selects one built-in target pattern. The printed description does not change the rules. Movement counts orthogonal steps. Direct attacks must pass both orthogonal distance and line of sight.

| Card type | Effect | Pattern |
| --- | --- | --- |
| Unit or token | `none`, `rush`, `hover`, `slow`, `disrupt` | Basic orders with the chosen passive movement or attack modifier |
| Unit or token | `protect`, `repair`, `link` | Adjacent ally. Link is a defensive reaction. |
| Unit or token | `mark` | Visible enemy within 3 tiles |
| Unit or token | `brace` | Self. Gain Guard and extend this turn’s shot by one tile. |
| Structure | `generate` | Create a token on an adjacent empty passable tile |
| Tactic | `cargo` | Create a token next to a mobile ally of the same faction |
| Tactic | `heal`, `spread`, `homing` | A damaged ally for healing, or a mobile attacking ally for a module |
| Tactic | `cover` | Reaction to an incoming direct hit |
| Tactic | `lockdown` | An empty passable tile next to a mobile ally, outside scoring and deployment tiles |

Only `generate` and `cargo` require a `creates` field. It must name a token of the same faction. Cargo also requires a mobile unit of that faction in its deck.

Each deck has 4–24 slots, up to four copies per card and a total budget of 60 CP. Count every copy toward the budget. Include at least two pieces, one of them a unit. Each slot must reference a unit, structure or tactic from that deck’s faction or the neutral pool. Tokens enter only through play.

## Reproduce a branching game

Run the portable rules tests with `node_modules/.bin/tsx --test tests/manifest*.test.ts`. The standalone [Cloudbreak test](../tests/manifest-play.test.ts) uses Windward Span, a 7 × 5 board, and also plays through a renamed 4 × 9 board. Neither scenario imports the Foundations pack.

For the example game use Standard armor, seed 2, Tactical on both sides, Kite Couriers first as A and Tide Fleet as B. At decision 47, Buoy Keeper shoots Harpoon Ace on D3. The following results include the subsequent choices of both bots.

| Reaction | Damage | Final A–B | Round | Decisions |
| --- | --- | --- | --- | --- |
| Reef the Sails | 1 | 7–4 | 5 | 95 |
| Decline | 2 | 5–7 | 6 | 112 |

Both branches replay independently. The original retains its recording, score and setup after the alternate line finishes.

## Why Gust Rider has range 3

Gust Rider can mark a target three tiles away. Giving its shot the same reach lets it follow up on its own mark. We also checked how this affects both factions with the built-in Tactical bot playing both sides.

For each seed, run the two deck assignments and both choices of first player. Replay those same four setups with the other range value. Repeat separately for Standard and directional armor. Only `cards.K01.rng` changes. Each row shows Kite wins, Tide wins and draws in that order.

| Armor | Seeds | Games per range | Range 2 | Range 3 |
| --- | --- | ---: | ---: | ---: |
| Standard | 0–31 | 128 | 51 / 71 / 6 | 57 / 61 / 10 |
| Standard | 32–127 | 384 | 172 / 191 / 21 | 183 / 181 / 20 |
| Directional | 0–31 | 128 | 51 / 73 / 4 | 54 / 63 / 11 |
| Directional | 32–127 | 384 | 152 / 206 / 26 | 173 / 187 / 24 |

We screened changes on the first 32 seeds and checked three candidates on the remaining 96. Range 3 brought faction results closer together in both sets. Initiative still matters with directional armor. At range 3, the first player won 324 of 512 directional games and 241 of 512 Standard games. The four games for each seed reuse card draws. These results describe one bot on one map and do not establish balance for humans or ranked play.
