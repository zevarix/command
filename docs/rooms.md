# Command Rooms

Two players can face off on one computer with separate browser profiles. Each sees a tactical map from their own side, their own hand, the opponent's card count and the recent public action log. This is an unranked, local preview. The host has no access to your offline save, model accounts or browser credentials for other sites.

## Play

1. Extract **Command-Rooms.zip**. Open a terminal in that folder and run `node rooms.mjs` using Node.js 22 or newer. If you are working from a source checkout, run `npm ci` then `npm run rooms` instead.
2. Open <http://127.0.0.1:4179/> in **two separate browser profiles**. For example, use one normal window and one private window, or Firefox and Chrome. Two ordinary tabs share a seat. Keep the other player's window out of view.
3. Pick the same pack and version. Foundations plays on Relay Station 07, Cloudbreak on Windward Span. Both use standard armor. The host shuffles for each game. Custom packs stay in offline skirmish.
4. For a private game, select **Create room** and enter its code in the second window. A code admits one opponent and expires after five minutes. For community play, choose **Find match** on both profiles. The host pairs the oldest compatible waiting room. This queue only contains players connected to this computer.
5. Pick a card, then a highlighted tile. A deployed unit can move next round. Select a ready unit to compare orders for free. Your first order commits that unit. Spend its remaining AP or finish to hand over play. A defender may get a reaction mid-attack. Two passes in a row score the sites.

## Recover or leave

- Refresh or reopen the address in the same profile while the host is running. A lost connection does not pause the five-minute decision clock. After a network failure the browser reads the current position before allowing another command. A timed-out duel ends without ratings.
- **Cancel** withdraws a waiting seat. **Leave match** ends a live game for both players after confirmation. Finished rooms stay available for five minutes unless both players leave.
- **Report** records conduct, stalling or a game bug once per seat. The local organizer sees a room ID, revision, seat, time and category in the terminal. Reports have no automatic penalty. There is no remote moderation service. Avoid sharing console output.
- **Play offline** opens the full 3D game on the host origin. Its local save is separate from GitHub Pages and a downloaded HTML file. The host must stay open for that copy to reload. For independent play use **Command.html**. Stop the room host with Ctrl+C.

## Trust and limits

Use a trusted computer. The Node process owns both hands and the random deal. It keeps rooms in memory and listens only on IPv4 loopback. Stopping it erases room state. Browser profiles are a convenience for honest local players. A person controlling this computer, its other local services or its browser profiles could see private data. Cookies are scoped by host and path, not by port. Do not tunnel or expose this development server to the LAN or the internet.

The server accepts at most 64 sessions and four rooms at a time, with 24 new rooms per process. A cancelled room uses one admission. An admission reserves both seats. The fifth simultaneous room gets a link to offline play. Lobby sessions with no room expire after 30 minutes. Each seat has a limit of 120 commands and 240 reads per minute, including retries. A match ends at 512 engine decisions.

## Browser contract

- Navigate to the host root to establish an HttpOnly, SameSite=Strict session. A seat comes from the session. A room ID or invite alone never restores a seat. No credentials in URLs or JavaScript storage.
- `GET /room` returns a [seat projection](../src/connected/wire.ts). A long read with `?since=<stamp>` wakes on a change or returns 204 after 15 seconds. Each reply includes the latest public events, never a private replay. Only the acting player receives legal choices and first-order previews.
- `POST /room` requires same-origin JSON up to 1,024 bytes. Send a room, revision and action ID for play. Include the unit ID for a first order. The host validates the activation and order together, appending two replay decisions or neither. An exact retry returns the current view. A different action at that revision returns 409. No client-selected seat, setup, seed, replay, clock, match result or rating is accepted.
- The [controller interface](local-api.md) runs separately on its own port with different credentials. Browser rooms never expose its routes. The [capacity exercise](capacity.md), [benchmark](controllers.md) and [closed tournament](competition.md) are independent local tools.
