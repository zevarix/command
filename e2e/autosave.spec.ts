import { withoutWebGL2 } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { readdirSync } from 'node:fs';
import { resolve, sep } from 'node:path';

const root = resolve('artifacts/pages-site');
const site = 'https://zevarix.github.io/command/';
test.use({ serviceWorkers: 'block', offline: true });

// Playwright supplies a fresh context per test. Reload within that same context
// to exercise normal browser persistence without reading or seeding storage.
async function openGame(page: Page) {
  const files = new Set(
    readdirSync(root, { recursive: true, encoding: 'utf8' }).map((s) => s.split(sep).join('/')),
  );
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.context().route('**/*', async (route) => {
    const url = route.request().url().replace(/\?.*$/, '');
    const file = url === site ? 'index.html' : url.slice(site.length);
    if (!url.startsWith(site) || !files.has(file)) {
      errors.push(url);
      return route.abort();
    }
    return route.fulfill({ path: resolve(root, file) });
  });
  await page.addInitScript(withoutWebGL2);
  await page.goto(site + '?seed=275');
  await at(page, 0, 'turn', 'A');
  await expect(page.locator('.flat .tile')).toHaveCount(49);
  return errors;
}

async function at(page: Page, revision: number, phase: string, seat?: string) {
  const game = page.locator('#game');
  // Allow the Tactical opponent the same decision budget as the full solo test.
  await expect(game).toHaveAttribute('data-revision', String(revision), { timeout: 15_000 });
  await expect(game).toHaveAttribute('data-phase', phase);
  if (seat) await expect(game).toHaveAttribute('data-seat', seat);
}

async function deploy(page: Page, name: string, cell: number) {
  const card = page.locator('.handcard[aria-label^="' + name + ' "]').first();
  if ((await card.getAttribute('aria-pressed')) !== 'true') await card.click();
  const tile = page.locator('.tile[data-cell="' + cell + '"]');
  await expect(tile).toHaveAttribute('data-legal', 'deploy');
  await tile.click();
}

// Compare every cell and hand slot, including duplicates, in display order.
// Keep transient hover and selection cues out of the comparison.
function position(page: Page) {
  return page.evaluate(() => ({
    turn: { ...document.querySelector<HTMLElement>('#game')!.dataset },
    commanders: document.querySelector('#hud')!.textContent,
    resources: document.querySelector('#power')!.textContent,
    hand: Array.from(document.querySelectorAll('.handcard'), (card) =>
      card.getAttribute('aria-label'),
    ),
    board: Array.from(document.querySelectorAll<HTMLElement>('.tile'), (tile) => [
      tile.dataset['cell'],
      tile.dataset['owner'],
      tile.dataset['ready'],
      tile.textContent,
    ]),
  }));
}

test('reload retains the human deployment and exactly one AI reply, then play continues', async ({
  page,
}) => {
  const errors = await openGame(page);
  await deploy(page, 'Recon Specialist', 3);
  await at(page, 2, 'turn', 'A');
  await expect(page.locator('.tile[data-cell="3"]')).toHaveAttribute('data-owner', 'A');
  await expect(page.locator('.tile[data-owner=B]')).toHaveCount(1);
  await expect(page.locator('.handcard')).toHaveCount(3);
  const saved = await position(page);
  await page.reload();
  await at(page, 2, 'turn', 'A');
  expect(await position(page)).toEqual(saved);
  await deploy(page, 'Response Operative', 0);
  await at(page, 4, 'turn', 'A');
  await expect(page.locator('.tile[data-owner=A]')).toHaveCount(2);
  await expect(page.locator('.handcard')).toHaveCount(2);
  expect(errors).toEqual([]);
});

