import { withoutWebGL2, writeStorage } from './browser';
import { test, expect } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { capture, saveKey } from '../src/autosave';
import { choose } from '../src/bot';
import { pack, setup } from '../src/pack';
import { Match } from '../src/replay';
import { skirmishPack, victoryOptions } from '../src/victory';

test('Advisor previews the handoff for free, can be muted and passes only on request', async ({
  page,
}) => {
  await page.context().setOffline(true);
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
  const rules = skirmishPack(pack, victoryOptions(pack), 'full');
  const game = new Match(rules, setup(1));
  while (game.length < 75) {
    const v = game.view();
    game.play({ seat: v.self, revision: game.length, action: choose(rules, v).id });
  }
  const saved = JSON.stringify(capture({ game, modes: { A: 'human', B: 'human' } }));
  await writeStorage(page, saveKey, saved);
  await page.reload();
  const advisor = page.locator('#advisor');
  const report = page.locator('.advisor-report');
  await expect(advisor).toHaveCount(0);
  await page.click('#veil [data-do=reveal]');
  await expect(advisor).toContainText('6 over bank');
  for (const [width, height] of [
    [320, 568],
    [568, 320],
    [768, 1024],
    [1280, 720],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expect(advisor).toBeVisible();
    expect(
      await advisor.evaluate((el) => {
        const r = el.getBoundingClientRect();
        return (
          r.top >= 0 &&
          r.bottom <= innerHeight &&
          r.left >= 0 &&
          r.right <= innerWidth &&
          el.contains(document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)) &&
          el.scrollWidth <= el.clientWidth + 1
        );
      }),
    ).toBe(true);
    await advisor.press('Enter');
    await expect(report).toContainText('8 CP');
    await expect(report).toContainText('6 CP');
    await expect(report).toContainText('5 ready');
    await expect(report).toContainText('4 playable cards');
    await expect(report).toContainText('D4 could take fire');
    await expect(report).toContainText('Reach A4');
    await expect(page.locator('#advisor-back')).toBeFocused();
    expect(
      await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    await page.locator('#advisor-back').press('Enter');
    await expect(report).toHaveCount(0);
    expect(await page.evaluate((key) => localStorage.getItem(key), saveKey)).toBe(saved);
  }
  await advisor.click();
  await page.uncheck('#advisor-alerts');
  await page.keyboard.press('Escape');
  await expect(advisor).toHaveText('Advisor');
  await advisor.click();
  await page.click('#advisor-proceed');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'hidden');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '76');
  await expect(advisor).toHaveCount(0);
  await expect(report).toHaveCount(0);
  await page.click('#veil [data-do=reveal]');
  await expect(advisor).toHaveText('Advisor');
  await advisor.click();
  await expect(report).toContainText('Seat B');
  await expect(report).toContainText('ends the round');
});
