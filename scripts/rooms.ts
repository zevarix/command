import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { startHost } from '../src/connected/host';
if (import.meta.url.endsWith('/rooms.mjs'))
  process.chdir(fileURLToPath(new URL('.', import.meta.url)));
for (const name of ['room-site', 'pages-site']) {
  if (!existsSync('artifacts/' + name + '/index.html'))
    throw Error('Missing client. Extract the entire room download or use npm run rooms.');
}
const [major = 0, minor = 0] = process.versions.node.split('.').map(Number);
if (major < 22 || (major === 22 && minor < 13) || (major === 23 && minor < 4))
  throw Error('Command Rooms requires node:sqlite. Use Node.js 22.13+ LTS or a newer LTS.');
const database = join(homedir(), '.command', 'rooms-v1.sqlite');
const host = await startHost({
  port: 4179,
  database,
  onReport: (r) => console.log('Local report', r),
});
console.log(
  'Command · Unranked rooms · Open in two separate browser profiles\n' + host.origin + '/',
);
console.log(
  'Saved locally in ~/.command/rooms-v1.sqlite · ' +
    host.rooms.usage().remaining +
    ' new rooms left.',
);
console.log(
  'Press Ctrl+C to stop. Restart and reconnect from the same profiles. Clocks keep running.',
);
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => void host.close());
