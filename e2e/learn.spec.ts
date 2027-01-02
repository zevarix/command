import { withoutWebGL2 } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';

const file = pathToFileURL(resolve('dist/Command.html')).href;
const act = (p: Page, key: string) =>
  p
    .locator('[data-do="' + key + '"]:visible')
    .first()
    .click();
const lesson = (p: Page, key: string) => p.locator('#panel [data-lesson-id="' + key + '"]').click();
const phase = (p: Page, name: string) =>
  expect(p.locator('#game')).toHaveAttribute('data-phase', name);
const tile = (p: Page, index: number) => p.locator('[data-cell="' + index + '"]');
const step = (p: Page, n: number) =>
  expect(p.locator('#game')).toHaveAttribute('data-revision', String(n), { timeout: 15000 });
async function menu(p: Page, key: string) {
  await p.locator('#navbuttons [data-do=menu]').click();
  await p.locator('#panel [data-do="' + key + '"]').click();
}
async function launch(p: Page) {
  await p.context().setOffline(true);
  await p.addInitScript(withoutWebGL2);
  await p.goto(file + '?seed=275');
  await p.locator('[data-hand="1"]').click();
  await tile(p, 3).press('Enter');
  await step(p, 2);
}
test('play both reactions and compare outcomes without replacing the waiting match', async ({
  page: p,
}) => {
  await launch(p);
  await p.setViewportSize({ width: 390, height: 844 });
  await menu(p, 'lessons');
  await lesson(p, 'hold');
  await step(p, 15);
  await expect(p.locator('[data-kind=react]')).toContainText('1 CP · 1 damage');
  await expect(p.locator('[data-kind=decline]')).toContainText('0 CP · 3 damage');
  await act(p, 'hint');
  await expect(p.locator('#panel')).toContainText('blocks 2 damage');
  await p.keyboard.press('Escape');
  await p.locator('[data-kind=decline]').click();
  await expect(tile(p, 24)).toHaveAttribute('data-owner', '');
  await p.reload();
  await phase(p, 'feedback');
  await expect(p.locator('#hand')).toContainText('0 HP');
  await act(p, 'retry');
  await p.locator('[data-kind=react]').click();
  await expect(tile(p, 24)).toHaveAttribute('aria-label', /2 HP.*Slowed/);
  await act(p, 'example');
  await expect(p.locator('#panel')).toContainText('Last shared decision 15');
  await expect(p.locator('#panel')).toContainText('5 VP at D4');
  await p.click('[data-compare=latest]');
  await expect(p.locator('tbody')).toContainText('8 / 3');
  await expect(p.locator('tbody')).toContainText('4 / 4');
  await p.click('[data-compare=original]');
  await act(p, 'advance-source');
  await p.reload();
  await phase(p, 'review');
  await step(p, 16);
  await act(p, 'retry');
  await step(p, 15);
  await act(p, 'exit-lesson');
  await step(p, 2);
  await expect(tile(p, 3)).toHaveAttribute('data-owner', 'A');
  await p.reload();
  await step(p, 2);
});
test('drills teach exhaustion, an empty budget and center scoring', async ({ page: p }) => {
  await launch(p);
  await menu(p, 'lessons');
  await lesson(p, 'deploy');
  await tile(p, 3).press('Enter');
  await expect(p.locator('#hand')).toContainText('wait until next round');
  await p.click('#orders [data-lesson-id=initiative]');
  await expect(p.locator('#hand')).toContainText('0 CP');
  await p.click('#orders [data-kind=pass]');
  await expect(p.locator('#hand')).toContainText('Security goes first');
  await p.click('#orders [data-lesson-id=score]');
  await tile(p, 10).press('Enter');
  await expect(p.locator('#hand')).toContainText('0 VP');
  await act(p, 'retry');
  await tile(p, 24).press('Enter');
  await expect(p.locator('#hand')).toContainText('1 VP and 1 extra CP');
  await act(p, 'exit-lesson');
  await step(p, 2);
});
test('copies on the shelf survive restoring an exercise, renaming and removing a match copy', async ({
  page: p,
}) => {
  await launch(p);
  const save = async (name: string) => {
    await menu(p, 'shelf');
    await p.getByLabel('Save name', { exact: true }).fill(name);
    await p.click('#newslot button');
    await expect(p.locator('#slots')).toContainText(name);
    await p.keyboard.press('Escape');
  };
  await save('Scout');
  await menu(p, 'lessons');
  await lesson(p, 'hold');
  await p.click('#orders [data-kind=decline]');
  await save('No cover');
  await act(p, 'exit-lesson');
  await menu(p, 'shelf');
  const row = (name: string) => p.locator('.slot').filter({ hasText: name });
  await row('Scout').locator('[data-entry=rename]').click();
  await p.getByLabel('New name').fill('D1 start');
  await p.click('.slot [type=submit]');
  await row('No cover').locator('[data-entry=restore]').click();
  await phase(p, 'feedback');
  await act(p, 'exit-lesson');
  await menu(p, 'shelf');
  await row('D1 start').locator('[data-entry=remove]').click();
  await p.click('.slot [type=submit]');
  await expect(p.locator('.slot')).toHaveCount(1);
  await expect(row('No cover')).toBeVisible();
  await p.keyboard.press('Escape');
  await step(p, 2);
});
