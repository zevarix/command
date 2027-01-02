import { withoutWebGL2 } from './browser';
import { expect, test, type Page } from '@playwright/test';
import { startHost } from '../src/connected/host';

const turn = (p: Page, revision: number) =>
  expect(p.locator('.duel')).toHaveAttribute('data-revision', String(revision));
const tile = (p: Page, cell: number) => p.locator('[data-cell="' + cell + '"]');
async function queue(p: Page, origin: string, cloudbreak = false) {
  await p.goto(origin);
  if (cloudbreak) await p.locator('[name=pack]').selectOption('command.cloudbreak');
  await p.locator('[data-do=queue]').click();
}
async function center(p: Page, cell: number) {
  const box = (await tile(p, cell).boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const projection = (p: Page) => tile(p, 34).evaluate((el) => [el.style.left, el.style.top]);

test('Cloudbreak seats rotate from opposite sides, aim with touch and keyboard, and keep the camera across orders', async ({
  browser,
}) => {
  const host = await startHost({ deal: () => 17 });
  const a = await browser.newPage();
  const b = await browser.newPage({ viewport: { width: 375, height: 790 }, hasTouch: true });
  const errors: string[] = [];
  try {
    for (const p of [a, b]) {
      p.on('pageerror', (e) => errors.push(e.message));
      await queue(p, host.origin, true);
    }
    for (const p of [a, b]) {
      await turn(p, 0);
      await expect(p.locator('canvas.board-canvas')).toBeVisible();
      await expect(p.locator('.cell')).toHaveCount(35);
      await expect(p.locator('.mapline')).toContainText('Windward Span');
    }
    expect((await center(a, 0)).y).toBeGreaterThan((await center(a, 28)).y);
    expect((await center(b, 28)).y).toBeGreaterThan((await center(b, 0)).y);

    await a.locator('[data-card=K02]').click();
    const initial = await center(a, 0);
    // Drag starting over a legal tile must orbit without deploying.
    await a.mouse.move(initial.x, initial.y);
    await a.mouse.down();
    await a.mouse.move(initial.x + 90, initial.y - 50, { steps: 4 });
    await a.mouse.up();
    await turn(a, 0);
    expect(Math.abs(initial.x - (await center(a, 0)).x)).toBeGreaterThan(15);
    await a.locator('[data-camera=reset]').click();
    await tile(a, 2).focus();
    await a.keyboard.press('ArrowRight');
    await expect(tile(a, 3)).toBeFocused();
    await expect(a.locator('.readout')).toContainText('D1');
    await a.keyboard.press('Enter');
    await turn(b, 1);
    await b.locator('[data-camera=top]').tap();
    await b.locator('[data-camera=right]').tap();
    const before = await projection(b);
    await b.locator('[data-card=W01]').tap();
    expect(await projection(b)).toEqual(before);
    await tile(b, 31).tap();
    await turn(a, 2);
    await turn(b, 2);
    expect(await projection(b)).toEqual(before);
    await expect(tile(a, 31)).toHaveClass(/foe/);
    await expect(tile(b, 31)).toHaveClass(/ally/);
    await expect(b.locator('.board')).toHaveCount(1);
    await expect(b.locator('.cell.target')).toHaveCount(0);
    await b.locator('.switch-view').tap();
    await expect(b.locator('canvas')).toHaveCount(0);
    await expect(tile(b, 31)).toHaveAccessibleName(/Your/);
    await b.locator('.switch-view').tap();
    await expect(b.locator('canvas.board-canvas')).toBeVisible();
    expect(await projection(b)).toEqual(before);
    await b.locator('[data-camera=reset]').tap();
    expect((await center(b, 28)).y).toBeGreaterThan((await center(b, 0)).y);
    await b.setViewportSize({ width: 320, height: 658 });
    expect(await b.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([a.close(), b.close()]);
    await host.close();
  }
});

test('Relay Station stays playable when WebGL is absent or lost during deployment', async ({
  browser,
}) => {
  const host = await startHost({ deal: () => 17 });
  const a = await browser.newPage();
  const b = await browser.newPage({ viewport: { width: 320, height: 680 }, hasTouch: true });
  const errors: string[] = [];
  try {
    await b.addInitScript(withoutWebGL2);
    for (const p of [a, b]) {
      p.on('pageerror', (e) => errors.push(e.message));
      await queue(p, host.origin);
    }
    await turn(a, 0);
    await a.locator('[data-card=R06]').first().click();
    await a
      .locator('canvas.board-canvas')
      .evaluate((canvas) =>
        (canvas as HTMLCanvasElement)
          .getContext('webgl2')!
          .getExtension('WEBGL_lose_context')!
          .loseContext(),
      );
    for (const p of [a, b]) {
      await expect(p.locator('.view-status')).toContainText('WebGL unavailable');
      await expect(p.locator('.cell')).toHaveCount(49);
      await expect(p.locator('canvas')).toHaveCount(0);
    }
    await tile(a, 3).click();
    await turn(b, 1);
    await b.locator('[data-card=S01]').first().tap();
    await tile(b, 45).tap();
    await turn(a, 2);
    await expect(tile(a, 45)).toHaveClass(/foe/);
    expect(errors).toEqual([]);
  } finally {
    await Promise.all([a.close(), b.close()]);
    await host.close();
  }
});
