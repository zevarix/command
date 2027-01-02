// Bundle a file:// edition for air-gapped local play. No browser origin or network required.
import { readModule } from './check-module.mjs';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { audioPaths } from './pages.mjs';
const audio = {};
for (const path of audioPaths()) {
  audio['./' + path] = 'data:audio/mpeg;base64,' + readFileSync('dist/' + path).toString('base64');
}
const read = (p) => readFileSync('dist/' + p, 'utf8');
const media = {};
for (const folder of ['art', 'icons']) {
  for (const file of readdirSync('dist/' + folder)) {
    const path = folder + '/' + file;
    media['./' + path] =
      'data:image/' +
      (file.endsWith('.jpg') ? 'jpeg' : 'svg+xml') +
      ';base64,' +
      readFileSync('dist/' + path).toString('base64');
  }
}
const html = read('index.html');
const css = html.match(/<link rel="stylesheet"[^>]*href="\.\/([^"]+)"[^>]*>/);
const js = html.match(/<script type="module"[^>]*src="\.\/([^"]+)"[^>]*><\/script>/);
if (!css || !js) throw Error('Expected a single stylesheet and module');
const code = readModule('dist/' + js[1]).replace(/<\/script/gi, '<\\/script');
const notes = read('notices.txt').replaceAll('&', '&amp;').replaceAll('<', '&lt;');
const output = html
  .replace(
    '</body>',
    '<template id="third-party-notices">Third-party software and fonts only.\n' +
      notes +
      '\n</template>\n</body>',
  )
  .replace(css[0], () => '<style>' + read(css[1]) + '</style>')
  .replace(
    js[0],
    () =>
      '<script>globalThis.cmdArt=' +
      JSON.stringify(media) +
      ';globalThis.cmdAudio=' +
      JSON.stringify(audio) +
      '</script><script type="module">' +
      code +
      '</script>',
  );
writeFileSync('dist/Command.html', output);
