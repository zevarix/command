# Command Rooms

Play an unranked duel on one computer. Each browser profile has its own hand and sees the opponent’s card count, the public battle log and the board from its own side. No account or model key is required.

## Start a game

1. Extract **Command-Rooms.zip** and run `node rooms.mjs` in that folder with Node.js 22.13+ LTS or a newer LTS. Node 22 may display a warning about experimental SQLite support. From a source checkout, run `npm ci` and `npm run rooms`.
2. Open <http://127.0.0.1:4179/> in **two separate browser profiles**, such as Firefox and Chrome. Two tabs in the same profile share a seat. A private window works until you close the last private window. Keep the other player’s window out of view.
3. Pick the same pack and version. Foundations plays on Relay Station 07, Cloudbreak on Windward Span. Both use standard armor. The host shuffles each game. Custom packs stay in offline skirmish.
4. Select **Create room** and enter the code in the second window. Codes admit one opponent and expire after five minutes. Alternatively, choose **Find match** in both profiles to pair with the oldest compatible waiting player on this computer.
5. Pick a card, then a highlighted tile. A deployed unit can move next round. Select a ready unit to compare orders for free. The first order commits that unit. Spend its remaining AP or finish to hand over play. A defender may get a reaction mid-attack. Two consecutive passes score the sites.

In **3D view**, click a miniature to select it. The camera controls rotate, zoom, look straight down and reset. Switch to **2D grid** for a simple overhead board. It works without WebGL. In either view, use Tab to focus the board, arrow keys to explore tiles and Enter to select. Both views offer the same orders.

## Recover or leave

- Refresh the page in the same profile to reconnect. Ctrl+C stops the host. After a stop or crash, start it again with the same command, OS account and version, then return to the same address in each profile. Keep the browser’s session cookie. Clearing cookies or ending a private session loses that seat.
- **The five-minute clock keeps running during downtime.** A successful order starts a new clock. A timed-out duel ends without rating changes. The browser reads the current position after a network failure. If a move reached the host, its exact retry cannot spend the order twice.
- **Cancel** withdraws a waiting seat. **Leave match** ends a live game for both players after confirmation. Finished rooms remain available for five minutes unless both players leave.
- **Report** records conduct, stalling or a game bug once per seat. The local organizer sees a room ID, revision, seat, time and category in the terminal. Reports carry no automatic penalty. Avoid sharing console output.
- **Play offline** opens the solo game on this host. Its local save is separate from GitHub Pages and downloaded HTML. For independent play use **Command.html**.

## Local data and limits

The host saves private room data in `~/.command/rooms-v1.sqlite` in your home folder. Keep this file and its journal private. The host can reconstruct both hands. Browsers receive only their own seat’s view. Use a trusted computer. Other local processes or people with control of browser profiles can see private data. Cookies share a scope across ports. This server listens on IPv4 loopback. Do not tunnel it or expose it to a LAN or the internet.

The host accepts 64 sessions, four simultaneous rooms and **24 room admissions per database**. Cancelling a room spends one admission. Each admission reserves both seats. Restarting preserves those counts. Inactive lobby sessions expire after 30 minutes. Each seat can issue 120 commands and 240 reads per minute, including retries. A match ends at 512 engine decisions.

For a fresh local series, finish all games, stop every host, then move the closed database into a private archive. Restart to create an empty database. Players cannot reconnect to rooms in the archive. If a crash left a journal file, restart normally and shut down cleanly before archiving. See [Recovery](recovery.md) for details.

## Browser contract

- Navigate to the host root to establish an HttpOnly, SameSite=Strict session. A room ID or invite alone cannot restore a seat. Credentials stay out of URLs and JavaScript storage.
- `GET /room` returns the current seat’s view. A long read with `?since=<stamp>` wakes on a change or returns 204 after 15 seconds. Only the acting player receives legal choices and first-order previews.
- `POST /room` requires same-origin JSON up to 1,024 bytes. Include a room, revision and action ID for play. Add the unit ID for a first order. The host validates the activation and order together, appending two replay decisions or neither. An exact retry returns the current view. A conflicting action at that revision returns 409.
- The controller API runs separately on its own port with different credentials. Browser rooms expose no controller routes.
