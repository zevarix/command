import { withoutWebGL2 } from './browser';
import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { choose } from '../src/bot';
import { pack, setup } from '../src/pack';
import { directionalPack } from '../src/facing';
import { Match } from '../src/replay';

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await page.locator('#navbuttons [data-do=menu]').click();
});

test('directional skirmish holds the turn at zero AP, resumes and hands off once', async ({
  page,
}) => {
  const game = page.locator('#game');
  const seat = (id: string) => expect(game).toHaveAttribute('data-seat', id);
  const reveal = async (id: string) => {
    await seat(id);
    await expect(game).toHaveAttribute('data-phase', 'hidden');
    await expect(page.locator('.handcard')).toHaveCount(0);
    await page.locator('#veil [data-do=reveal]').click();
  };
  const order = (kind: string) => page.locator('#orders [data-kind="' + kind + '"]');
  await expect(page.locator('[name=armor]')).toHaveValue('standard');
  await page.selectOption('[name=armor]', 'facing');
  await page.selectOption('[name=seatB]', 'human');
  await page.selectOption('[name=initiative]', 'A');
  await page.fill('#seed', '275');
  await page.locator('#setup button[type=submit]').click();
  await page.locator('.handcard[aria-label^="Recon Specialist "]').first().click();
  await page.locator('[data-cell="3"]').press('Enter');
  await reveal('B');
  await order('pass').click();
  await reveal('A');
  await order('pass').click();
  await reveal('B');
  await order('pass').click();
  await reveal('A');
  await page.locator('[data-cell="10"]').press('Enter');
  await expect(order('face')).toHaveCount(0);
  await order('guard').click();
  const compass = async () => {
    await seat('A');
    await expect(game).toHaveAttribute('data-revision', '7');
    await expect(page.locator('#orders [data-kind]')).toHaveCount(4);
    await expect(order('face')).toHaveText(['N', 'E', 'S', 'W']);
  };
  await compass();
  await page.reload();
  await reveal('A');
  await compass();
  await order('face').filter({ hasText: 'E' }).click();
  await reveal('B');
  await expect(game).toHaveAttribute('data-revision', '8');
  await page.reload();
  await reveal('B');
  await expect(game).toHaveAttribute('data-revision', '8');
  await page.locator('#navbuttons [data-do=menu]').click();
  await expect(page.locator('[name=armor]')).toHaveValue('facing');
});

test('Take Command at a facing choice preserves the directional parent', async ({ page }) => {
  const rules = directionalPack(pack);
  const match = new Match(rules, setup(275));
  let boundary = -1;
  while (!match.result && match.length < 600) {
    const v = match.view();
    const choice = choose(rules, v);
    if (choice.kind === 'face' && choice.facing !== 'E' && boundary < 0) boundary = match.length;
    match.play({ seat: v.self, revision: v.revision, action: choice.id });
  }
  expect(match.result).toBeTruthy();
  expect(boundary).toBeGreaterThan(0);
  const body = Buffer.from(JSON.stringify(match.exportPrivate()));
  await page
    .locator('#open')
    .setInputFiles({ name: 'directional.json', mimeType: 'application/json', buffer: body });
  await page.locator('#scrub').fill(String(boundary));
  await page.locator('[data-do=fork]').click();
  await page.locator('#panel [data-do=as-both]').click();
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'hidden');
  await page.locator('#veil [data-do=reveal]').click();
  const face = page.locator('#orders [data-kind=face]');
  await expect(face).toHaveCount(4);
  await face.filter({ hasText: 'E' }).click();
  await expect(page.locator('#game')).toHaveAttribute('data-revision', String(boundary + 1));
  await page.locator('#veil [data-do=reveal]').click();
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.locator('#panel [data-do=original]').click();
  if (await page.locator('#panel [data-do=confirm]').count())
    await page.locator('#panel [data-do=confirm]').click();
  await page.locator('#scrub').press('End');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', String(match.length));
});
