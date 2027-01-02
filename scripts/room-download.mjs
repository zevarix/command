import { build } from 'esbuild';
import { copyFileSync, cpSync, mkdirSync, rmSync, readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';

const folder = 'artifacts/Command-Rooms';
rmSync(folder, { recursive: true, force: true });
mkdirSync(folder + '/artifacts', { recursive: true });
for (const client of ['room-site', 'pages-site']) {
  cpSync('artifacts/' + client, folder + '/artifacts/' + client, {
    recursive: true,
    filter: (source) => resolve(source) !== resolve('artifacts/pages-site/rooms'),
  });
}
await build({
  entryPoints: ['scripts/rooms.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  target: 'node22',
  outfile: folder + '/rooms.mjs',
});
copyFileSync('docs/rooms.md', folder + '/README.md');
copyFileSync('docs/recovery.md', folder + '/recovery.md');
const notices =
  readFileSync('public/notices.txt', 'utf8') +
  '\nesbuild (bundle helpers)\n\n' +
  readFileSync('node_modules/esbuild/LICENSE.md', 'utf8');
writeFileSync(folder + '/notices.txt', notices);
writeFileSync(
  folder + '/START-HERE.txt',
  `Command Rooms

1. Extract this whole folder and keep the files together.
2. Run node rooms.mjs here using Node.js 22.13+ LTS or a newer LTS.
3. Open http://127.0.0.1:4179/ in two different browser profiles.
4. Choose the same content pack in both. Create a room and share its code,
   or select Find match in both browsers. These matches are unranked.

No account or key required. Use 2D grid for an overhead view.
Ctrl+C stops the local host. Start it again with the same command and
reconnect from the same profiles. Five-minute clocks keep running.
Keep ~/.command/rooms-v1.sqlite private. See README.md for room limits.
`,
);
