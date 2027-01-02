import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { Match } from '../src/replay';
import { pack, setup } from '../src/pack';
import type { Kind } from '../src/types';

const gameURL = pathToFileURL(resolve('dist/Command.html')).href;

// Reproduce a live decision with two ready allies, a protectable neighbor and
// one target in range of both Attack and Mark. No direct state edits.
function opening() {
  const match = new Match(pack, setup(275));
  function use(kind: Kind, cell?: number, card?: string) {
    const v = match.view();
    const order = v.legal.find(
      (a) => a.kind === kind && (cell === undefined || a.cell === cell) && a.card === card,
    )!;
    match.play({ seat: v.self, revision: v.revision, action: order.id });
  }
  const pass = () => use('pass');
  use('deploy', 3, 'R02');
  use('deploy', 45, 'S03');
  use('deploy', 4, 'R01');
  for (const from of [45, 38, 31, 24]) {
    pass();
    pass();
    if (match.decision === 'A') pass();
    use('activate', from);
    use('move', from - 7);
    use('finish');
  }
  pass();
  pass();
  pass();
  pass();
  expect(match.decision).toBe('A');
  return Buffer.from(JSON.stringify(match.exportPrivate()));
}

async function installPad(page: Page) {
  await page.addInitScript(() => {
    const pad = {
      index: 0,
      mapping: 'standard',
      buttons: Array.from({ length: 17 }, () => ({ pressed: false })),
      axes: [0, 0],
    };
    Object.defineProperty(navigator, 'getGamepads', { value: () => [pad] });
  });
}
async function press(page: Page, index: number, hold = 0) {
  await page.evaluate(
    async ({ index, hold }) => {
      const pad = navigator.getGamepads()[0]!;
      const button = pad.buttons[index] as { pressed: boolean };
      const tick = () => new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      await tick();
      button.pressed = true;
      await tick();
      if (hold) await new Promise((resolve) => setTimeout(resolve, hold));
      button.pressed = false;
      await tick();
    },
    { index, hold },
  );
}

for (const device of ['keyboard', 'touch', 'controller']) {
  test(
    device + ' gives the same silent orders and preserves the private hand',
    async ({ browser }, info) => {
      const touch = device === 'touch',
        pad = device === 'controller';
      const page = await browser.newPage({
        offline: true,
        hasTouch: touch,
        isMobile: touch,
        reducedMotion: 'reduce',
        viewport: touch ? { width: 320, height: 568 } : { width: 1280, height: 720 },
      });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      if (pad) await installPad(page);
      try {
        await page.goto(gameURL + '?seed=275');
        const $ = (s: string) => page.locator(s);
        const trigger = async (index: number, key: string, button: string, hold = 0) => {
          if (pad) await press(page, index, hold);
          else if (touch) await $(button).tap();
          else await page.keyboard.press(key);
        };
        const tile = (n: number) => $('[data-cell="' + n + '"]');
        const confirm = (button: string) => trigger(0, 'Enter', button);
        const button = (name: string) => '[data-do=' + name + ']';
        const selected = async (n: number) =>
          expect($('.tile.active')).toHaveAttribute('data-cell', String(n));
        await $('#navbuttons [data-do=menu]').click();
        await page.selectOption('[name=seatB]', 'human');
        await $('#open').setInputFiles({
          name: 'orders.json',
          mimeType: 'application/json',
          buffer: opening(),
        });
        await selected(3);
        await expect(tile(17)).toHaveAccessibleName(/D3 floor.*Heavy Brute.*Attack.*1 DMG.*Mark/i);
        await expect(tile(17).locator('.order-symbol')).toHaveText('◎★');
        await expect(tile(9)).toHaveAccessibleName(/C2 cover.*Move/i);
        await expect(tile(9).locator('.order-symbol')).toHaveText('›');
        await expect(tile(15)).toHaveAccessibleName(/B3 wall/i);
        await expect(tile(24)).toHaveAccessibleName(/D4 relay/i);
        const cycle = () => trigger(5, 'e', button('next-unit'), 510);
        await cycle();
        await selected(4);
        await cycle();
        await selected(3);
        if (touch) {
          const b = (await tile(17).boundingBox())!;
          await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2);
        } else {
          await trigger(7, 'g', '');
          await trigger(12, 'ArrowUp', '');
          await trigger(12, 'ArrowUp', '');
          await expect(tile(17)).toBeFocused();
          await expect(tile(17)).toHaveCSS('outline-style', 'solid');
          await expect($('#tooltip')).toContainText(/D3.*Attack.*Mark/);
          await page.screenshot({ path: info.outputPath('target.png') });
          await confirm('');
        }
        await selected(17);
        await expect($('dialog[open]')).toHaveCount(0);
        await expect($('[data-kind=attack]')).toBeVisible();
        await trigger(3, 'i', button('inspect'));
        await expect($('#panel[open]')).toContainText('Heavy Brute');
        await trigger(1, 'Escape', button('close'));
        await selected(17);
        await trigger(1, 'Escape', button('next-unit'));
        await selected(3);
        await cycle();
        await selected(4);
        await expect($('#game')).toHaveAttribute('data-revision', '29');
        await expect($('[data-kind=ability]')).toContainText('Protect D1');
        await expect(tile(3)).not.toHaveAccessibleName(/Guard/);
        await page.screenshot({ path: info.outputPath('protect.png') });
        if (!touch) await trigger(2, 'o', '');
        await confirm('[data-kind=ability]');
        await expect(tile(3)).toHaveAccessibleName(/Guard/);
        await expect($('#game')).toHaveAttribute('data-revision', '31');
        const last = async (kind: string) => {
          const order = $('[data-kind=' + kind + ']');
          if (!touch) {
            await trigger(2, 'o', '');
            for (
              let n = 0;
              n < 4 && !(await order.evaluate((b) => b === document.activeElement));
              n++
            )
              await trigger(15, 'Tab', '');
            await expect(order).toBeFocused();
          }
          await confirm('[data-kind=' + kind + ']');
        };
        await last('finish');
        await expect($('#game')).toHaveAttribute('data-phase', 'hidden');
        if (!touch) {
          await trigger(3, 'i', '');
          await trigger(2, 'o', '');
          await expect($('#panel[open],.handcard')).toHaveCount(0);
          await trigger(13, 'Tab', '');
        }
        await confirm(button('reveal'));
        await last('pass');
        await expect($('#game')).toHaveAttribute('data-revision', '33');
        await expect($('#game')).toHaveAttribute('data-phase', 'hidden');
        await expect($('[data-do=quick-sound]')).toHaveAttribute('aria-pressed', 'false');
        expect(errors).toEqual([]);
      } finally {
        await page.close();
      }
    },
  );
}

