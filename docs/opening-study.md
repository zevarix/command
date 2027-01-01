# Should the second player get another command point?

**Keep both players at 5 CP.** In 512 Tactical self-play games using the current rules, the player who went first scored 51.95%. Giving the second player one more point at setup took that score to 41.60%. The bonus moved the result farther from an even split. It also increased the number of passes before the first scoring check.

## Matched games

Each row shows the first mover's wins, draws, losses and score. A win earns one point and a draw earns half. Changes are percentage points, with approximate 95% intervals across 128 different shuffles. Each row contains 512 pairs of games.

| First / second | Both start at 5 | Second starts at 6 | Paired score change | Change in VP margin |
| --- | --- | --- | --- | --- |
| Tactical / Tactical | 250 / 32 / 230 · 51.95% | 202 / 22 / 288 · 41.60% | −10.35 [−14.88, −5.82] | −0.88 |
| Cadet / Cadet | 239 / 17 / 256 · 48.34% | 219 / 21 / 272 · 44.82% | −3.52 [−7.28, +0.25] | −0.47 |
| Tactical / Cadet | 416 / 18 / 78 · 83.01% | 366 / 20 / 126 · 73.44% | −9.57 [−13.52, −5.62] | −0.93 |
| Cadet / Tactical | 93 / 24 / 395 · 20.51% | 83 / 11 / 418 · 17.29% | −3.22 [−6.39, −0.05] | −0.64 |

The mixed rows include the skill difference. Giving each difficulty equal turns at starting yielded 51.76% at 5/5 and 45.36% at 5/6, a paired change of −6.40 points [−8.96, −3.83]. The Tactical baseline interval spans 47.29%–56.62% and the Cadet baseline spans 45.00%–51.68%. The direction of the small initial advantage depends on the policy.

## What a sixth point buys

Arrows go from 5/5 to 5/6. Deployment and pass counts are round-one averages. A deployment is a unit or structure played directly from hand. Passes count both seats, including the final two that score the round. The D4 column counts the share of games where the original second player scored the center at the end of round two, after initiative switched.

| Pairing | Second player's deployments | Passes | Passes with another legal play | Second player scores D4 |
| --- | --- | --- | --- | --- |
| Tactical self-play | 1.50 → 1.86 | 2.25 → 2.41 | 0.58 → 0.59 | 57.03% → 58.20% |
| Cadet self-play | 1.48 → 1.80 | 2.26 → 2.43 | 0.58 → 0.58 | 29.69% → 32.23% |
| Mixed, both orders | 1.49 → 1.83 | 2.25 → 2.42 | 0.58 → 0.59 | 35.74% → 36.91% |

An extra deployment breaks a pass sequence. The player who passed can have to pass again. Tactical second players used ten different opening cards but deployed their first piece on column D in all 512 games under each budget. Cadet used twelve different opening cards, with 494 starts on D, 14 on E and four on G. Paying the extra point left those column counts unchanged.

### Opening lines reviewed by hand

These examples use Response in A and Security in B. They illustrate why an extra point can change later orders even when the first card stays the same.

- **Seed 129, Tactical, A first.** Security deployed a Grunt at D7 and a Drone Materializer at C7 in both games. With 6 CP, Lockdown Signal was still legal. Security passed and took the spare point into round two. Response won by six VP either way.
- **Seed 130, Tactical, B first.** Response deployed Breach Operator at D1. After Security passed, 5 CP left Response with two points and no affordable second unit. With 6 CP it added Response Operative at A1, forcing Security to pass again. A one-point Security win became a five-point Response win.
- **Seed 143, Cadet, A first.** Security put Agile Skirmisher at G7 in both runs. The bonus also bought Hover Drone at D7. At the second scoring check Response held D4 and Security held G4 in the bonus game. A one-point Response win became a draw.
- **Seed 182, Tactical, A first.** Two Grunts became Heavy Brute at D7 and a Grunt at A7. Response went from winning by three to losing by four. This seed and its reflection account for both Tactical self-play cases in which the second player changed the opening card.

Treat central openings and faction choice as follow-up questions. Response scored 53.13% against Security in Tactical self-play at 5/5, but 73.14% in Cadet self-play. Compare actual players' lane choices, repeated passes and early scores before adjusting card costs or starting income. These offline bot results cannot establish human balance.

## Reproduce

Use Node 22.24.0 and the repository dependencies. The [study script](../scripts/opening-study.ts) reads Foundations 0.1.0, Relay 07 v1, duel rules v1, content fingerprint `85e09edeeceee484`. Tactical maps to `standard` and Cadet to `easy`. The [published measurements](opening-study.json) omit the detailed logs. The last command produces the sixteen pairs for a single seed, with opening orders, final margins and state hashes.

```sh
npm ci
node_modules/.bin/tsx --test tests/opening-study.test.ts
node_modules/.bin/tsx scripts/opening-study.ts 129 128 > report.json
cmp docs/opening-study.json report.json
node_modules/.bin/tsx scripts/opening-study.ts 182 1 --details > seed-182.json
```

The 4,096 games use seeds 129–256, separate from the first 128 used to explore this bonus. Each policy order runs both deck assignments and both starting seats. The second game in every pair adds 1 CP to the second mover before the first decision. Both use identical deck shuffles and the same legal-action engine. The challenger exists only in memory. No alternate v1 replay is issued.

For each shuffle, average the paired changes across its four assignments, or eight for the combined mixed results. Report the mean of those 128 values plus or minus 1.96 sample standard errors. Mirrored positions share a shuffle. The intervals describe variation across this deterministic sample and have no correction for multiple comparisons.