test('hotseat restores behind Reveal during a handoff and after a hand was visible', async ({
  page,
}) => {
  const errors = await openGame(page);
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.selectOption('[name=seatB]', 'human');
  await page.selectOption('[name=initiative]', 'A');
  await page.fill('#seed', '275');
  await page.locator('#setup button[type=submit]').click();
  await at(page, 0, 'turn', 'A');
  await expect(page.locator('.kicker')).toContainText('Local hotseat');

  // Detect even a transient hand rendered before the restored privacy screen.
  await page.addInitScript(() => {
    const watcher = new MutationObserver((changes) => {
      for (const change of changes)
        for (const node of change.addedNodes) {
          if (
            node instanceof Element &&
            (node.matches('.handcard') || node.querySelector('.handcard'))
          ) {
            document.documentElement.dataset['handSeen'] = 'yes';
            watcher.disconnect();
          }
        }
    });
    watcher.observe(document, { subtree: true, childList: true });
  });
  async function shield(revision: number, seat: string) {
    await at(page, revision, 'hidden', seat);
    await expect(page.locator('#veil h1')).toContainText('player ' + seat);
    await expect(page.locator('#veil [data-do=reveal]')).toBeVisible();
    await expect(page.locator('#table')).toBeHidden();
    await expect(page.locator('.handcard, #orders [data-kind]')).toHaveCount(0);
  }
  async function restore(revision: number, seat: string) {
    await page.reload();
    await shield(revision, seat);
    await expect(page.locator('html')).not.toHaveAttribute('data-hand-seen', 'yes');
    await page.locator('#veil [data-do=reveal]').click();
    await at(page, revision, 'turn', seat);
  }

  await deploy(page, 'Recon Specialist', 3);
  await shield(1, 'B');
  await restore(1, 'B');
  await expect(page.locator('.handcard')).toHaveCount(4);
  await deploy(page, 'Heavy Brute', 45);
  await shield(2, 'A');
  await page.locator('#veil [data-do=reveal]').click();
  await at(page, 2, 'turn', 'A');
  await expect(page.locator('.handcard')).toHaveCount(3);
  const saved = await position(page);
  await restore(2, 'A');
  expect(await position(page)).toEqual(saved);
  // A page restored from the back/forward cache reuses the previous DOM.
  await page.locator('[data-hand="0"]').click();
  await page.locator('[data-do=inspect]').click();
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })),
  );
  await shield(2, 'A');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.evaluate(() =>
    window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })),
  );
  await shield(2, 'A');
  await page.locator('#veil [data-do=reveal]').click();
  await at(page, 2, 'turn', 'A');
  await page.locator('[data-kind=pass]').click();
  await shield(3, 'B');
  expect(errors).toEqual([]);
});

test('a fork restores at the defender reaction and retains the complete original replay', async ({
  page,
}) => {
  const errors = await openGame(page);
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.locator('#open').setInputFiles('tests/fixtures/relay-07.json');
  await at(page, 0, 'replay');
  for (let i = 0; i < 2; i++) await page.locator('[data-do=nextRound]').click();
  for (let i = 0; i < 3; i++) await page.locator('[data-do=step]').click();
  await at(page, 15, 'replay', 'A');
  await page.locator('[data-do=fork]').click();
  await page.locator('#panel [data-do=as-A]').click();
  await at(page, 15, 'reaction', 'A');
  const pending = await position(page);
  await page.reload();
  await at(page, 15, 'reaction', 'A');
  expect(await position(page)).toEqual(pending);
  await expect(page.locator('.kicker')).toContainText('Unranked branch');
  await expect(page.locator('[data-cell="24"]')).toHaveAttribute('aria-label', /3 HP/);
  await expect(page.locator('#orders [data-kind=react]')).toContainText('Cover Protocol');
  await expect(page.locator('#orders [data-kind=react]')).toHaveClass(/primary/);
  await expect(page.locator('#orders [data-kind=decline]')).not.toHaveClass(/primary/);
  await expect(page.locator('#orders [data-kind=decline]')).toBeVisible();
  await page.locator('#navbuttons [data-do=menu]').click();
  await page.locator('#panel [data-do=original]').click();
  await page.locator('#panel [data-do=confirm]').click();
  await at(page, 0, 'replay');
  await page.locator('#scrub').press('End');
  await at(page, 42, 'replay');
  await expect(page.locator('.commander.A .score')).toHaveText(/8\s*VP/);
  await expect(page.locator('.commander.B .score')).toHaveText(/3\s*VP/);
  expect(errors).toEqual([]);
});
