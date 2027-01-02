import { withoutWebGL2, readSave } from './browser';
import { parseManifest } from '../src/manifest';
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { readFile } from 'node:fs/promises';

const url = pathToFileURL(resolve('dist/Command.html')).href;
const menu = (p: Page) => p.click('#navbuttons [data-do=menu]');
const command = (p: Page, k: string) =>
  p
    .locator('[data-do="' + k + '"]:visible')
    .last()
    .click();
const select = (p: Page, field: string, v: string) => p.selectOption('[name=' + field + ']', v);
async function download(p: Page, selector: string) {
  const [file] = await Promise.all([p.waitForEvent('download'), p.click(selector)]);
  return readFile(await file.path(), 'utf8');
}
test('Windward Span switches content, plays in 3D and returns from training without losing its opening', async ({
  page: p,
}) => {
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.goto(url);
  await menu(p);
  await select(p, 'pack', 'command.cloudbreak');
  await expect(p.locator('#pack-info')).toContainText('7 × 5');
  for (const k of ['A', 'B'])
    expect(await p.locator('[name=deck' + k + '] option').allTextContents()).toEqual([
      'Kite Couriers',
      'Tide Fleet',
    ]);
  await p.fill('#seed', '2');
  await p.click('#setup button[type=submit]');
  await expect(p.locator('#game')).toHaveAttribute('data-pack', 'command.cloudbreak');
  await expect(p.locator('#projection .tile')).toHaveCount(35);
  await expect(p.locator('#stage canvas')).toHaveCount(1);
  await expect(p.locator('#right')).toContainText('First to 6 VP');
  await expect(p.locator('#hud')).toContainText('/ 06');
  const images = p.locator('#hand img');
  await expect(images).toHaveCount(4);
  await images.evaluateAll(async (imgs) =>
    Promise.all(imgs.map((i) => (i as HTMLImageElement).decode())),
  );
  expect(await images.first().getAttribute('src')).toMatch(/^data:image\/svg/);
  const original = await readSave(p);
  await menu(p);
  await command(p, 'sound');
  await expect(p.locator('#track-title')).toContainText('Effects only');
  await command(p, 'lessons');
  await p.click('[data-lesson-id=hold]');
  await expect(p.locator('#projection .tile')).toHaveCount(49);
  await menu(p);
  await command(p, 'exit-lesson');
  await expect(p.locator('#projection .tile')).toHaveCount(35);
  await expect(p.locator('#stage canvas')).toHaveCount(1);
  expect(await readSave(p)).toEqual(original);
  await command(p, 'manual');
  await expect(p.locator('.catalog button')).toHaveCount(13);
  await command(p, 'close');
  const tile = await p.locator('[data-legal=deploy]').nth(3).boundingBox();
  if (!tile) throw Error('Missing deployment tile');
  await p.mouse.click(tile.x + tile.width / 2, tile.y + tile.height / 2);
  await expect(p.locator('#game')).toHaveAttribute('data-revision', '2', { timeout: 12000 });
  await p.reload();
  await expect(p.locator('#game')).toHaveAttribute('data-revision', '2');
  await expect(p.locator('#projection .tile')).toHaveCount(35);
  expect(errors).toEqual([]);
});
test('A whole Cloudbreak match, new defense at 47, and saved parent on a rectangular board', async ({
  page: p,
}) => {
  await p.addInitScript(() => {
    const later = window.setTimeout.bind(window);
    window.setTimeout = ((h: TimerHandler, d?: number, ...args: unknown[]) =>
      later(h, d === 520 ? 5 : d, ...args)) as typeof window.setTimeout;
  });
  await p.addInitScript(withoutWebGL2);
  await p.goto(url);
  await menu(p);
  await select(p, 'pack', 'command.cloudbreak');
  await select(p, 'seatA', 'standard');
  await p.fill('#seed', '2');
  await p.click('#setup button[type=submit]');
  await expect(p.locator('#veil h2')).toHaveText('7 – 4', { timeout: 45000 });
  const original = await readSave(p);
  await command(p, 'replay');
  await p.locator('#scrub').evaluate((b: HTMLInputElement) => {
    b.value = '47';
    b.dispatchEvent(new Event('change'));
  });
  await command(p, 'fork');
  await command(p, 'as-A');
  await p.click('[data-order=decline]');
  await expect.poll(async () => (await readSave(p)).position.revision).toBeGreaterThan(47);
  await p.reload();
  const fork = await readSave(p);
  expect(fork.original).toEqual(original.position);
  expect(fork.position.tape.steps[47]).not.toEqual(original.position.tape.steps[47]);
  await menu(p);
  await command(p, 'compare');
  await expect(p.locator('#panel')).toContainText('D3');
});
test('Workshop edits, offline round trip, invalid inputs, saved draft isolation and portable recording', async ({
  page: p,
}) => {
  const errors: string[] = [];
  p.on('pageerror', (e) => errors.push(e.message));
  await p.addInitScript(withoutWebGL2);
  await p.goto(url);
  await menu(p);
  await command(p, 'workshop');
  const field = (k: string) => p.locator('[data-field="' + k + '"]');
  const edit = (k: string) => p.click('[data-edit=' + k + ']');
  const status = p.locator('#bench-status');
  await field('title').fill('Violet Fleet');
  await field('mapName').fill('Long Passage');
  await field('width').selectOption('5');
  await field('height').selectOption('8');
  await p.click('[data-brush=wall]');
  await p.click('[data-tile="0"]');
  await expect(status).toContainText('map.deployment.A');
  await p.click('[data-brush=floor]');
  await p.click('[data-tile="0"]');
  await p.click('[data-brush=cover]');
  await p.click('[data-tile="14"]');
  await p.click('[data-tab=cards]');
  await edit('copy');
  await field('name').fill('Flying Fox');
  await field('mov').fill('4');
  await p.click('[data-tab=decks]');
  await field('copies.kite.X1').fill('2');
  await edit('save');
  await expect(status).toContainText('Saved in this browser');
  const draft = parseManifest(await download(p, '[data-edit=export]'));
  expect(draft.cards['X1']).toMatchObject({ name: 'Flying Fox', mov: 4 });
  expect(draft.map.tiles[14]).toBe('cover');
  expect(draft.decks['kite']?.slice(-2)).toEqual(['X1', 'X1']);
  const inject = (data: Buffer) =>
    p.setInputFiles('#bench-file', {
      name: 'draft.json',
      mimeType: 'application/json',
      buffer: data,
    });
  await inject(Buffer.alloc(262145));
  await expect(status).toContainText('256 KiB');
  await inject(Buffer.from(JSON.stringify({ ...draft, script: 'alert(1)' })));
  await expect(status).toContainText('script');
  await inject(Buffer.from(JSON.stringify(draft)));
  await expect(status).toContainText('Imported locally');
  expect(parseManifest(await download(p, '[data-edit=export]'))).toEqual(draft);
  await edit('play');
  await expect(p.locator('#left h1')).toHaveText('Long Passage');
  await expect(p.locator('.tile')).toHaveCount(40);
  await p.locator('[data-legal=deploy]').first().click();
  await expect(p.locator('#game')).toHaveAttribute('data-revision', '2');
  const active = await readSave(p);
  expect(active.custom).toEqual(draft);
  await menu(p);
  const recording: unknown = JSON.parse(await download(p, '#panel [data-do=export]'));
  if (!recording || typeof recording !== 'object' || !('custom' in recording))
    throw Error('Missing recording pack');
  expect(recording.custom).toEqual(draft);
  await command(p, 'shelf');
  await p.click('#newslot button');
  await expect(p.locator('.slot')).toHaveCount(1);
  await p.evaluate(() => localStorage.removeItem('command.workshop.v1'));
  await p.reload();
  await expect(p.locator('#game')).toHaveAttribute('data-revision', '2');
  expect(await readSave(p)).toEqual(active);
  await menu(p);
  await select(p, 'pack', 'command.cloudbreak');
  await p.click('#setup button[type=submit]');
  await command(p, 'confirm');
  await menu(p);
  await p.setInputFiles('#open', {
    name: 'recording.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(recording)),
  });
  await expect(p.locator('#game')).toHaveAttribute('data-revision', '2');
  expect(await readSave(p)).toEqual(active);
  await menu(p);
  await command(p, 'shelf');
  await p.click('[data-entry=restore]');
  await expect(p.locator('#panel')).not.toBeVisible();
  expect((await readSave(p)).position).toEqual(active.position);
  expect(errors).toEqual([]);
});
