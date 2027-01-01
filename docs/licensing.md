# Credits, provenance and licensing decisions

**Command is free to play. Reuse terms for the project’s code, examples and game assets are still pending.** Public release of the game, including Muse’s pack and art, was approved. This page records sources and choices for review. It grants no additional permissions. Third-party components keep their existing terms.

## Where each part came from

| Material | Source and scope | Decision still needed |
| --- | --- | --- |
| Engine, tools and interface | Project implementation of the TypeScript rules, bots, recordings, local controller interface, WebGL client, procedural board and figures, tests and build scripts. | Choose a software license and identify files that also embed game text. |
| Foundations setting and cards | [S.T.A.R.G.A.Z.E.R. data](../src/stargazer) adapted from Muse’s supplied collection. The game uses 20 playable definitions including tokens, 70 previews, two starter decks and the Relay Station 07 map. | Confirm who may license the setting, names, card text and adaptations. Address branding separately. |
| Illustrations and symbols | Muse supplied [90 card illustrations and the card back](../public/art) and [19 SVG symbols](../public/icons). The [board screenshot](relay-station-07.jpg) includes game assets. | Obtain an explicit decision on redistribution and adaptation, including the credits for each asset group. |
| Music and effects | Generated for this game with OpenAI Sound, then edited, leveled and assembled for playback. [The Quiet Array](../public/audio/array.mp3) and [Burn Window](../public/audio/burn.mp3) are the two instrumental loops. A [single MP3](../public/audio/effects.mp3) holds [15 timed effects](../src/stargazer/audio.json). | Review applicable generation terms and the rights available for redistribution and remixing before promising any license. |
| Example pack | [Cloudbreak](../src/second-pack.ts) is a new example created for Command with its own card text, crews, decks and map. It uses [procedural emblems](../src/presentation.ts), requests no music and can use the client’s shared effects. | Choose explicit example-data terms so authors know what they can copy into their own packs. |
| Examples and studies | [Duel recordings](../tests/fixtures) and the [opening study](opening-study.md) come from running Command. Recordings can contain Foundations names and event text. | Check embedded material before licensing documentation, recordings or datasets. |

## Existing third-party licenses

The [notices file](../public/notices.txt) includes the exact versions, authors and license texts from the installed packages.

- Three.js is distributed under MIT. We also carry the MIT notices for Vite and Rolldown helpers used in the browser build.
- Fontsource supplies Barlow, Barlow Condensed and IBM Plex Mono under the [SIL Open Font License 1.1](https://openfontlicense.org/open-font-license-official-text/). IBM identifies “Plex” as a Reserved Font Name. Preserve the notices and check the naming conditions before distributing a modified font.
- The [lockfile](../package-lock.json) records build and test dependencies. Review their own terms if redistributing those tools.

## Choices for the maintainers

These options are proposals. A decision on one row leaves the other rows open.

| Scope | Suggested starting point | Alternative and tradeoff |
| --- | --- | --- |
| Reusable engine, client, tools and tests | [Apache-2.0](https://www.apache.org/licenses/LICENSE-2.0) offers a scoped contributor patent grant. Preserve required notices and mark changed files. | [MIT](https://opensource.org/license/mit) has a short notice and permission requirement and no express patent grant. |
| Cloudbreak data, original examples and documentation | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) for cleared text and media. Credit creators, link the terms and indicate changes. Keep software examples under the software license. | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) adds a share-alike condition when sharing adaptations. |
| Foundations text, artwork and audio | Keep separate decisions for each group until rights and attribution are confirmed. Provide an asset-free distribution path for the reusable core. | Offer CC BY 4.0 or CC BY-SA 4.0 only for specifically cleared works. Record exclusions for branding and other material. |
| Future hosted service | Use the engine license for straightforward shared development. | Consider [AGPL-3.0-only, section 13](https://opensource.org/license/agpl-3.0) if users interacting remotely with a modified service should be offered its corresponding source. Review integration with the engine first. |

Before announcing a license, confirm the applicable rights, mark the file boundaries, record attribution and exceptions, and publish the approved license texts. Review mixed files such as lessons and game-specific tests individually.

**Before accepting community packs**, ask for a source and author credit for each component, relevant permissions, modifications and chosen terms. Confirm that the contributor may submit the material under those terms. A [Developer Certificate of Origin](https://developercertificate.org/) sign-off is one possible way to record that confirmation once licenses are chosen. Local [Workshop validation](pack-format.md) checks the data format only. Importing a pack neither publishes it nor verifies rights.

## Verify both builds

```sh
npm ci
node scripts/notices.mjs --check
npm run build
npm run accept -- e2e/notices.spec.ts
```

After a dependency change, regenerate with `node scripts/notices.mjs` and review the diff, including any new runtime code or font. Pages serves [notices.txt](https://zevarix.github.io/command/notices.txt) beside the game. The portable `Command.html` embeds the same text in the `third-party-notices` template. To read it offline, open the HTML source and search for that ID. The build test checks both copies against the versioned file.
