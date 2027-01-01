# Command

[![Command checks](https://github.com/zevarix/command/actions/workflows/checks.yml/badge.svg)](https://github.com/zevarix/command/actions/workflows/checks.yml)

A free, offline 3D tactical card game and a setting-independent rules engine. The first pack, **S.T.A.R.G.A.Z.E.R.: Command**, puts Stargazer Response and Facility Security on opposite sides of Relay Station 07. Spend command points on cards, maneuver your squad and hold the three gold sites.

**[Play in your browser](https://zevarix.github.io/command/)** · [Download Command.html](https://github.com/zevarix/command/releases/download/v0.1.0-preview.3/Command.html) · [Try the Hold D4 replay](docs/lesson.md) · [Build from source](#build-from-source)

Bookmark the browser version. It saves each order locally, including AI moves. Refresh or reopen the page in the same browser profile to continue automatically. The game menu shows the save status and web build.

For offline play, open the downloaded file in a desktop browser. It includes the board, art, rules, soundtrack and computer opponents. Some browsers limit storage for local files, so keep a private recording for important matches. You can play without a server, login, internet connection or model key. This is a playable development preview.

![The Breach Operator at C3 has two actions, even with just one command point. Blue tiles show available moves.](docs/relay-station-07.jpg)

## Your first match

1. **Deploy** a unit from your hand on a glowing + tile. Try Recon Specialist on the middle tile of your home row. A new unit is ready next round.
2. **Compare moves** when the game selects a ready unit. Choose another miniature, use **Next unit**, or press **Q** and **E** to cycle. Previewing is free. Selecting a card also lets you preview its targets. Choose **Details** or the portrait to read the full card. Press **Esc** to return to the unit.
3. **Give an order** by selecting a blue tile to move or selecting a target and choosing an order such as **Attack** or **Mark**. Choose **Guard** to absorb one damage. Press **Protect** or **Repair** to help an adjacent ally. Clicking a miniature only changes the selection. Your first order commits the unit. Most units have two action points (AP). A unit can move once and attack once. You can give orders even at zero command points (CP).
4. **Pass** when you are done. Both players alternate one card, one unit or a pass at a time. Two consecutive passes score the round. A mobile piece on a gold site earns 1 victory point (VP). The center adds 1 CP next round. Bank up to 2 unused CP.
5. **Win** by reaching 8 VP or leading after eight rounds. Ties draw.

The menu offers two local players on one device, two computer difficulties, AI exhibition, faction selection, initiative and a repeatable seed. The field manual contains the rules, 20 playable designs including tokens, and 70 designs for exploration.

Drag to orbit, right-drag to pan and scroll or pinch to zoom. Use the grid button for an overhead view. Press 1–7 for cards. Tab to the board, use the arrow keys and press Enter to select. Browsers without WebGL can use the 2D board.

## Music and effects

Use the speaker beside **Game menu** to enable sound. The game starts silent on a fresh device. Open **Game menu** for separate music and effects levels. Your browser remembers the mix and waits for an interaction after refresh. Background tabs pause playback.

**The Quiet Array** plays through round five. **Burn Window** takes over in round six. The 15 effects distinguish selection, movement, attacks, damage, defense and results. A shot can leave a reaction pending. The impact follows the decision. The timeline stays quiet while scrubbing with music turned down.

## Recordings

Command keeps one match in this browser, including both hands, pending reactions and the original recording of an in-game branch. Pass-and-play always resumes behind the handoff screen. **Game menu → Clear local save** removes the match and resets the board. Starting a new match or opening a recording replaces the local save. The game asks first if a match is in progress.

Saves stay on the device. Clearing site data or closing a private browsing session can remove them. If storage is blocked or full, the game warns you. If a rules or content update makes a save incompatible, Command leaves it untouched. When available, **Save earlier recording** lets you keep the solo recording for a compatible build.

Use **Save private recording** to back up a solo game or move it between browsers, devices and the offline file. **Open recording** resumes an unfinished match with the chosen controllers. Finished games support playback, round jumps and **Take Command**, which starts an unranked branch at a decision you choose. The original stays available in the menu.

A private recording contains both hands and future draws. Keep it local during play. Shared-device play assumes trusted participants. The two included example games were generated with scripted players.

## Build from source

Use Node.js 22.24.0 and npm. From the project root run

```sh
npm ci
npm test
npm run build
```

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
- [Foundations](src/stargazer) provides card data, starter decks and preview designs. [The pack](src/pack.ts) supplies the map and duel rules.
- [Local seat API](docs/local-api.md) documents the opt-in, loopback-only controller interface. Run `npm run bench -- 64` for a built-in opponent comparison. Keep model keys in your own controller.
- [Campaign and milestones](https://github.com/zevarix/command/issues/1) track playable lessons, content tools and community play.
- A content workshop, teams, campaigns and online community and ranked play are future work. This preview supports local 1v1.

## Credits and licensing

The first pack includes Muse’s illustrations and symbols. The two original instrumental tracks and 15 effects were generated for this game with OpenAI Sound, then edited, leveled and assembled for playback. The board and figures are rendered with Three.js. Fonts are Barlow, Barlow Condensed and IBM Plex Mono. [Third-party notices](public/notices.txt) are included in the portable file.

The game is free to play. A reuse license for the original source, card content and artwork has not been selected yet. The third-party notices apply to their respective dependencies.
