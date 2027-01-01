# Signal Run

Open **Game menu → Signal Run**. Choose **Co-op** to play Response pilots A and C against one local commander controlling Security pilots B and D, or **2 vs 2** to pass one device between four people. The first team is selectable. All four pilots use Foundations units on a compact overhead map. You can play offline.

On each handoff, pass the device to the indicated pilot before selecting **Reveal**. The pilot is already selected. Tap a blue chevron to move immediately. Select a target with a crosshair or a friendly pilot with a plus to see the available orders, then choose the order. Hover, focus, or hold an order for its cost and effect. Use **Finish** to give up any unused actions.

## Winning together

- Each gold flag occupied at the end of a round adds 1 to its team's score. Scoring is simultaneous. At 4 points or after round 4, the higher score wins. Equal scores draw. Eliminating both opponents ends the operation immediately.
- Each living pilot takes one turn per round with 2 AP. Move once and fire once at most. Each order costs 1 AP except reactions and Finish. Defeated pilots leave the queue immediately. Surviving partners keep their own cards and turns.
- With Response first, the turn order rotates through ABCD, BCDA, CDAB and DABC. With Security first, it rotates through BADC, ADCB, DCBA and CBAD. Each pilot leads once if everyone survives.
- Walls block sight and movement. Other units block movement. The Drone may cross one low-cover tile per move without paying for that tile. Low cover reduces incoming damage by 1. **Guard** absorbs 1 on the next hit and expires at round end. A can **Protect** an adjacent partner with Guard. C can **Brace** as a first order for Guard and +1 range this turn. Guard never stacks. Every hit deals at least 1 damage.
- Each pilot gets one Field Repair and one Cover Protocol in a newly shuffled order, with only the top card available. Repair restores up to 2 HP to either friendly pilot. Cover can reduce a hit to either friendly pilot by 2 at no AP cost. The next support card becomes available when the first is spent.
- A shot pauses only if Cover could change the outcome. The target gets first refusal, then their living partner if eligible. A single use resolves the shot. The shooter keeps any remaining AP.

## Saving and privacy

Select **Signal Run → Resume** after refreshing. Team commands save in a separate local browser slot, `command.stargazer.team-ops`. Leaving the operation pauses the local controller. Returning starts with private information hidden. The handoff protects against casual viewing on a shared screen. Anyone with access to the browser's storage can inspect the full local recording.

## Rules boundary

`TeamMatch.view()` exposes the public position. A seat view adds its current support card and the living partner's stock count. Only the decision owner receives legal orders. The active shooter and decision owner can differ during a reaction. The local AI receives the same seat view as a player. The host must authorize callers before handing out a seat view or accepting a seat command.

`connection(seat, false)` pauses all orders and hides that live seat's private information until reconnection. Once every missing pilot returns, the same decision resumes with its existing revision. Defeated pilots cannot hold up play. Liveness is transient and separate from the deterministic command stream. This local exercise includes no network transport, ranked queue, or timeouts.

`command.team-ops/1` records the setup, a content fingerprint and revision-checked orders with state hashes. Loading replays each order against the rules. Hashes detect drift. They provide no authentication. Team saves are separate from the duel shelf. The rules share map geometry and card data with the duel, while initiative, action economy, private support and victory belong to this exercise. Existing `command.local/1` replays remain on the duel path.

Run `npx tsx --test tests/teams.test.ts` for the rules and legacy checks. After `npm run build`, run `npx playwright test e2e/teams.spec.ts` to exercise the staged Pages client offline.
