# Command

[![Command checks](https://github.com/zevarix/command/actions/workflows/checks.yml/badge.svg)](https://github.com/zevarix/command/actions/workflows/checks.yml)

A free, offline 3D tactical card game and a setting-independent rules engine. The first pack, **S.T.A.R.G.A.Z.E.R.: Command**, puts Stargazer Response and Facility Security on opposite sides of Relay Station 07. Spend command points on cards, maneuver your squad and hold the three gold sites.

**[Play in your browser](https://zevarix.github.io/command/)** · [Download Command.html](https://github.com/zevarix/command/releases/download/v0.1.0-preview.10/Command.html) · [Practice Hold D4](docs/lesson.md) · [Build from source](#build-from-source)

Bookmark the browser version. It saves each order locally, including AI moves. Refresh or reopen the page in the same browser profile to continue automatically. The game menu shows the save status and web build.

**[The Art of Command](docs/art-of-command.md)** adds an optional tactical advisor, threat maps, damage and score forecasts, Full Command planning, local Undo, and replay alternatives. Try four new opponents or Adaptive in the game menu, or compare their play in the offline Balance Laboratory.

**Try Full Command** in **Game menu → Turn order**. Play affordable cards and command your ready units in any order, then choose **End turn**. Each piece can act once per round. Newly deployed pieces wait until next round. **Reinforce & Order** lets you deploy and then order one ready unit. **Alternating** keeps the original card-or-unit turns. Both new modes are local skirmish experiments. On Windward Span, Full Command can strongly favor the first player.

**[Try the balance changes](https://zevarix.github.io/command/?trial=1)** in **Game menu → Balance trial → Start new match**. The shortcut selects Full Command and standard armor for a local duel. To keep the same deal after a game, use **Customize rematch → Full Command → Balance trial**. Existing saves and replays keep their original rules.

| Victory rule | What changes in the trial |
| --- | --- |
| Relay Station 07 · VP | The second player starts with 6 CP. |
| Windward Span · VP | The second player starts with 7 CP. Both sides deploy only in B, C, E and F. All movement routes stay open. |
| Elimination · either map | Both open with 5 CP. Once per match, the second side automatically blocks 1 damage from the first direct hit of 2 or more against an unguarded unit. Normal deployment zones apply. |

The VP bonus applies once. Normal income and banking continue. The trial’s Tactical AI considers threats from units that will refresh before firing. Select the round counter to check the active rules. After a trial, choose **Swap sides** to keep the opening seat, decks and shuffle while exchanging controllers. In hotseat, trade places. You can download optional notes on combos and counterplay before swapping. Nothing is uploaded. [See the paired study and known imbalances](docs/balance-study.md).

**[Review a finished duel](docs/debrief.md)** to see how sites, losses and reinforcements changed the outcome. Try a decision again or customize a rematch with the same deal.

For offline play, open the downloaded file in a desktop browser. It includes the board, art, rules, soundtrack and computer opponents. Some browsers limit storage for local files, so keep a private recording for important matches. You can play without a server, login, internet connection or model key. This is a playable development preview.

![The Breach Operator at C3 has two actions, even with just one command point. Blue tiles show available moves.](docs/relay-station-07.jpg)

## Change the win condition

Open **Game menu → Local skirmish → Victory rules** for either bundled duel. Choose a 1–30 VP target and a 1–20 round limit, or try **Elimination**. In Elimination, remove the enemy force by round end after both sides have deployed. Two consecutive passes end a round. A player with no pieces can still regroup if they have reinforcements but lack CP or need a draw. At the round limit, most surviving pieces wins. Break ties by total HP, then draw. Troops, drones and structures count. The relay still supplies CP, and sites award no VP.

On a finished duel, choose **Customize rematch** to try new rules with the same deal. A mission rematch keeps the squad and starts a separate practice skirmish. The original mission result stays in the campaign archive. Online and local rooms use standard rules.

## Connected Command

**[Download Command Rooms](https://github.com/zevarix/command/releases/download/v0.1.0-preview.10/Command-Rooms.zip)** for a local browser duel. Extract the folder and run `node rooms.mjs` with Node.js 22.13 or newer. Open the printed address in two browser profiles on that computer, choose the same pack and share an invite or select **Find match** in both. Refresh in the same profile to reconnect. [Room guide](docs/rooms.md)

Both players get a 3D view facing their own side, with an overhead grid available at any time. Restart the local host in the same operating system account to recover a room. Five-minute deadlines keep running. [Local recovery](docs/recovery.md)

[Private online pilot](docs/pilot.md) supports invited accounts during controlled tests. Public internet matchmaking is closed. The regular game and local rooms require no account or remote service. All play is unranked.

- [Capacity](docs/capacity.md) measures four simultaneous games and closes admission when the available budget falls short.
- [Controller comparison](docs/controllers.md) runs Tactical and Rush through the same local API on matched shuffles. Try `npm run controllers -- 25 275`. Keep the output private.
- [Closed competition](docs/competition.md) separates human and AI results for an organizer-approved roster. Try `npm run competition` for a paired AI series.

## Practice

Open **Game menu → Practice → Hold D4**. A Heavy Brute is about to hit your scout. Spend 1 CP on Cover Protocol or decline, then inspect the damage and relay control. Choose **Retry** to change the order and **Compare outcomes** to see where the example replays diverge. The remaining drills teach deployment, initiative and scoring. Exit returns to the waiting match. Reload in the same tab to resume a drill during solo play.

## Packs and squads

Open **Game menu** to choose a match. These options work offline.

- **Content pack → Cloudbreak** puts the Kite Couriers and Tide Fleet over Windward Span. Fly the 7 × 5 board to six VP. Try seed 2, A first and both seats set to Tactical. Watch the replay, scrub to decision 47 and choose **Take Command → Play seat A vs AI**. Decline the defense and see if you can still save the Harpoon Ace.
- **[Broken Orbit](docs/campaign.md)** takes a squad of twelve named operators through three battles. Survivors improve. Losses carry over. Control of D4 at the end of The Switchyard decides which rescue route opens. Revisit a decision from the mission archive to play the other ending while keeping the original report.
- **[Signal Run](docs/teams.md)** gives four pilots a compact tactical board with shared scoring and private support cards. Pass the device between four players, or take on the local AI with a teammate. Use **Signal Run → Resume** to continue a team game. It has its own local save.
- **[Workshop](docs/pack-format.md)** starts with a separate copy of Cloudbreak. Paint terrain, choose the victory target and edit faction names. Under **Card editor**, duplicate a card to make a new design and give it an effect. Add copies under **Decks**. **Save draft** keeps one editable pack in this browser. **Export JSON** backs it up before you import another. **Play pack** starts a solo match. The saved draft is also available in the skirmish picker.

Custom matches keep their original pack data in recordings, shelf copies and autosaves. Later edits cannot change those games. Share the exported pack to share a design. Recordings include private hands and future draws. The workshop accepts validated JSON up to 256 KiB, built-in effects and generated card faces. It cannot load scripts or external files. Each match draws from one pack. Cloudbreak and custom skirmishes are unranked.

## Your first match

These steps use **Alternating**, the default turn order. For longer turns, choose **Full Command** or **Reinforce & Order** before starting. [Compare the three options](docs/debrief.md#try-the-same-deal-with-a-different-turn-order)

1. **Deploy** a unit from your hand on a glowing + tile. Try the selected unit on the middle tile of your home row. A new unit is ready next round.
2. **Compare moves** when the game selects a ready unit. Choose another miniature, use **Next unit**, or press **Q** and **E** to cycle. Previewing is free. Selecting a card also lets you preview its targets. Choose **Details** or the portrait to read the full card. Press **Esc** to return to the unit.
3. **Give an order** by selecting a blue tile to move or selecting a target and choosing an order such as **Attack** or **Mark**. Choose **Guard** to absorb one damage. Press **Protect** or **Repair** to help an adjacent ally. Clicking a miniature only changes the selection. Your first order commits the unit. Most units have two action points (AP). A unit can move once and attack once. You can give orders even at zero command points (CP).
4. **Pass** when you are done. Both players alternate one card, one unit or a pass at a time. Two consecutive passes score the round. A mobile piece on a gold site earns 1 victory point (VP). The center adds 1 CP next round. Bank up to 2 unused CP.
5. **Win** by reaching 8 VP or leading after eight rounds. Ties draw.

**Watch the turn bar** above the board. Playing a card gives the opponent a turn immediately. Ordering a unit keeps you in control until you spend its last AP or choose **Finish**. A reaction pauses the attack. It does not start another turn.

**Hover, focus or hold an order** for its cost and effect. A shield means **Guard**, which reduces the next hit this round by 1, to a minimum of 1. A Support Specialist can choose **Brace** for the same 1 AP. It adds Guard and extends the next shot this turn by one tile. Look for a shield with a crosshair. Shoot with the remaining AP.

**Game menu → Armor → Directional · Test** adds a free facing choice after a mobile unit acts. North points toward row 7. Direct shots from the front deal 1 less damage, sides and exact diagonals deal 1 more, and rear shots deal 2 more. Structures and splash damage are unchanged. Standard remains the default. Each replay keeps its rules.

New matches and rematches shuffle both decks. Leave **Seed** blank to shuffle, or enter the same number with the same decks to repeat a deal. Refresh restores your game, including the original opening hand. Practice uses fixed positions.

The menu also offers two local players on one device, two computer difficulties, AI exhibition, faction selection and initiative. The Foundations field manual contains the rules, 20 playable designs including tokens, and 70 designs for exploration.

Drag to orbit, right-drag to pan and scroll or pinch to zoom. Use the grid button for an overhead view. Press 1–7 for cards. Tab to the board, use the arrow keys and press Enter to select. Browsers without WebGL can use the 2D board.

Hold a tile on a touchscreen to read its terrain and available orders. Symbols distinguish movement (›), attacks (◎), abilities (★) and deployment (+). Keyboard shortcuts are **G** for grid, **H** for hand, **O** for orders and **I** for details or a hint.

With a standard gamepad, press a button to connect. Use the D-pad or left stick to move focus, A to choose, B to go back, X for orders, Y for details, and the bumpers to cycle ready units. Left trigger focuses the hand and right trigger focuses the board. Menu opens settings and View shows controls. Some browsers need a click or keypress to start sound.

## Music and effects

Use the speaker beside **Game menu** to enable sound. The game starts silent on a fresh device. Open **Game menu** for separate music and effects levels. Your browser remembers the mix and waits for an interaction after refresh. Background tabs pause playback.

For Relay Station, **The Quiet Array** plays through round five. **Burn Window** takes over in round six. The 15 effects distinguish selection, movement, attacks, damage, defense and results. A shot can leave a reaction pending. The impact follows the decision. The timeline stays quiet while scrubbing with music turned down. Cloudbreak uses effects only. Workshop authors can select the Relay Station score.

## Saves and recordings

Command autosaves the active match in this browser, including both hands, pending reactions and the original recording of an in-game branch. Pass-and-play always resumes behind the handoff screen. **Game menu → Clear local save** removes the match and resets the board. Starting a new match or opening a recording replaces the local save. The game asks first if a match is in progress.

**Game menu → Save shelf** keeps named copies of skirmishes, practice attempts and replay branches. Restore a copy to play from that position. The shelf preserves the displaced match and leaves the copy intact. Choose **Export** to back up a slot, including its parent replay when available, and **Import copy** to add it to another shelf. Unfinished hotseat copies stay local. Removing a copy leaves the active match alone. Use one playing tab at a time. The game checks for changed saves before writing, but simultaneous edits are not transactional.

Saves stay on the device. Clearing site data or closing a private browsing session can remove them. If storage is blocked or full, the game warns you. If a rules or content update makes a save incompatible, Command leaves it untouched. When available, **Save earlier recording** lets you keep the solo recording for a compatible build.

Use **Save private recording** to back up a solo game or move it between browsers, devices and the offline file. **Open recording** resumes an unfinished match with the chosen controllers. Finished games support playback, round jumps and **Take Command**, which starts an unranked branch at a decision you choose. The original stays available in the menu.

For a branch created with **Take Command**, choose **Game menu → Compare branches**. The shared decision comes from the validated orders. Switch between the next order and latest positions to compare HP, CP, VP and relay control. Returning to the parent keeps a copy of the current branch on the shelf.

A private recording contains both hands and future draws. Keep it local during play. Shared-device play assumes trusted participants. The two included example games were generated with scripted players.

## Balance study

[4,096 games in 2,048 matched pairs](docs/opening-study.md) tested an extra command point for the second player. The published duel rules keep both seats at 5 CP.

## Build from source

Use Node.js 22.24.0 and npm. From the project root run

```sh
npm ci
npm run typecheck
npm run lint
npm run format:check
npm test
npm run build
```

The app, scripts and tests use TypeScript 7 with strict indexed access, exact optional
properties, unused declaration and control flow checks. The build also runs the type checker.
ESLint checks JavaScript and applies the recommended and stylistic type-aware rules to
TypeScript with zero warnings allowed.

One `npm ci` installs both compiler versions using
[Microsoft’s package aliases](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/).
The `@typescript/native` alias provides TypeScript 7’s `tsc` for builds.
The `typescript` alias provides the TypeScript 6 API for ESLint and the separate `tsc6` command.
Check them with `npx tsc --version` and `npx tsc6 --version`.

ESLint uses the default project service in CI. To try the
[experimental native backend](https://typescript-eslint.io/blog/native-typescript-backends/)
locally, change `projectService: true` to `projectService: { EXPERIMENTAL_backend: 'tsgo' }`
in `eslint.config.mjs` and run `npm run lint`. Keep both aliases installed.

Run `npm run lint:fix` for safe automatic fixes and `npm run format` for Prettier.
Review the diff before committing. Pack data, reference recordings, generated results and
lockfiles keep their own formats. Even whitespace changes to the ranked source files require
[build qualification](docs/competition.md) against the replay fixtures and full suite.

Open `dist/Command.html` for a portable copy, or run `npm run dev` for local development. The output under `dist/` is generated. The build also stages a smaller static website in `artifacts/pages-site/`. After the checks on `main` pass, GitHub Actions publishes that directory to Pages. Pull requests test the same project path without deploying.

To exercise the portable file in Chromium, run

```sh
npx playwright install chromium
npm run accept
node e2e/guidance.cjs
node e2e/guidance.cjs --three-ready
node e2e/independent.cjs
node e2e/layout.cjs
node e2e/shield-link.cjs
```

## Engine and content

- [Rules](src/engine.ts), [legal choices](src/rules/choices.ts) and [types](src/types.ts) define the deterministic match. The browser and AI consume seat-specific observations. Selecting a miniature previews its legal orders without advancing the match.
- [Recordings](src/replay.ts) retain versioned decisions and support branching. The first order records the unit choice and order together, preserving older replay boundaries.
- [Foundations](src/stargazer) provides card data, starter decks and preview designs. [The manifest](src/stargazer/manifest.json) supplies the map and duel rules. See the [pack contract](docs/pack-format.md) and [second pack](src/second-pack.ts).
- [Local seat API](docs/local-api.md) documents the opt-in, loopback-only controller interface. Run `npm run bench -- 64` for a built-in opponent comparison. Keep model keys in your own controller.
- [Campaign and milestones](https://github.com/zevarix/command/issues/1) track playable lessons, content tools and community play.
- [Room host](src/connected/host.ts) serves only local browsers. A public internet service and persistent ladders remain future work.

## Credits and licensing

The first pack includes Muse’s illustrations and symbols. The two original instrumental tracks and 15 effects were generated for this game with OpenAI Sound, then edited, leveled and assembled for playback. The board and figures are rendered with Three.js. Fonts are Barlow, Barlow Condensed and IBM Plex Mono. [Third-party notices](public/notices.txt) are included in the portable file.

The game is free to play. A reuse license for the original source, card content and artwork has not been selected yet. The [licensing inventory](docs/licensing.md) separates pending maintainer decisions from existing third-party terms. The notices ship in the web and offline builds.
