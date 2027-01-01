# Broken Orbit

Open **Game menu → Broken Orbit → Start Last Light**. You lead Stargazer Response against Facility Security in three local battles. Each uses the duel board, alternating orders, Tactical opponent and standard armor. At the end of each battle, choose **Mission report**. You can continue after a win, draw or loss.

| Stage | Mission | VP target | Round limit | First move | Route |
| --- | --- | --- | --- | --- | --- |
| 1 | Last Light | 4 | 4 | You | Cross the docking beacons to The Switchyard. |
| 2 | The Switchyard | 5 | 5 | Security | Hold the center relay D4 at the final score to open Clear Skies. Otherwise take Service Tunnel. |
| 3 | Clear Skies | 5 | 5 | You | Secure the exposed gantries for the rescue tug. |
| 3 | Service Tunnel | 4 | 5 | Security | Approach D4 from C4 or E4 and escape by shuttle. |

The second mission tests two things independently. The score decides who won the battle. Possession of D4 decides the escape route. A last-minute move can change both.

## Keep your crew alive

Open **Squad roster** in the campaign panel to review the twelve named operators. Even two copies of the same unit have distinct identities. Kite and Swift are both scouts, for example, but losing Swift leaves Kite's rank intact.

- **Ready** is the starting rank. An operator held in reserve keeps their current rank.
- **Veteran** earns +1 maximum HP by surviving a mission on the board.
- **Elite** keeps the HP bonus and gains +1 ATK after surviving a second deployment in a later mission.
- **Lost** removes that operator from future draws on this path. If fewer than two remain, temporary escorts fill the opening-hand requirement. Relief never inherits an operator's ID or earns rank.

New missions restore HP, clear tactical effects and shuffle the remaining deck. A **New run** starts with the entire original roster. Skirmishes and other campaigns keep their own card definitions.

## Revisit an order

1. Open **Game menu → Broken Orbit → Mission archive** and select a completed report.
2. Open **Round debrief** to see which sites scored in each round. You can inspect a report or compare two recorded paths without replacing your current game.
3. Choose **Watch** to replay a suggested decision or **Try** to branch from it. To pick a different order, return to the report and expand **Replay or change an order**. **Branch here** gives you control immediately before the selected order.
4. Finish the branch. Its report, losses and next mission occupy their own path. **Compare branches** shows the last shared decision, the first round that scored differently and the two routes. Select **Original report** to return to the earlier path.

A comparison needs a matching original recording in the archive or attached to the saved branch. A single imported branch can still be watched and played without that original.

**Customize rematch** starts a separate skirmish. Try elimination or a different VP target without changing the campaign roster or route. Even if you choose the same target and round limit, this rematch and its branches stay outside the mission archive. Use **Game menu → Save shelf** to keep a named copy.

The game keeps the current battle in the usual local autosave. Starting or revisiting a campaign battle first preserves the displaced match on the save shelf. You can recover a paused battle there. The mission archive keeps a separate private recording for each distinct completed line. Clearing site data removes local progress. Export a private recording or shelf copy before moving browsers. A single recording carries its starting roster and decisions, while earlier reports remain separate files. These recordings reveal future draws.

## Recording and verification

[Campaign rules](../src/campaign.ts) derive mission data from the bundled Foundations pack. A versioned rules key identifies the map, the twelve roster states in K01–K12 order and the preceding mission's recording ID. The opening uses `root`. The duel engine validates the pack fingerprint and replays the orders to derive the result. No server, executable extension or separately downloaded pack is required. These are local, unranked games. A recording cannot prove the history of a run on another device.

The archive uses one `command.stargazer.orbit.v1.` storage key per recording ID. A replay branch points to its source at the chosen decision. Completed paths stay available until browser storage is cleared. Incompatible or damaged entries stay untouched. If the browser blocks or fills storage, keep a private export before leaving the game.

Run the deterministic tests, then build the portable game and run the offline browser checks.

```sh
node_modules/.bin/tsx --test tests/campaign.test.ts tests/compare.test.ts tests/victory.test.ts
npm run build
node_modules/.bin/playwright test e2e/campaign.spec.ts e2e/lineage.spec.ts
```

The regression scenario uses Tactical orders for both sides, with seeds 0 and 1 for the first two missions. Swift moves to D4 at decision 84 in The Switchyard. Response wins 5–4 and opens Clear Skies. Changing the move to F3 and resuming Tactical play produces a 4–5 loss, costs Swift and opens Service Tunnel. Both finales finish with seed 2. The test verifies that all five reports remain available and the original recording stays unchanged. Normal play draws a fresh random seed per mission.