test('holding reads a tile, dragging and pinching cancel the press, tapping deploys', async ({
  browser,
}) => {
  const page = await browser.newPage({
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
    offline: true,
  });
  try {
    const cdp = await page.context().newCDPSession(page);
    const point = async () => {
      const b = (await page.locator('[data-cell="3"]').boundingBox())!;
      return { x: b.x + b.width / 2, y: b.y + b.height / 2, id: 1 };
    };
    const input = (
      type: 'touchStart' | 'touchMove' | 'touchEnd',
      ...touchPoints: { x: number; y: number; id: number }[]
    ) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
    await page.goto(gameURL + '?seed=275');
    await page.locator('[data-do=cam-top]').tap();
    const p = await point();
    const revision = page.locator('#game');
    await input('touchStart', p);
    await expect(page.locator('#tooltip')).toContainText(/D1.*floor.*Deploy/);
    await input('touchEnd');
    await input('touchStart', p);
    await input('touchMove', { ...p, x: p.x + 32 });
    await page.waitForTimeout(530);
    await input('touchEnd');
    expect((await point()).x).toBeGreaterThan(p.x + 10);
    const a = await point(),
      b = { ...a, x: a.x + 40, id: 2 };
    await input('touchStart', a);
    await input('touchStart', a, b);
    await input('touchMove', a, { ...b, x: b.x + 22 });
    await page.waitForTimeout(530);
    await expect(page.locator('#tooltip')).toBeHidden();
    await input('touchEnd');
    await expect(revision).toHaveAttribute('data-revision', '0');
    await page.locator('[data-do=cam-reset]').tap();
    const q = await point();
    await page.touchscreen.tap(q.x, q.y);
    await expect(page.locator('[data-cell="3"]')).toHaveAttribute('data-owner', 'A');
  } finally {
    await page.close();
  }
});

test('a controller reaches practice, hint, response and return without moving the match', async ({
  page,
}) => {
  await installPad(page);
  await page.goto(gameURL + '?seed=275');
  const pad = (n: number) => press(page, n);
  const navigate = async (selector: string) => {
    const target = page.locator(selector);
    await expect(target).toBeVisible();
    for (let i = 0; i < 12 && !(await target.evaluate((e) => document.activeElement === e)); i++)
      await pad(13);
    await expect(target).toBeFocused();
    await pad(0);
  };
  await pad(8);
  await expect(page.locator('.control-help[open]')).toContainText('Standard gamepad');
  await pad(1);
  await pad(9);
  await navigate('#panel [data-do=lessons]');
  await navigate('#panel [data-lesson-id=hold]');
  await pad(3);
  await expect(page.locator('#panel[open]')).toContainText('Got it');
  await pad(1);
  await pad(2);
  await expect(page.locator('#orders [data-kind=react]')).toBeFocused();
  await pad(0);
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'feedback');
  await pad(1);
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'turn');
});
