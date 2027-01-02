import { withoutWebGL2, readSave } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { beginMission } from '../src/campaign';
import { choose } from '../src/bot';
import type { Match } from '../src/replay';

const complete = (game: Match) => {
  const pack = game.contentPack();
  while (!game.result) {
    const view = game.view();
    game.play({ seat: view.self, revision: view.revision, action: choose(pack, view).id });
  }
  return game;
};
const menu = (page: Page) => page.locator('#navbuttons [data-do=menu]').click();
const click = (page: Page, action: string) =>
  page.locator('#orbit [data-orbit="' + action + '"]').click();
const mission = (page: Page) => page.locator('#panel [data-do=campaign]').click();
const archive = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((k) => k.startsWith('command.stargazer.orbit.v1.'))
      .map((k) => localStorage.getItem(k)),
  );

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await menu(page);
});

test('start Broken Orbit, read a squad card and resume the same mission after refresh', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await mission(page);
  await expect(page.locator('#orbit h3')).toHaveText('Last Light');
  await page.locator('.orbit-crew summary').click();
  await expect(page.locator('.orbit-crew li')).toHaveCount(12);
  expect(await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  await click(page, 'start');
  await expect(page.locator('#hud .round')).toContainText('/ 04');
  const hand = await page.locator('.handcard').first().getAttribute('aria-label');
  if (!hand) throw Error('Missing hand card label');
  const before = await readSave(page);
  expect(before.position.tape.rules).toMatch(/^command\.duel\.orbit\.dock\./);
  await page.locator('#ticker [data-do=inspect]').click();
  await expect(page.locator('.read .face')).toContainText(hand.replace(/ · .*/, ''));
  await page.keyboard.press('Escape');
  await page.reload();
  await expect(page.locator('.handcard').first()).toHaveAttribute('aria-label', hand);
  expect((await readSave(page)).position).toEqual(before.position);
  await menu(page);
  await mission(page);
  await expect(page.locator('[data-orbit=resume]')).toBeVisible();
  await click(page, 'resume');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0');
});

test('a finished mission survives a new finale and a fork at an earlier order', async ({
  page,
}) => {
  const dock = complete(beginMission(undefined, 0));
  const junction = complete(beginMission(dock, 1));
  const almostDone = junction.snapshot(junction.length - 1).tape;
  await page.locator('#open').setInputFiles({
    name: 'switchyard.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(almostDone)),
  });
  await page.locator('#orders [data-kind=pass]').click();
  await page.locator('#veil [data-do=campaign]').click();
  await expect(page.locator('.orbit-result')).toContainText('5–4');
  await expect(page.locator('.orbit-next')).toContainText('Clear Skies');
  const original = await archive(page);
  expect(original).toHaveLength(1);
  await click(page, 'continue');
  expect((await readSave(page)).position.tape.rules).toContain('.lift.');
  await page.reload();
  await menu(page);
  await mission(page);
  await page.locator('.orbit-log summary').click();
  await click(page, 'record');
  await page.locator('.orbit-replay summary').click();
  await page.locator('#orbit-cursor').selectOption('84');
  await click(page, 'watch');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'replay');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '84');
  await menu(page);
  await mission(page);
  await page.locator('.orbit-replay summary').click();
  await page.locator('#orbit-cursor').selectOption('84');
  await click(page, 'fork');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'activation');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '84');
  await page.locator('[data-cell="19"]').press('Enter');
  const after = await readSave(page);
  expect(after.original?.tape).toEqual(junction.exportPrivate());
  expect(after.position.tape.steps[84]?.events[0]?.cell).toBe(19);
  expect(after.position.tape.parent?.revision).toBe(84);
  await page.reload();
  expect(await archive(page)).toEqual(original);
  expect((await readSave(page)).original?.tape).toEqual(junction.exportPrivate());
});
