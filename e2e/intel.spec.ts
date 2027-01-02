import { withoutWebGL2, writeStorage, readSave } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { capture, saveKey } from '../src/autosave';
import { choose } from '../src/bot';
import { loadManifest } from '../src/manifest';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { second } from '../src/second-pack';
import { skirmishPack, victoryOptions } from '../src/victory';

const file = pathToFileURL(resolve('dist/Command.html')).href;
const intel = (page: Page) => page.locator('[data-do=intel]');
const toggle = (page: Page) => page.locator('[data-do=threats]');
const reveal = (page: Page) => page.click('#veil [data-do=reveal]');
const save = async (page: Page) => (await readSave(page)).position.tape;
const shot = (page: Page) => page.locator('[data-cell="24"]');

async function resume(page: Page, wind: boolean) {
  const base = wind ? loadManifest(second) : pack;
  const settings = wind
    ? victoryOptions(base)
    : { ...victoryOptions(base), mode: 'elimination' as const, rounds: 20 };
  const rules = skirmishPack(base, settings, 'full', true);
  const game = new Match(rules, setup(wind ? 4 : 5, Object.keys(rules.decks), 'A'));
  while (game.length < (wind ? 9 : 19)) {
    const v = game.view();
    game.play({ revision: v.revision, seat: v.self, action: choose(rules, v).id });
  }
  const session = capture({ game, modes: { A: 'human', B: 'human' } });
  await page.context().setOffline(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto(file);
  await writeStorage(page, saveKey, JSON.stringify(session));
  await page.reload();
  await reveal(page);
  return game.exportPrivate();
}

test('Overhead threat inspection and forecast cost no orders, reveal no cards and clear on handoff', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  await page.addInitScript(withoutWebGL2);
  const original = await resume(page, false);
  await toggle(page).click();
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  const risk = page.locator('[data-cell="23"]');
  await expect(risk).toHaveAttribute('data-threat', 'now');
  await risk.focus();
  await expect(page.locator('#tooltip')).toContainText('Threat this round from');
  await shot(page).press('Enter');
  await expect(page.locator('#ticker')).toContainText('3 → 1 HP');
  await intel(page).click();
  const panel = page.locator('#panel');
  await expect(panel).toContainText('3 → 1 HP');
  await expect(panel).toContainText('Auto Guard −1');
  await expect(panel).toContainText('Cover Protocol if held');
  await expect(panel).toContainText('3 pieces · 11 HP');
  await expect(panel).toContainText('Threatened');
  await page.selectOption('#intel-cell', '23');
  await expect(page.locator('#intel-routes')).toContainText('Hover Drone · D4');
  await expect(page.locator('#intel-routes')).toContainText('C7 via C6');
  await expect(panel).not.toContainText('1 VP');
  expect(await panel.evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
  await page.keyboard.press('Escape');
  expect(await save(page)).toEqual(original);
  await page.click('#orders [data-kind=attack]');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'hidden');
  await expect(page.locator('[data-threat]')).toHaveCount(0);
  await reveal(page);
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'false');
  await intel(page).click();
  await expect(panel).toContainText('Your responses');
  await expect(panel).toContainText('Decline · 0 CP');
  await expect(panel).toContainText('Cover Protocol · 1 CP');
  await expect(panel).not.toContainText('if held');
  await expect(panel).not.toContainText('Guard −1 · Auto Guard');
  await page.click('#intel-toggle');
  await expect(toggle(page)).toHaveAttribute('aria-pressed', 'true');
  await page.click('#orders [data-kind=decline]');
  await reveal(page);
  await expect(shot(page).locator('.hp')).toContainText('1');
});

test('Windward 3D projects VP and next-round exposure without changing the deal', async ({
  page,
}) => {
  const original = await resume(page, true);
  await expect(page.locator('canvas.board-canvas')).toHaveCount(1);
  await expect(page.locator('.intel-glance')).toContainText('A 1 VP');
  await intel(page).click();
  await expect(page.locator('.intel-score')).toContainText('0 + 1 → 1 VP');
  await expect(page.locator('.intel-score')).toContainText('Hold the relay');
  await page.selectOption('#intel-cell', '17');
  await expect(page.locator('#intel-routes')).toContainText('After refresh');
  await page.click('#intel-toggle');
  await expect(page.locator('[data-cell="17"]')).toHaveAttribute('data-threat', 'now');
  await page.click('[data-do=cam-top]');
  await page.locator('[data-cell="17"]').focus();
  await expect(page.locator('#tooltip')).toContainText('Threat this round from');
  expect(await save(page)).toEqual(original);
  const finish = page.locator('#orders [data-kind=finish]');
  if (await finish.count()) await finish.click();
  await page.click('#orders [data-kind=pass]');
  await reveal(page);
  await toggle(page).click();
  await expect(page.locator('[data-threat=now]')).toHaveCount(0);
  await expect(page.locator('[data-threat=next]').first()).toBeAttached();
  await toggle(page).click();
  await expect(page.locator('[data-threat]')).toHaveCount(0);
});
