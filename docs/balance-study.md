# Full Command balance study

[Issue #43](https://github.com/zevarix/command/issues/43) asks how much the opening side matters when a player can command a whole team. Here Tactical plays both sides. A human trial is still needed. The [earlier study](opening-study.md) covered alternating turns.

## Try the rules

Choose **Balance trial** for a Full Command skirmish with standard armor. The opening player stays first each round.

- **Relay Station 07, victory points** gives the second player 6 CP at setup. The first player starts with 5.
- **Windward Span, victory points** gives the second player 7 CP at setup. Both players deploy in columns B, C, E and F of their home row throughout the match. Movement stays open across all columns.
- **Elimination** keeps equal starting CP and the original deployment zones. The second player gets one automatic Guard **for the entire match**. The first direct attack that would deal at least 2 damage to an unguarded piece loses 1 damage before reactions. An existing Guard preserves the charge. Splash damage stays the same.

The CP bonuses only affect the opening. Normal income, banking and relay credit continue. Relay used an 8 VP target and 8 rounds. Windward used 6 VP and 6 rounds. Both boards used a 20-round limit for Elimination.

## Tactical playtest

Tactical looks ahead to threats from exhausted units that will be ready next round. It accounts for automatic Guard before choosing a target. The study uses this policy on **both** sides with and without the experimental rules to isolate their effect. In normal play, switching the trial off also restores Preview 8 Tactical.

Counts show **first wins / second wins / draws**. First share awards half a win for a draw. The shift measures the change in percentage points with an approximate 95% margin across paired shuffles. The fresh Elimination sample uses 160 new shuffles chosen after selecting the single-use Guard rule and before running this check.

| Scenario | Control | Trial | First share | Paired shift |
| --- | --- | --- | --- | --- |
| Relay · VP | 814 / 514 / 80 | 680 / 650 / 78 | 60.7% → 51.1% | -9.6 ± 3.3 |
| Windward · VP | 1196 / 179 / 33 | 674 / 648 / 86 | 86.1% → 50.9% | -35.2 ± 3.2 |
| Relay · Elimination | 174 / 146 / 0 | 160 / 160 / 0 | 54.4% → 50.0% | -4.4 ± 8.4 |
| Windward · Elimination | 206 / 114 / 0 | 176 / 144 / 0 | 64.4% → 55.0% | -9.4 ± 4.9 |
| Relay · Elimination (fresh) | 340 / 292 / 8 | 338 / 286 / 16 | 53.8% → 54.1% | +0.3 ± 5.8 |
| Windward · Elimination (fresh) | 424 / 216 / 0 | 370 / 270 / 0 | 66.3% → 57.8% | -8.4 ± 3.8 |

On both boards the VP changes brought first share near 51%. Elimination was less clear. In the fresh sample, Guard reduced early casualties for the second player on both boards. Relay's win split barely changed. Windward still favored going first, and Tide Fleet won 454 of 640 matches with the trial enabled. Those faction and turn-order results need separate attention.

### Who won and what it cost

Seat wins count A / B, regardless of which seat started. Factions are Response / Security on Relay and Kite / Tide on Windward. Early losses count pieces removed per match through round 3, including tokens, for the first / second player. Rounds are mean match length.

| Scenario | Preset | Seat wins | Faction wins | Draw rate | Early losses | Rounds |
| --- | --- | --- | --- | --- | --- | --- |
| Relay · VP | Off | 664 / 664 | 664 / 664 | 5.7% | 0.49 / 0.17 | 7.0 |
| Relay · VP | On | 665 / 665 | 702 / 628 | 5.5% | 0.59 / 0.23 | 7.0 |
| Windward · VP | Off | 684 / 691 | 766 / 609 | 2.3% | 0.63 / 0.67 | 4.7 |
| Windward · VP | On | 635 / 687 | 752 / 570 | 6.1% | 1.06 / 0.57 | 5.4 |
| Relay · Elimination | Off | 160 / 160 | 110 / 210 | 0.0% | 0.78 / 0.46 | 18.6 |
| Relay · Elimination | On | 160 / 160 | 124 / 196 | 0.0% | 0.81 / 0.23 | 18.8 |
| Windward · Elimination | Off | 132 / 188 | 98 / 222 | 0.0% | 1.17 / 0.65 | 9.7 |
| Windward · Elimination | On | 130 / 190 | 90 / 230 | 0.0% | 1.33 / 0.48 | 9.7 |
| Relay · Elimination (fresh) | Off | 316 / 316 | 242 / 390 | 1.3% | 0.76 / 0.44 | 18.2 |
| Relay · Elimination (fresh) | On | 312 / 312 | 234 / 390 | 2.5% | 0.78 / 0.26 | 18.5 |
| Windward · Elimination (fresh) | Off | 266 / 374 | 206 / 434 | 0.0% | 1.24 / 0.68 | 9.7 |
| Windward · Elimination (fresh) | On | 262 / 378 | 186 / 454 | 0.0% | 1.38 / 0.49 | 9.7 |

### Why Guard only fires once

We also tested refreshing the charge every round with the **same** forecasting bot. On the original 80 Elimination shuffles the second player won more than two thirds of the games on each board. These comparisons reuse the corresponding controls above. The runner labels this experiment `per-round`.

| Scenario | Control | Trial | First share | Paired shift |
| --- | --- | --- | --- | --- |
| Relay · Elimination | 174 / 146 / 0 | 84 / 230 / 6 | 54.4% → 27.2% | -27.2 ± 9.6 |
| Windward · Elimination | 206 / 114 / 0 | 105 / 215 / 0 | 64.4% → 32.8% | -31.6 ± 5.6 |

## Reproducing the original experiments

Both sides here use Preview 8 Tactical. In the original Elimination test the simulation added Guard after the bot picked a target, once per round. Even a redundant Guard spent the allowance. Changing the policy and how Guard works changes the size of the opening advantage. Compare rows within each table.

| Scenario | Control | Trial | First share | Paired shift |
| --- | --- | --- | --- | --- |
| Relay · VP | 796 / 530 / 82 | 664 / 652 / 92 | 59.4% → 50.4% | -9.0 ± 3.2 |
| Windward · VP | 1197 / 177 / 34 | 706 / 629 / 73 | 86.2% → 52.7% | -33.5 ± 2.9 |
| Relay · Elimination | 284 / 32 / 4 | 162 / 146 / 12 | 89.4% → 52.5% | -36.9 ± 7.1 |
| Windward · Elimination | 257 / 63 / 0 | 168 / 152 / 0 | 80.3% → 52.5% | -27.8 ± 5.2 |
| Relay · Directional VP | 230 / 236 / 46 | 204 / 274 / 34 | 49.4% → 43.2% | -6.3 ± 4.9 |
| Windward · Directional VP | 198 / 289 / 25 | 151 / 331 / 30 | 41.1% → 32.4% | -8.7 ± 5.1 |

Directional rows apply the same map-specific VP changes with directional armor enabled. The bonus pushed both boards toward a second-player advantage. The playable preset is limited to standard armor.

## Run locally

After `npm ci`, the default command is a 208-game smoke test using two shuffles per comparison. Use the full run for the tables. No server, keys or personal recordings are needed.

```sh
npm run --silent study:balance
npm run --silent study:balance -- --full
npm run --silent study:balance -- --full --pairs > balance.jsonl
```

Use `--historical` or `--forecast` to restrict the run to one policy. The full run simulates 19,072 matches and emits one JSON summary per comparison. With `--pairs`, each preceding detail line records the seed and both groups of four results. In each group `swap: false` assigns Response or Kite to A. A swap puts that deck in B. Each deck plays from both seats in both initiative orders. The seed fixes the shuffle for each deck across all four games.

The [runner](../scripts/balance-study.ts) combines the two VP seed lists of lengths 160 and 192 from #43. Elimination uses the original 80 shuffles plus a fresh sample (`holdout`) generated with `(Math.imul(i, 2246822519) + 9387126) >>> 0` for 1 through 160. Directional uses seeds 1001–1128.

The four results per shuffle form one observation. We compute a score for each shuffle, then calculate the sample standard deviation of the scores and report 1.96 times that deviation divided by the square root of the shuffle count. For the paired shift we first subtract the control score from the trial score for each shuffle. The margin reflects variation across shuffles under these fixed strategies. The two-shuffle smoke run is only a wiring check.

## Human check

After a trial, choose **Swap sides** to keep the deal, decks, rules and opening seat fixed while trading who controls each side. For two humans, exchange seats before revealing the next hand. Use **Download notes** before starting the next game to save how well you could set up combinations and respond to threats. Keep private recordings local because they contain both hands and future cards.
