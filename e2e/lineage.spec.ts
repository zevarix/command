import { withoutWebGL2, readSave } from './browser';
import { test, expect, type Page } from '@playwright/test';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { beginMission, recordMission } from '../src/campaign';
import { capture, saveKey } from '../src/autosave';
import { choose } from '../src/bot';
import { Match } from '../src/replay';
import { makeSlot } from '../src/shelf';
import { skirmishPack } from '../src/victory';

const modes = { A: 'human', B: 'standard' } as const;
const complete = (game: Match) => {
  const content = game.contentPack();
  while (!game.result) {
    const view = game.view();
    game.play({ seat: view.self, revision: view.revision, action: choose(content, view).id });
  }
  return game;
};
const saved = (page: Page) =>
  page.evaluate(() =>
    Object.fromEntries(
      Object.entries(localStorage).filter(
        ([key]) =>
          key.startsWith('command.stargazer.orbit.') ||
          key === 'command.stargazer.autosave' ||
          key.includes('.shelf.'),
      ),
    ),
  );

test.beforeEach(async ({ page }) => {
  await page.context().setOffline(true);
  await page.addInitScript(withoutWebGL2);
  await page.goto(pathToFileURL(resolve('dist/Command.html')).href);
});

test('compare archived routes on a phone without loading either mission into the current slot', async ({
  page,
}) => {
  const first = complete(beginMission(undefined, 0));
  const original = complete(beginMission(first, 1));
  const game = original.fork(84);
  game.play({
    seat: 'A',
    revision: 84,
    action: game.view().legal.find((o) => o.kind === 'move' && o.cell === 19)!.id,
  });
  complete(game);
  const entries: Record<string, string> = {};
  for (const match of [first, original, game]) {
    recordMission(match, {
      length: 0,
      key: () => null,
      getItem: () => null,
      setItem: (key, value) => {
        entries[key] = value;
      },
    });
  }
  await page.evaluate((data) => {
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
  }, entries);
  await page.setViewportSize({ width: 320, height: 568 });
  await page.click('#navbuttons [data-do=menu]');
  const before = await saved(page);
  await page.click('#panel [data-do=campaign]');
  await page.click('.orbit-log summary');
  await expect(page.locator('.orbit-log')).toContainText('Original mission');
  await page.locator('.orbit-log button').filter({ hasText: 'Branch at #84' }).click();
  await expect(page.locator('.orbit-next')).toContainText('Service Tunnel');
  await page.click('[data-orbit=compare]');
  await expect(page.locator('.compare-change')).toContainText('Round 5');
  await expect(page.locator('.compare-change')).toContainText('D4');
  await expect(page.locator('.compare-results section').first()).toContainText('Clear Skies');
  await expect(page.locator('.compare-results section').last()).toContainText('Service Tunnel');
  await expect(page.locator('.compare-results section').last()).toContainText('Swift');
  await page.click('[data-compare=latest]');
  await expect(page.locator('tbody')).toContainText('5 / 4');
  await expect(page.locator('tbody')).toContainText('4 / 5');
  expect(await page.locator('#panel').evaluate((el) => el.scrollWidth <= el.clientWidth + 1)).toBe(
    true,
  );
  await page.click('[data-compare=back]');
  await expect(page.locator('.orbit-next')).toContainText('Service Tunnel');
  await page.click('[data-orbit=debrief]');
  await expect(page.locator('#debrief')).toContainText('The Switchyard');
  await page.click('[data-review=compare]');
  await expect(page.locator('.compare-change')).toContainText('D4');
  await page.click('[data-compare=back]');
  await expect(page.locator('#debrief')).toContainText('The Switchyard');
  await page.click('[data-review=back]');
  await expect(page.locator('.orbit-next')).toContainText('Service Tunnel');
  await page.click('[data-orbit=origin]');
  await expect(page.locator('.orbit-next')).toContainText('Clear Skies');
  await expect(page.locator('[data-orbit=compare]')).toHaveCount(0);
  expect(await saved(page)).toEqual(before);
  await page.click('.orbit-log summary');
  await page.locator('.orbit-log button').filter({ hasText: 'Branch at #84' }).click();
  await page.click('[data-orbit=debrief]');
  await page.click('[data-round-select="1"]');
  await page.click('#db-snapshot [data-watch="0"]');
  await expect(page.locator('#game')).toHaveAttribute('data-phase', 'replay');
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0');
  const resumed = await readSave(page);
  expect(resumed.original).toEqual(original.snapshot());
  expect(resumed.position).toEqual(game.snapshot());
  // A shelf import may have a parent attached but no archive entry for it.
  await page.evaluate(
    (key) => localStorage.removeItem(key),
    'command.stargazer.orbit.v1.' + original.id,
  );
  await page.reload();
  await expect(page.locator('#game')).toHaveAttribute('data-revision', '0');
  await page.click('#navbuttons [data-do=menu]');
  await page.click('#panel [data-do=campaign]');
  await page.click('[data-orbit=compare]');
  await expect(page.locator('.compare-results section').first()).toContainText('Clear Skies');
  await expect(page.locator('.compare-results section').last()).toContainText('Service Tunnel');
});

