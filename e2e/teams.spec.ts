import { withoutWebGL2, writeStorage } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { resolve } from 'node:path';
import { readdirSync } from 'node:fs';
import { TeamMatch } from '../src/teams';
import { standardPack as pack } from '../src/pack';

const slot = 'command.stargazer.team-ops';
const duel = (page: Page) =>
  page.evaluate(() => localStorage.getItem('command.stargazer.autosave'));
const menu = async (page: Page) => {
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.locator('#panel [data-do=teams]').click();
};
const signal = (page: Page, id: string) => page.locator('[data-signal="' + id + '"]').click();
const order = (page: Page, id: string) => page.locator('[data-order-key="' + id + '"]').click();
const handoff = async (page: Page, pilot: string) => {
  await expect(page.locator('.sr-handoff')).toContainText('Pass to pilot ' + pilot, {
    timeout: 12000,
  });
  await expect(page.locator('.sr-private,.sr-console')).toHaveCount(0);
  await signal(page, 'reveal');
  await expect(page.locator('.sr-console')).toBeVisible();
};

test.use({ offline: true, serviceWorkers: 'block', reducedMotion: 'reduce' });
test.beforeEach(async ({ page }) => {
  await page.addInitScript(withoutWebGL2);
  const root = resolve('artifacts/pages-site'),
    url = 'https://zevarix.github.io/command/';
  const files = new Set(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).map((file) =>
      file.replaceAll('\\', '/'),
    ),
  );
  await page.route('**/*', (route) => {
    const source = route.request().url().replace(/\?.*$/, '');
    const file = source.slice(url.length) || 'index.html';
    return source.startsWith(url) && files.has(file)
      ? route.fulfill({ path: resolve(root, file) })
      : route.abort();
  });
  await page.goto(url);
});

test('four-player handoffs keep hands hidden on refresh and preserve the duel', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await menu(page);
  const saved = await duel(page);
  expect(saved).toBeTruthy();
  await signal(page, 'versus');
  await handoff(page, 'A');
  await page.locator('[data-run-cell="11"]').click();
  await expect(page.locator('.sr-console')).toContainText('1 AP left');
  await order(page, 'guard');
  await expect(page.locator('[data-run-cell="11"] .sr-ward')).toBeVisible();
  await handoff(page, 'B');
  await page.reload();
  await menu(page);
  await signal(page, 'resume');
  await expect(page.locator('[data-run-cell="11"] .sr-ward')).toBeVisible();
  await handoff(page, 'B');
  expect(await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(
    true,
  );
  await order(page, 'finish');
  await handoff(page, 'C');
  await page.locator('[data-order-key=brace]').focus();
  await expect(page.locator('#panel [role=tooltip]')).toContainText('one tile farther');
  await order(page, 'brace');
  await order(page, 'finish');
  await handoff(page, 'D');
  await order(page, 'finish');
  await expect(page.locator('.sr-score')).toContainText('Round 2');
  await handoff(page, 'B');
  expect(await duel(page)).toEqual(saved);
  expect(errors).toEqual([]);
});

test('target defers to teammate, a reloaded handoff restores that reaction, then co-op changes only Security to AI', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const initial = new TeamMatch(pack, { mode: 'versus', seed: 3, first: 'blue' });
  await writeStorage(page, slot, JSON.stringify(initial.save()));
  await menu(page);
  await signal(page, 'resume');
  await handoff(page, 'A');
  await page.locator('[data-run-cell="11"]').click();
  await page.locator('[data-run-cell="21"]').click();
  await order(page, 'attack-21');
  await handoff(page, 'D');
  await order(page, 'decline');
  await page.reload();
  await menu(page);
  await signal(page, 'resume');
  await handoff(page, 'B');
  await expect(page.locator('.sr-console')).toContainText('Reaction · B for D');
  await order(page, 'cover');
  await expect(page.locator('[data-run-cell="21"]')).toHaveAttribute('aria-label', /2 HP/);
  await expect(page.locator('.sr-console')).toContainText('Pilot B · 2 AP');
  await signal(page, 'briefing');
  await signal(page, 'coop');
  await signal(page, 'replace');
  await handoff(page, 'A');
  await order(page, 'finish');
  await expect(page.locator('#signal-run')).toHaveAttribute('data-live', '3', { timeout: 12000 });
  // B moves and fires at C. The fresh shuffle may give C or A a reaction.
  const tape: unknown = JSON.parse(
    (await page.evaluate((key) => localStorage.getItem(key), slot)) ?? 'null',
  );
  const match = TeamMatch.load(pack, tape);
  expect(match.view().mode).toBe('coop');
  const defender =
    match.view('C').hand[0] === 'N02' ? 'C' : match.view('A').hand[0] === 'N02' ? 'A' : null;
  await resolveShot(page, defender);
  expect(errors).toEqual([]);
});

async function resolveShot(page: Page, defender: 'A' | 'C' | null) {
  if (defender) {
    await handoff(page, defender);
    await expect(page.locator('.sr-console')).toContainText('Reaction · ' + defender + ' for C');
    await order(page, 'cover');
  }
  if (defender !== 'C') await handoff(page, 'C');
  await expect(page.locator('.sr-console')).toContainText('Pilot C · 2 AP');
  await expect(page.locator('[data-run-cell="3"]')).toHaveAttribute(
    'aria-label',
    defender ? /2 HP/ : /1 HP/,
  );
  await expect(page.locator('#signal-run')).toHaveAttribute('data-live', defender ? '4' : '3');
}

test('co-op AI attack handles target Cover, partner Cover and no Cover', async ({ page }) => {
  for (const [seed, defender] of [
    [0, 'C'],
    [683, 'A'],
    [2, null],
  ] as const) {
    const initial = new TeamMatch(pack, { mode: 'coop', seed, first: 'blue' });
    await writeStorage(page, slot, JSON.stringify(initial.save()));
    await menu(page);
    await signal(page, 'resume');
    await handoff(page, 'A');
    await order(page, 'finish');
    await expect(page.locator('#signal-run')).toHaveAttribute('data-live', '3', { timeout: 12000 });
    await resolveShot(page, defender);
    await page.keyboard.press('Escape');
  }
});

test('leaving team operations shields an underlying private duel', async ({ page }) => {
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.selectOption('[name=seatB]', 'human');
  await page.selectOption('[name=initiative]', 'A');
  await page.locator('#setup button[type=submit]').click();
  await expect(page.locator('.handcard')).toHaveCount(4);
  await menu(page);
  await expect(page.locator('#signal-run')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('#veil [data-do=reveal]')).toBeVisible();
  await expect(page.locator('.handcard')).toHaveCount(0);
});
