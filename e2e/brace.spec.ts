import { withoutWebGL2 } from './browser';
import { test, expect } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Match } from '../src/replay';
import { pack, setup } from '../src/pack';
import type { Kind } from '../src/types';

// D1 to D5 is exactly one step beyond the Support Specialist's normal range.
// Reproduce the decision through the rules so the same recording tests all lines.
function position() {
  const match = new Match(pack, setup(17));
  function play(kind: Kind, cell?: number, card?: string) {
    const v = match.view();
    const a = v.legal.find(
      (a) => a.kind === kind && a.card === card && (cell === undefined || a.cell === cell),
    )!;
    match.play({ seat: v.self, revision: v.revision, action: a.id });
  }
  play('deploy', 3, 'R06');
  play('deploy', 45, 'S01');
  play('pass');
  play('pass');
  play('activate', 45);
  play('move', 31);
  play('finish');
  return Buffer.from(JSON.stringify(match.exportPrivate()));
}

test.beforeEach(async ({ page }) => {
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  await page.locator('#navbuttons [data-do=menu]').press('Enter');
  await page
    .locator('#open')
    .setInputFiles({ name: 'support.json', mimeType: 'application/json', buffer: position() });
  await expect(page.locator('.flat .tile.active')).toHaveAccessibleName(/^D1 .*Support Specialist/);
  await expect(page.locator('#ticker')).toContainText('2 AP');
  await expect(page.locator('[data-cell="31"]')).not.toHaveAttribute('data-legal', 'attack');
});

test('Brace explains both benefits, then enables the four-tile shot', async ({ page }) => {
  const brace = page.locator('#orders [data-defense=brace][data-kind=ability]');
  await expect(brace).toHaveClass(/primary/);
  await expect(brace).toHaveAccessibleName(/Brace/i);
  await expect(brace).toHaveAccessibleName(/Guard/i);
  await expect(brace).toHaveAccessibleName(/\+1 range/i);
  await expect(brace).toHaveAccessibleName(/1 AP/i);
  await expect(brace.locator('svg').first()).toBeVisible();
  await page.keyboard.press('o');
  await expect(brace).toBeFocused();
  const tip = page.locator('#order-tip[role=tooltip]');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText(/4 tiles instead of 3/i);
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '7');
  await page.keyboard.press('Enter');
  await expect(page.locator('#ticker')).toContainText('1 AP');
  await expect(page.locator('#ticker')).toContainText(/Guard/i);
  await expect(page.locator('#ticker')).toContainText(/range 4/i);
  await expect(page.locator('[data-cell="3"]')).toHaveAccessibleName(/Guard/);
  await expect(page.locator('[data-cell="31"]')).toHaveAttribute('data-legal', 'attack');
  await expect(page.locator('#orders [data-defense]')).toHaveCount(0);
});

test('Guard absorbs the next hit without extending range or stacking', async ({ page }) => {
  const guard = page.locator('#orders [data-defense=guard][data-kind=guard]');
  await expect(guard).toHaveAccessibleName(/Guard/i);
  await expect(guard).toHaveAccessibleName(/1 AP/i);
  await expect(guard).toHaveAccessibleName(/[-−]1 next hit/i);
  await expect(guard.locator('svg').first()).toBeVisible();
  await page.keyboard.press('o');
  await page.keyboard.press('Tab');
  await expect(guard).toBeFocused();
  const tip = page.locator('#order-tip[role=tooltip]');
  await expect(tip).toBeVisible();
  await expect(tip).toContainText(/next hit this round/i);
  await expect(tip).toContainText(/1 less damage|by 1/i);
  await page.keyboard.press('Enter');
  await expect(page.locator('#ticker')).toContainText('1 AP');
  await expect(page.locator('[data-cell="3"]')).toHaveAccessibleName(/Guard/);
  await expect(page.locator('[data-cell="31"]')).not.toHaveAttribute('data-legal', 'attack');
  await expect(page.locator('#orders [data-defense]')).toHaveCount(0);
});

test('after moving, one AP offers only the defense that can still help', async ({ page }) => {
  await page.keyboard.press('g');
  await page.keyboard.press('ArrowUp');
  await page.keyboard.press('Enter');
  await expect(page.locator('.tile.active')).toHaveAttribute('data-cell', '10');
  await expect(page.locator('#ticker')).toContainText('1 AP');
  await expect(page.locator('#orders [data-defense]')).toHaveCount(1);
  await expect(page.locator('#orders [data-defense=guard]')).toBeVisible();
  await expect(page.locator('#orders')).not.toContainText(/Brace|\+1 range/i);
  await expect(page.locator('#ticker')).not.toContainText(/Brace|\+1 range/i);
});

test.describe('small touch display', () => {
  test.use({ viewport: { width: 320, height: 568 }, hasTouch: true, isMobile: true });
  test('a hold previews Brace without spending AP, then a fresh tap commits once', async ({
    page,
  }) => {
    const brace = page.locator('#orders [data-defense=brace]');
    const rect = (await brace.boundingBox())!;
    const tip = page.locator('#order-tip[role=tooltip]');
    const input = await page.context().newCDPSession(page);
    await input.send('Input.dispatchTouchEvent', {
      type: 'touchStart',
      touchPoints: [{ x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, id: 1 }],
    });
    await expect(tip).toBeVisible();
    await expect(tip).toContainText(/4 tiles instead of 3/i);
    await input.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    await page.waitForTimeout(350); // Allow the browser's delayed compatibility click.
    await expect(page.locator('#game')).toHaveAttribute('data-revision', '7');
    await expect(page.locator('#ticker')).toContainText('2 AP');
    await brace.tap();
    await expect(page.locator('#game')).toHaveAttribute('data-revision', '9');
    await expect(page.locator('#ticker')).toContainText('1 AP');
    await expect(page.locator('[data-cell="31"]')).toHaveAttribute('data-legal', 'attack');
    const badge = page.locator('[data-cell="3"] .ward.braced');
    await expect(badge).toBeVisible();
    await expect(badge.locator('svg')).toHaveCount(2);
    for (const [width, height] of [
      [320, 568],
      [360, 640],
      [568, 320],
      [320, 568],
    ] as const) {
      await page.setViewportSize({ width, height });
      await expect
        .poll(() =>
          badge.evaluate((el) => {
            const hp = el.parentElement!.querySelector('.hp')!.getBoundingClientRect();
            const ward = el.getBoundingClientRect();
            return (
              hp.height > 0 &&
              ward.height > 0 &&
              (ward.bottom <= hp.top || hp.right <= ward.left || hp.left >= ward.right)
            );
          }),
        )
        .toBe(true);
    }
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(badge).toHaveCSS('animation-name', 'none');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(badge).toHaveCSS('animation-name', 'shieldGlow');
    await expect(tip).toBeHidden();
  });
});