test('modified mission branches compare armies and stay separate from campaign reports on reload', async ({
  page,
}) => {
  const mission = complete(beginMission(undefined, 0));
  const pack = skirmishPack(
    mission.contentPack(),
    { mode: 'elimination', goal: 8, rounds: 1 },
    'full',
  );
  const original = new Match(pack, mission.exportPrivate().setup);
  const play = (line: Match, kind: 'deploy' | 'pass') => {
    const v = line.view();
    line.play({
      seat: v.self,
      revision: v.revision,
      action: v.legal.find((o) => o.kind === kind)!.id,
    });
  };
  play(original, 'deploy');
  while (!original.result) play(original, 'pass');
  const game = original.fork(0);
  while (!game.result) play(game, 'pass');
  const entries: Record<string, string> = {
    [saveKey]: JSON.stringify(capture({ game, modes, original })),
    [saveKey + '.shelf.1']: JSON.stringify(makeSlot('Open', { game: mission, modes })),
    [saveKey + '.shelf.2']: JSON.stringify(
      makeSlot('Fork', { game: mission.fork(0), modes, original: mission }),
    ),
    [saveKey + '.shelf.3']: JSON.stringify(makeSlot('Custom', { game, modes, original })),
  };
  await page.evaluate((data) => {
    for (const [k, v] of Object.entries(data)) localStorage.setItem(k, v);
  }, entries);
  await page.reload();
  await page.click('#veil [data-do=menu]');
  await page.click('#panel [data-do=compare]');
  await expect(page.locator('.compare-change')).toContainText('1 in play');
  await expect(page.locator('.compare-change')).toContainText('0 in play');
  await page.click('[data-compare=latest]');
  await expect(page.locator('.comparison')).not.toContainText('VP');
  await expect(page.locator('tbody')).toContainText('Total HP');
  await page.keyboard.press('Escape');
  await page.click('#veil [data-do=menu]');
  await page.click('#panel [data-do=shelf]');
  await expect(page.locator('#slots')).toContainText('Last Light · Original mission');
  await expect(page.locator('#slots')).toContainText('Last Light · Mission branch');
  await expect(page.locator('#slots')).toContainText(
    'Last Light · Modified rematch branch · Campaign unchanged · Full Command',
  );
  await page.click('[data-entry=back]');
  await page.click('#panel [data-do=campaign]');
  await expect(page.locator('#orbit')).toContainText('rematch is separate from this campaign');
  await expect(page.locator('#orbit')).toContainText('Full Command');
  await expect(page.locator('.orbit-log')).toHaveCount(0);
  expect(await saved(page)).toEqual(entries);
});
