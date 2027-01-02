import { readSave, withoutWebGL2, writeStorage } from './browser';
import { expect, test, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { capture, saveKey } from '../src/autosave';
import { choose } from '../src/bot';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { skirmishPack, victoryOptions } from '../src/victory';

const pass = (page: Page) => page.click('#orders [data-kind=pass]');
const fits = async (page: Page) =>
  expect(await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );

async function reveal(page: Page, seat: string) {
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'hidden');
  await expect(page.locator('[data-hand]')).toHaveCount(0);
  await expect(page.locator('#veil h1')).toContainText('player ' + seat);
  await page.click('#veil [data-do=reveal]');
}

async function menu(page: Page) {
  await page.click('#navbuttons [data-do=menu]');
  await page.selectOption('[name=turns]', 'full');
  await page.selectOption('#setup [name=seatB]', 'human');
  await page.selectOption('#setup [name=initiative]', 'A');
  await page.fill('#seed', '3');
}

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
});

const tool = (page: Page, key: string) => page.locator('#tactics [data-do="' + key + '"]');
const tile = (page: Page, cell: number) =>
  page.locator('[data-cell="' + cell + '"]').press('Enter');
async function deploy(page: Page, card: string, cell: number) {
  await page.locator('[data-hand]').filter({ hasText: card }).first().click();
  await tile(page, cell);
}
async function commit(page: Page, count: number) {
  await tool(page, 'plan-review').click();
  await fits(page);
  const button = page.locator('.plan-review [data-do=commit-plan]');
  await expect(button).toContainText('Commit ' + count + ' order');
  await button.click();
}

test('Plan, edit and commit two deployments, then direct two units and undo without rolling back a handoff', async ({
  page,
}) => {
  test.setTimeout(90000);
  await menu(page);
  await page.fill('[name=rounds]', '2');
  await page.click('#setup [type=submit]');
  const game = page.locator('#game');
  const first = await readSave(page);
  await tool(page, 'plan').press('Enter');
  await deploy(page, 'Response Operative', 0);
  await deploy(page, 'Recon Specialist', 3);
  await expect(game).toHaveAttribute('data-revision', '0');
  await expect(page.locator('#ticker')).toContainText('Review your plan');
  await page.setViewportSize({ width: 1281, height: 800 });
  await tool(page, 'threats').click();
  const tools = await page.locator('#tactics').boundingBox();
  const phase = await page.locator('#turn-flow strong').boundingBox();
  expect(phase!.x + phase!.width).toBeLessThanOrEqual(tools!.x);
  expect(await readSave(page)).toEqual(first);
  await tool(page, 'plan-review').click();
  await page.click('[data-trim="1"]');
  await expect(tool(page, 'plan')).toContainText('1');
  await deploy(page, 'Recon Specialist', 3);
  await commit(page, 2);
  const second = await readSave(page);
  expect(second.position.revision).toBe(2);
  await expect(game).toHaveAttribute('data-planning', 'false');
  await pass(page);
  await expect(page.locator('#tactics button')).toHaveCount(0);
  await reveal(page, 'B');
  await expect(tool(page, 'undo')).toHaveAttribute('aria-disabled', 'true');
  await pass(page);
  await reveal(page, 'A');
  const third = await readSave(page);
  await tool(page, 'plan').click();
  for (const cell of [0, 3]) {
    await tile(page, cell);
    await tile(page, cell + 7);
    await page.click('#orders [data-kind=guard]');
  }
  expect(await readSave(page)).toEqual(third);
  await commit(page, 4);
  const fourth = await readSave(page);
  expect(fourth.position.revision).toBe(third.position.revision + 6);
  expect(
    Match.load(
      skirmishPack(pack, { ...victoryOptions(pack), rounds: 2 }, 'full'),
      fourth.position.tape,
    ).snapshot(),
  ).toEqual(fourth.position);
  await tool(page, 'undo').click();
  await page.keyboard.press('Control+z');
  expect((await readSave(page)).position.revision).toBe(third.position.revision + 3);
  await page.reload();
  await reveal(page, 'A');
  await expect(tool(page, 'undo')).toHaveAttribute('aria-disabled', 'true');
});

test('Discard, refresh and conflicting saves cannot publish a draft, even on a phone', async ({
  page,
}) => {
  await page.setViewportSize({ width: 360, height: 720 });
  await menu(page);
  await page.selectOption('#setup [name=seatB]', 'standard');
  await page.click('#setup [type=submit]');
  const initial = await readSave(page);
  for (const exit of ['discard', 'reload', 'conflict']) {
    await tool(page, 'plan').click();
    await deploy(page, 'Response Operative', 0);
    await tool(page, 'plan-review').click();
    await fits(page);
    if (exit === 'conflict') {
      const stale = { ...initial, modes: { A: 'human', B: 'cadet' } };
      await writeStorage(page, saveKey, JSON.stringify(stale));
      await page.click('[data-do=commit-plan]');
      await expect(page.locator('.plan-review [role=alert]')).not.toBeEmpty();
      expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(
        JSON.stringify(stale),
      );
      break;
    }
    if (exit === 'discard') await page.click('[data-do=discard-plan]');
    else await page.reload();
    await expect(page.locator('#game')).toHaveAttribute('data-planning', 'false');
    expect((await readSave(page)).position).toEqual(initial.position);
  }
});

test('A planned hit stops for the defender and hides the attacker’s choices', async ({ page }) => {
  const rules = skirmishPack(
    pack,
    { ...victoryOptions(pack), mode: 'elimination', rounds: 20 },
    'full',
    true,
  );
  const match = new Match(rules, setup(5));
  while (match.length < 19) {
    const v = match.view();
    match.play({ seat: v.self, revision: v.revision, action: choose(rules, v).id });
  }
  const start = capture({ game: match, modes: { A: 'human', B: 'human' } });
  await writeStorage(page, saveKey, JSON.stringify(start));
  await page.reload();
  await reveal(page, 'A');
  await tool(page, 'plan').click();
  await tile(page, match.view().legal.find((a) => a.autoGuard)!.cell!);
  await page.locator('#orders [data-kind=attack]').first().click();
  await page.locator('#orders [data-kind=guard], #orders [data-kind=finish]').first().click();
  await tool(page, 'plan-review').click();
  await expect(page.locator('.plan-review')).toContainText('Pause after this shot');
  await expect(page.locator('.plan-review .later')).toHaveCount(1);
  await page.click('[data-do=commit-plan]');
  await expect(page.locator('#tactics button')).toHaveCount(0);
  await reveal(page, 'B');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'reaction');
  expect((await readSave(page)).position.revision).toBe(20);
  await expect(tool(page, 'undo')).toHaveCount(0);
  await expect(tool(page, 'plan')).toHaveCount(0);
});
