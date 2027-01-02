// Publish only the split web client. The portable file and all test output stay outside this directory.
import {
  copyFileSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { pathToFileURL } from 'node:url';

// Both editions must use this exact set. Check raw size before reading or
// base64-encoding any clip, and reject directories and symbolic links.
export function audioPaths() {
  const names = ['array.mp3', 'burn.mp3', 'effects.mp3'];
  if (!lstatSync('dist/audio').isDirectory()) throw Error('Expected a regular audio directory');
  const entries = readdirSync('dist/audio');
  if (entries.length !== names.length || names.some((name) => !entries.includes(name))) {
    throw Error('Expected exactly these audio files: ' + names.join(', '));
  }
  const paths = names.map((name) => 'audio/' + name);
  let total = 0;
  for (const file of paths) {
    const entry = lstatSync('dist/' + file);
    if (!entry.isFile() || !entry.size) throw Error('Missing or empty audio file ' + file);
    total += entry.size;
  }
  if (total > 6 * 1024 * 1024) throw Error('Combined MP3 size exceeds 6 MiB');
  return paths;
}

function stagePages() {
  const site = 'artifacts/pages-site';
  const revision = process.env.GITHUB_SHA || 'local';
  if (!/^(?:local|[0-9a-f]{40})$/.test(revision)) throw Error('Unexpected web build revision');
  const audio = audioPaths();
  rmSync(site, { recursive: true, force: true });
  mkdirSync(site, { recursive: true });
  for (const [folder, allowed] of Object.entries({
    assets: /\.(?:js|css|woff2)$/,
    art: /\.jpg$/,
    icons: /\.svg$/,
  })) {
    mkdirSync(site + '/' + folder);
    for (const entry of readdirSync('dist/' + folder, { withFileTypes: true })) {
      if (!entry.isFile() || !allowed.test(entry.name))
        throw Error('Unexpected site file ' + entry.name);
      const file = '/' + folder + '/' + entry.name;
      copyFileSync('dist' + file, site + file);
    }
  }
  mkdirSync(site + '/audio');
  for (const file of audio) copyFileSync('dist/' + file, site + '/' + file);
  copyFileSync('dist/notices.txt', site + '/notices.txt');
  const html = readFileSync('dist/index.html', 'utf8');
  writeFileSync(
    site + '/index.html',
    html.replace('</head>', '  <meta name="command-revision" content="' + revision + '">\n</head>'),
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) stagePages();
