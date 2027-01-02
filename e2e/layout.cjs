// Supplemental browser probe. Runs the portable file with the included scripted replay.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { createHash } = require('node:crypto');
const { chromium } = require('playwright');

async function probe(name, scenario) {
  const file = path.resolve('dist/Command.html');
  const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  const report = { sha256: digest(), checks: [], errors: [] };
  const dir = 'artifacts/independent/' + name + '-' + report.sha256.slice(0, 12) + '-' + Date.now();
  fs.mkdirSync(dir, { recursive: true });
  console.log(dir);
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  try {
    const page = await browser.newPage({
      isMobile: true,
      hasTouch: true,
      viewport: { width: 1366, height: 768 },
      offline: true,
      reducedMotion: 'reduce',
    });
    const $ = (s) => page.locator(s);
    const click = (name) =>
      $('[data-do="' + name + '"]:visible')
        .first()
        .click();
    page.on('pageerror', (e) => report.errors.push(e.message));
    await page.goto(pathToFileURL(file).href);
    await click('menu');
    await page.selectOption('[name=seatB]', 'human');
    await $('#open').setInputFiles('tests/fixtures/relay-07.json');
    await $('#game[data-phase=replay]').waitFor();
    async function check(phase, sizes) {
      assert.equal(await $('#game').getAttribute('data-phase'), phase);
      for (const [width, height] of sizes) {
        await page.setViewportSize({ width, height });
        // Wait through ResizeObserver and the next paint of the projected board.
        await page.evaluate(
          () =>
            new Promise((ok) =>
              requestAnimationFrame(() =>
                requestAnimationFrame(() => requestAnimationFrame(() => ok())),
              ),
            ),
        );
        await page.screenshot({
          path: dir + '/' + phase + '-' + width + 'x' + height + '.jpg',
          quality: 86,
        });
        const misses = await page.evaluate(() => {
          const selectors =
            '#orders button, #camera button, .timeline button, .timeline input, #navbuttons button, #ticker span, .score, .round b, .identityLine b, #left button';
          return [...document.querySelectorAll(selectors)].flatMap((el) => {
            const b = el.getBoundingClientRect();
            if (!b.width || !b.height || getComputedStyle(el).visibility === 'hidden') return [];
            const label = el.getAttribute('aria-label') || el.innerText;
            const issue = [];
            if (
              b.left < 0 ||
              b.right > innerWidth + 0.5 ||
              b.bottom > innerHeight + 0.5 ||
              b.top < 0
            )
              issue.push('outside viewport');
            if (el.scrollWidth > el.clientWidth + 2 && el.clientWidth > 0)
              issue.push('text overflow');
            const hit = document.elementFromPoint(b.x + b.width * 0.5, b.y + b.height * 0.5);
            if (el.matches('button,input') && (!hit || !el.contains(hit)))
              issue.push('center obstructed');
            return issue.length ? [{ label, issue }] : [];
          });
        });
        report.checks.push({ phase, width, height, misses });
        if (misses.length) console.log(phase, width, height, misses);
      }
    }
    await scenario({ page, $, click, check });
    assert.deepEqual(
      report.checks.filter((c) => c.misses.length),
      [],
    );
    assert.deepEqual(report.errors, []);
    assert.equal(digest(), report.sha256);
    report.completed = true;
    console.log('Verified', report.checks.length, 'layouts');
  } finally {
    fs.writeFileSync(dir + '/receipt.json', JSON.stringify(report, null, 2) + '\n');
    await browser.close();
  }
}

async function layout({ $, click, check }) {
  await click('nextRound');
  await click('nextRound');
  for (let i = 0; i < 3; i++) await click('step');
  assert.equal(await $('#game').getAttribute('data-revision'), '15');
  await check('replay', [
    [320, 568],
    [360, 640],
    [568, 320],
    [667, 375],
    [768, 1024],
    [1024, 768],
    [1280, 720],
  ]);
  await click('fork');
  await click('as-both');
  await click('reveal');
  await check('reaction', [
    [320, 568],
    [360, 640],
    [568, 320],
    [667, 375],
    [768, 1024],
    [800, 600],
    [980, 620],
    [1024, 768],
    [1175, 620],
    [1280, 720],
    [1440, 900],
  ]);
  await $('[data-kind=decline]').click();
  await click('reveal');
  await check('activation', [
    [320, 568],
    [568, 320],
    [768, 1024],
    [980, 620],
    [1175, 620],
    [1280, 720],
  ]);
}
module.exports = { probe };
if (require.main === module)
  probe('layout', layout).catch((e) => {
    console.error(e);
    process.exitCode = 1;
  });
