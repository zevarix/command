import { withoutWebGL2 } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { Match, type Transcript } from '../src/replay';
import { pack } from '../src/pack';
import source from '../tests/fixtures/relay-07.json' with { type: 'json' };

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.clock.install({ time: new Date('2026-01-01T12:00:00Z') });
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href + '?seed=275');
});

async function tip(page: Page, kind: string) {
  const order = page.locator('#orders [data-kind=' + kind + ']');
  await expect(order.locator('svg').first()).toBeVisible();
  await order.focus();
  const help = page.locator('#order-tip[role=tooltip]');
  await expect(help).toBeVisible();
  await expect(help).toContainText(new RegExp(kind, 'i'));
}

test('solo turns distinguish a free preview, handing off a card and a committed unit', async ({
  page,
}) => {
  const flow = page.locator('#turn-flow');
  const game = page.locator('#game');
  await expect(flow).toBeVisible();
  await expect(flow).toHaveAttribute('data-phase', 'choose');
  await expect(flow.locator('b')).toContainText(/your turn/i);
  await expect(flow).toContainText('Deploying ends your turn');
  await expect(flow.locator('strong')).toContainText('Enemy turn');
  await expect(page.locator('#ticker')).toContainText('Ready next round');
  await page.keyboard.press('2');
  await expect(flow).toHaveAttribute('data-phase', 'choose');
  await expect(game).toHaveAttribute('data-revision', '0');
  // Freeze the brief opponent decision so even a slow runner sees the handoff.
  await page.clock.pauseAt(new Date('2026-01-01T12:02:00Z'));
  await page.locator('[data-cell="3"]').press('Enter');
  await expect(flow).toHaveAttribute('data-phase', 'bot');
  await expect(flow.locator('b')).toContainText(/enemy turn/i);
  await expect(flow).toContainText(/deployed/i);
  await page.clock.runFor(1500);
  await expect(game).toHaveAttribute('data-revision', '2');
  await expect(flow).toHaveAttribute('data-phase', 'choose');
  await expect(flow.locator('b')).toContainText(/your turn/i);
  await expect(flow).toContainText('You deployed');
  await expect(flow.locator('strong')).toContainText('Enemy');
  await tip(page, 'pass');
  await page.keyboard.press('Enter');
  await page.clock.runFor(5000);
  await expect(game).toHaveAttribute('data-revision', '5');
  await expect(flow).toHaveAttribute('data-phase', 'choose');
  await page.locator('[data-cell="10"]').press('Enter');
  await expect(flow).toHaveAttribute('data-phase', 'unit');
  await expect(flow).toContainText(/1 AP/i);
  await expect(flow.locator('b')).toContainText(/your turn/i);
  await expect(flow.locator('strong')).toContainText(/enemy/i);
  await tip(page, 'guard');
  await tip(page, 'finish');
  await expect(game).toHaveAttribute('data-revision', '7');
  await expect(flow).toHaveAttribute('data-phase', 'unit');
  await page.keyboard.press('Enter');
  await expect(flow).toHaveAttribute('data-phase', 'bot');
});

test('the defender owns the reaction even though the attacker still has the turn', async ({
  page,
}) => {
  const tape = Match.load(pack, source as Transcript).snapshot(15).tape;
  await page.setViewportSize({ width: 390, height: 844 });
  await page.locator('#navbuttons [data-do=menu]').press('Enter');
  await page.locator('#open').setInputFiles({
    name: 'reaction.json',
    mimeType: 'application/json',
    buffer: Buffer.from(JSON.stringify(tape)),
  });
  const flow = page.locator('#turn-flow');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'reaction');
  await expect(flow).toBeVisible();
  await expect(flow).toHaveAttribute('data-phase', 'reaction');
  await expect(flow.locator('b')).toContainText(/your reaction|react/i);
  await page.locator('#orders [data-kind=react]').focus();
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '15');
  await expect(flow).toHaveAttribute('data-phase', 'reaction');
  await page.keyboard.press('Enter');
  await expect(page.locator('[data-cell="24"]')).toHaveAccessibleName(/2 HP.*Slowed/);
  await expect(flow).not.toHaveAttribute('data-phase', 'reaction');
});
