// Manual portability smoke check. Requires installed Playwright browser binaries.
const { webkit, firefox } = require('playwright');
const { pathToFileURL } = require('node:url');
const { resolve } = require('node:path');
const fs = require('node:fs');
const assert = require('node:assert/strict');
fs.mkdirSync('artifacts/engines', { recursive: true });
async function smoke(type) {
  const browser = await type.launch(
    type === webkit && process.env.COMMAND_WEBKIT
      ? { executablePath: process.env.COMMAND_WEBKIT }
      : {},
  );
  const name = type.name();
  try {
    const p = await browser.newPage({
      viewport: { width: 1280, height: 800 },
      reducedMotion: 'reduce',
      offline: true,
    });
    const errors = [];
    p.on('pageerror', (err) => errors.push(err.message));
    p.on('request', (req) => {
      if (/^https?:/.test(req.url())) errors.push('External request');
    });
    p.setDefaultTimeout(12000);
    await p.goto(pathToFileURL(resolve('dist/Command.html')).href + '?seed=275');
    await p.waitForSelector('#game[data-revision="0"]');
    const webgl = !!(await p.locator('canvas.board-canvas').count());
    await p.click('[data-hand="1"]');
    const cell = p.locator('[data-cell="3"]');
    await cell.focus();
    await p.keyboard.press('Enter');
    await p.waitForSelector('#game[data-phase="turn"][data-revision="2"]');
    assert.equal(await cell.getAttribute('data-owner'), 'A');
    await p.screenshot({ path: 'artifacts/engines/' + name + '.jpg' });
    await p.click('[data-do=menu]');
    await p.locator('#open').setInputFiles('tests/fixtures/relay-07.json');
    await p.click('[data-do=confirm]');
    await p.waitForSelector('#game[data-phase="replay"]');
    await p.click('[data-do=nextRound]');
    assert.equal(await p.locator('#game').getAttribute('data-round'), '2');
    assert.deepEqual(errors, []);
    console.log({ name, version: browser.version(), webgl, errors });
  } finally {
    await browser.close();
  }
}
(async () => {
  for (const type of [webkit, firefox]) {
    try {
      await smoke(type);
    } catch (e) {
      console.error(type.name(), e);
      process.exitCode = 1;
    }
  }
})();
