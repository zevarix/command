import { test, expect } from '@playwright/test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const root = resolve('artifacts/pages-site');
const audioFiles = ['audio/array.mp3', 'audio/burn.mp3', 'audio/effects.mp3'];

test('Pages and the portable edition contain the same three audio files', () => {
  const files = readdirSync(resolve(root, 'audio'))
    .map((name) => 'audio/' + name)
    .sort();
  expect(files).toEqual(audioFiles);
  const html = readFileSync('dist/Command.html', 'utf8');
  const payload = /globalThis\.cmdAudio=(\{[^<]*\})<\/script>/.exec(html);
  expect(!!payload, 'Portable audio map').toBe(true);
  if (!payload?.[1]) throw Error('Missing portable audio map');
  const audio: unknown = JSON.parse(payload[1]);
  if (!audio || typeof audio !== 'object' || Array.isArray(audio))
    throw Error('Invalid portable audio map');
  expect(Object.keys(audio).sort()).toEqual(audioFiles.map((path) => './' + path));
  let total = 0;
  for (const path of audioFiles) {
    const source = readFileSync(resolve('public', path));
    expect(source.length, path).toBeGreaterThan(0);
    total += source.length;
    // Compare bytes without dumping large base64 payloads in failure reports.
    expect(readFileSync(resolve(root, path)).equals(source), 'Pages ' + path).toBe(true);
    expect(
      Reflect.get(audio, './' + path) === 'data:audio/mpeg;base64,' + source.toString('base64'),
      'Portable ' + path,
    ).toBe(true);
  }
  expect(total).toBeLessThanOrEqual(6 * 1024 * 1024);
});

test('Pages loads at the project subpath, shows its revision and waits for audio opt-in', async ({
  page,
}) => {
  const site = 'https://zevarix.github.io/command/';
  const files = new Set(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).map((s) => s.split(sep).join('/')),
  );
  expect(files.has('Command.html')).toBe(false);
  expect(files.has('notices.txt')).toBe(true);
  const errors: string[] = [];
  const audioRequests = new Set<string>();
  page.on('pageerror', (e) => errors.push(e.message));
  // Fulfill the exact published paths locally. No request reaches GitHub during tests.
  await page.route('**/*', async (route) => {
    const url = route.request().url().replace(/\?.*$/, '');
    const file = url === site ? 'index.html' : url.slice(site.length);
    if (!url.startsWith(site) || !files.has(file)) {
      errors.push(url);
      return route.abort();
    }
    if (file.startsWith('audio/')) audioRequests.add(file);
    await route.fulfill({ path: resolve(root, file) });
  });
  await page.goto(site);
  await expect(page.locator('.handcard')).toHaveCount(4);
  await page.locator('#navbuttons [data-do=manual]').click();
  await expect(page.locator('.catalog img')).toHaveCount(90);
  await page.locator('.catalog img').evaluateAll((imgs) =>
    Promise.all(
      imgs.map((img) => {
        const card = img as HTMLImageElement;
        card.loading = 'eager';
        return card.decode();
      }),
    ),
  );
  await page.reload();
  await expect(page.locator('.tile')).toHaveCount(49);
  const sha = process.env['GITHUB_SHA'];
  const revision = sha === undefined || sha === '' ? 'local' : sha;
  await expect(page.locator('meta[name="command-revision"]')).toHaveAttribute('content', revision);
  await page.locator('[data-do=menu]').click();
  await expect(page.locator('#panel')).toContainText('Web build ' + revision.slice(0, 7));
  expect([...audioRequests], 'No audio downloads during navigation or refresh').toEqual([]);
  await page.locator('#panel [data-do=rooms]').click();
  await expect(page.locator('.room-guide')).toContainText(
    'Public internet matchmaking is still closed',
  );
  await expect(page.locator('.room-guide a[download]')).toHaveAttribute(
    'href',
    /Command-Rooms\.zip$/,
  );
  await expect(page.locator('.room-guide a[href="./rooms/"]')).toBeVisible();
  await page.locator('#panel [data-do=menu]').click();
  await page.locator('#panel [data-do=sound]').click();
  await expect
    .poll(() => [...audioRequests].sort())
    .toEqual(['audio/array.mp3', 'audio/effects.mp3']);

  // Probe all three deployed URLs only after checking the client's lazy loading.
  const sizes = await page.evaluate(
    (paths) =>
      Promise.all(
        paths.map(async (path) => {
          const response = await fetch('./' + path);
          if (!response.ok) throw Error('Missing audio at ' + path);
          return (await response.arrayBuffer()).byteLength;
        }),
      ),
    audioFiles,
  );
  expect(sizes).toEqual(audioFiles.map((path) => readFileSync(resolve('public', path)).length));
  expect(errors).toEqual([]);
});

test('A shared trial link opens setup once and leaves an existing match playable', async ({
  page,
}) => {
  const site = 'https://zevarix.github.io/command/';
  await page.route('**/*', async (route) => {
    const url = route.request().url().replace(/\?.*$/, '');
    const file = url === site ? 'index.html' : url.slice(site.length);
    if (!url.startsWith(site)) return route.abort();
    await route.fulfill({ path: resolve(root, file) });
  });
  await page.goto(site + '?seed=275');
  await page.click('[data-hand="1"]');
  await page.locator('[data-cell="3"]').press('Enter');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '2');
  const saved = () => page.evaluate(() => localStorage.getItem('command.stargazer.autosave'));
  const before = await saved();
  expect(before).toBeTruthy();
  await page.goto(site + '?trial=1');
  await expect(page.locator('#setup [name=balance]')).toBeChecked();
  await expect(page.locator('#setup [name=turns]')).toHaveValue('full');
  await expect(page).toHaveURL(site);
  expect(await saved()).toBe(before);
  await page.reload();
  await expect(page.locator('#panel')).not.toBeVisible();
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '2');
  await expect(page.locator('#game')).toHaveAttribute('data-balance', 'false');
});
