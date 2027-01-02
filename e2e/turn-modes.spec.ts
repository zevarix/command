import { withoutWebGL2 } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const end = (p: Page) => p.locator('#orders [data-kind=pass]');
const flow = (p: Page) => p.locator('#turn-flow');
const seat = (p: Page) => p.locator('#game');
async function reveal(p: Page, id: string) {
  await expect(seat(p)).toHaveAttribute('data-phase', 'hidden');
  await expect(p.locator('[data-hand]')).toHaveCount(0);
  await expect(p.locator('#veil h1')).toContainText('player ' + id);
  await p.click('#veil [data-do=reveal]');
}
async function deploy(p: Page, name: string, cell: number) {
  await p.locator('[data-hand]').filter({ hasText: name }).first().click();
  const tile = p.locator('[data-cell="' + cell + '"]');
  await expect(tile).toHaveAttribute('data-legal', 'deploy');
  await tile.press('Enter');
}
async function setup(p: Page, mode: string) {
  await p.context().setOffline(true);
  await p.addInitScript(withoutWebGL2);
  await p.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await p.click('#navbuttons [data-do=menu]');
  await p.selectOption('[name=seatB]', 'human');
  await p.fill('#seed', '3');
  await p.selectOption('[name=initiative]', 'A');
  await p.selectOption('[name=turns]', mode);
  await p.fill('[name=rounds]', '2');
  await p.click('#setup [type=submit]');
  await expect(seat(p)).toHaveAttribute('data-turns', mode);
}

test('Full Command keeps both deployments, two ready units and explicit End turn under one player', async ({
  page,
}) => {
  await setup(page, 'full');
  await expect(flow(page)).toContainText('Keep turn');
  await deploy(page, 'Response Operative', 0);
  await expect(seat(page)).toHaveAttribute('data-seat', 'A');
  await deploy(page, 'Recon Specialist', 3);
  await expect(seat(page)).toHaveAttribute('data-seat', 'A');
  await expect(end(page)).toHaveText('End turn');
  await end(page).click();
  await reveal(page, 'B');
  await end(page).click();
  await reveal(page, 'A');
  await expect(seat(page)).toHaveAttribute('data-round', '2');
  await page.locator('[data-cell="0"]').press('Enter');
  await page.locator('[data-cell="7"]').press('Enter');
  await expect(flow(page)).toContainText('Keep control');
  await page.locator('[data-kind=guard]').click();
  await expect(seat(page)).toHaveAttribute('data-seat', 'A');
  await page.reload();
  await reveal(page, 'A');
  await page.locator('[data-cell="3"]').press('Enter');
  await page.locator('[data-cell="10"]').press('Enter');
  await page.locator('[data-kind=guard]').click();
  await expect(seat(page)).toHaveAttribute('data-seat', 'A');
  await end(page).click();
  await reveal(page, 'B');
  await end(page).click();
  await page.click('#veil [data-do=debrief]');
  await expect(page.locator('.db-summary')).toContainText('Full Command');
  await page.click('[data-review=customize]');
  await expect(page.locator('[name=turns]')).toHaveValue('full');
  await page.selectOption('[name=turns]', 'reinforce');
  await page.click('#rematch [type=submit]');
  await reveal(page, 'A');
  await expect(seat(page)).toHaveAttribute('data-turns', 'reinforce');
  await expect(page.locator('[data-hand]').first()).toContainText('Response Operative');
});

for (const mode of ['classic', 'reinforce']) {
  test(
    mode + ' previews the handoff before placing a second unit and preserves ready orders',
    async ({ page }) => {
      await page.setViewportSize({ width: 360, height: 640 });
      await setup(page, mode);
      await expect(flow(page)).toContainText('Deploying ends your turn');
      await deploy(page, 'Response Operative', 0);
      await reveal(page, 'B');
      await end(page).click();
      await reveal(page, 'A');
      await end(page).click();
      await reveal(page, 'B');
      await end(page).click();
      await reveal(page, 'A');
      const revision = await seat(page).getAttribute('data-revision');
      await page.locator('[data-hand]').filter({ hasText: 'Recon Specialist' }).first().click();
      await expect(flow(page)).toContainText(
        mode === 'classic' ? 'Deploying ends your turn' : 'Order 1 ready unit',
      );
      await expect(page.locator('#ticker')).toContainText('Ready next round');
      await page.locator('#ticker [data-do=next-unit]').press('Enter');
      await expect(seat(page)).toHaveAttribute('data-revision', revision!);
      await expect(page.locator('[data-cell="7"]')).toHaveAttribute('data-legal', 'move');
      await deploy(page, 'Recon Specialist', 3);
      if (mode === 'classic') {
        await reveal(page, 'B');
        await end(page).click();
        await reveal(page, 'A');
      } else {
        await expect(seat(page)).toHaveAttribute('data-seat', 'A');
        await expect(end(page)).toHaveText('Skip order');
        await page.reload();
        await reveal(page, 'A');
        await expect(flow(page)).toContainText('Order 1 ready unit');
        await expect(page.locator('[data-hand][data-playable=true]')).toHaveCount(0);
      }
      await page.locator('[data-cell="7"]').press('Enter');
      await page.click('#orders [data-kind=guard]');
      await reveal(page, 'B');
    },
  );
}
