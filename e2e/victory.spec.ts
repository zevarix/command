import { withoutWebGL2, readSave } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { beginMission } from '../src/campaign';
import { choose } from '../src/bot';

const slot = async (page: Page) => (await readSave(page)).position.tape;
const archive = (page: Page) =>
  page.evaluate(() =>
    Object.keys(localStorage)
      .filter((key) => key.startsWith('command.stargazer.orbit.v1.'))
      .map((key) => localStorage.getItem(key)),
  );
const reveal = (page: Page) => page.locator('[data-do=reveal]').click();
const pass = (page: Page) => page.locator('#orders [data-kind=pass]').click();
const fits = async (page: Page) =>
  expect(await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await page.click('[data-do=menu]');
});

test('local victory settings respect pack defaults, input bounds, armor and refresh', async ({
  page,
}) => {
  const goal = page.locator('[name=goal]'),
    rounds = page.locator('[name=rounds]');
  await expect(goal).toHaveValue('8');
  await page.selectOption('[name=pack]', 'command.cloudbreak');
  await expect(goal).toHaveValue('6');
  await expect(rounds).toHaveValue('6');
  await goal.fill('31');
  await page.click('#setup [type=submit]');
  await expect(goal).toBeFocused();
  await goal.fill('3');
  await rounds.fill('1');
  await page.selectOption('[name=armor]', 'facing');
  await page.selectOption('[name=seatB]', 'human');
  await page.click('#setup [type=submit]');
  await expect(page.locator('#right')).toContainText('First to 3 VP');
  await expect(page.locator('#hud .round')).toContainText('/ 01');
  await page.click('#hud .round');
  await expect(page.locator('.victory-info')).toContainText('round 1 ends');
  await page.keyboard.press('Escape');
  await pass(page);
  await page.reload();
  await reveal(page);
  expect((await slot(page)).rules).toContain('.skirmish.vp.3.1.facing@1');
  await pass(page);
  await expect(page.locator('#veil')).toContainText('Draw');
  await expect(page.locator('#veil')).toContainText('Target 3 VP · Round cap 1');
});

test('Elimination counts survivors, describes the second pass and keeps VP off the result', async ({
  page,
}) => {
  await page.fill('#seed', '17');
  await page.selectOption('[name=seatB]', 'human');
  await page.selectOption('[name=victory]', 'elimination');
  await expect(page.locator('[name=goal]')).toBeHidden();
  await expect(page.locator('[name=rounds]')).toHaveValue('20');
  await page.fill('[name=rounds]', '1');
  await page.click('#setup [type=submit]');
  await expect(page.locator('[data-cell="21"]')).toHaveAccessibleName(/Inactive site/);
  await expect(page.locator('[data-cell="24"]')).toHaveAccessibleName(/Relay · \+1 CP/);
  await page.click('[data-do=manual]');
  await expect(page.locator('.lessons')).toContainText('Elimination');
  await expect(page.locator('.lessons')).toContainText('total HP');
  await page.keyboard.press('Escape');
  await page.locator('[data-legal=deploy]').first().press('Enter');
  await reveal(page);
  await expect(page.locator('.commander.A .score')).toContainText('1 in play');
  await pass(page);
  await reveal(page);
  await expect(page.locator('#orders [data-kind=pass]')).toHaveAttribute('data-tip', /elimination/);
  await pass(page);
  await expect(page.locator('#veil')).toContainText('More pieces');
  await expect(page.locator('#veil')).toContainText('Stargazer Response wins');
  await expect(page.locator('#veil')).not.toContainText(' VP');
  await page.reload();
  await expect(page.locator('#veil')).toContainText('Elimination');
});

test('customize a defeated Last Light on a narrow display without changing the mission archive', async ({
  page,
}) => {
  await page.setViewportSize({ width: 320, height: 568 });
  const game = beginMission(undefined, 0);
  while (!game.result) {
    const view = game.view();
    const order =
      view.self === 'A'
        ? view.legal.find((a) => a.kind === 'pass')!
        : choose(game.contentPack(), view);
    game.play({ seat: view.self, revision: view.revision, action: order.id });
  }
  expect(game.result.winner).toBe('B');
  const original = game.exportPrivate();
  await page.locator('#open').setInputFiles({
    name: 'loss.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(original)),
  });
  await page.click('[data-do=return]');
  const before = await archive(page);
  expect(before).toHaveLength(1);
  await page.click('#veil [data-do=customize]');
  await expect(page.locator('#rematch')).toContainText('Last Light');
  await expect(page.locator('#rematch')).toContainText('Campaign progress stays unchanged');
  await expect(page.locator('[name=goal]')).toHaveValue('4');
  await fits(page);
  await page.selectOption('[name=victory]', 'elimination');
  await page.fill('[name=rounds]', '1');
  await fits(page);
  await page.click('#rematch [type=submit]');
  const rematch = await slot(page);
  expect(rematch.setup).toEqual(original.setup);
  expect(rematch.rules).toContain('.orbit.dock.');
  expect(rematch.rules).toContain('.skirmish.elimination.');
  await page.reload();
  await expect(page.locator('#hud .round')).toContainText('Elimination');
  await page.click('#hud .round');
  await expect(page.locator('.victory-info')).toContainText('reinforcements');
  await fits(page);
  await page.keyboard.press('Escape');
  for (let i = 0; i < 6 && !(await page.locator('#veil [data-do=customize]').count()); i++) {
    await pass(page);
    await page.locator('#game:is([data-phase=finished],[data-phase=turn])').waitFor();
  }
  await expect(page.locator('#veil')).toContainText('Campaign unchanged');
  await expect(page.locator('#veil [data-do=campaign]')).toHaveCount(0);
  expect(await archive(page)).toEqual(before);
  await page.click('#veil [data-do=customize]');
  await expect(page.locator('[name=rounds]')).toHaveValue('1');
  await page.selectOption('[name=victory]', 'vp');
  await expect(page.locator('[name=rounds]')).toHaveValue('4');
  await page.selectOption('[name=victory]', 'elimination');
  await page.click('#rematch [data-defaults]');
  await expect(page.locator('[name=victory]')).toHaveValue('vp');
  await expect(page.locator('[name=goal]')).toHaveValue('4');
  await expect(page.locator('[name=rounds]')).toHaveValue('4');
});
