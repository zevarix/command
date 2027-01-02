// Exercise ordinary Human/Human play. No imported recording or engine access.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { pathToFileURL } = require('node:url');
const { chromium } = require('playwright');

const file = path.resolve('dist/Command.html');
const threeReady = process.argv.includes('--three-ready');
const digest = () => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const report = { sha256: digest(), checks: [], views: [], handoffs: 0, errors: [], network: [] };
const output = path.resolve(
  'artifacts/independent',
  'guidance-' + report.sha256.slice(0, 12) + '-' + Date.now(),
);
fs.mkdirSync(output, { recursive: true });
console.log(output);

async function test(browser, touch) {
  const screen = touch ? 'touch' : 'desktop';
  const viewport = touch ? { width: 390, height: 844 } : { width: 1366, height: 768 };
  const page = await browser.newPage({
    viewport,
    isMobile: touch,
    hasTouch: touch,
    reducedMotion: 'reduce',
    offline: true,
  });
  page.on('pageerror', (e) => report.errors.push(e.message));
  page.on('request', (r) => {
    if (/^https?:/.test(r.url())) report.network.push(r.resourceType());
  });
  page.setDefaultTimeout(12000);
  const $ = (selector) => page.locator(selector);
  const hit = (locator) => (touch ? locator.tap() : locator.click());
  const click = (name) => hit($('[data-do="' + name + '"]:visible').first());
  const order = (kind) => $('#orders [data-kind="' + kind + '"]');
  const tile = (pos) => $('.tile[aria-label^="' + pos + ' "]');
  const state = () => $('#game').evaluate((g) => ({ ...g.dataset }));
  const instruction = () => $('#ticker').innerText();
  const done = (what) => {
    report.checks.push(screen + ' ' + what);
    console.log('Verified', screen, what);
  };
  async function screenshot(name) {
    const { width, height } = page.viewportSize();
    await page.screenshot({
      path: path.join(output, screen + '-' + name + '-' + width + 'x' + height + '.jpg'),
      quality: 88,
    });
  }
  async function resize(size) {
    if (page.viewportSize().width === size.width && page.viewportSize().height === size.height)
      return;
    await page.setViewportSize(size);
    await page.evaluate(
      () =>
        new Promise((ok) =>
          requestAnimationFrame(() =>
            requestAnimationFrame(() => requestAnimationFrame(() => ok())),
          ),
        ),
    );
  }
  async function view(name, more = false) {
    const sizes =
      more && touch
        ? [
            [320, 568],
            [568, 320],
            [844, 390],
            [390, 844],
          ]
        : [];
    if (!more || !touch) sizes.push([viewport.width, viewport.height]);
    for (const [width, height] of sizes) {
      await resize({ width, height });
      await screenshot(name);
      const sample = await page.evaluate(() => {
        const buttons = [...document.querySelectorAll('#orders button, #ticker button')];
        const ticker = document.querySelector('#ticker');
        const area = ticker.getBoundingClientRect();
        const issues = [];
        for (const el of [ticker, ...buttons]) {
          const rect = el.getBoundingClientRect();
          const label = el.ariaLabel || el.innerText;
          if (
            !rect.width ||
            !rect.height ||
            rect.left < -0.5 ||
            rect.right > innerWidth + 0.5 ||
            rect.top < -0.5 ||
            rect.bottom > innerHeight + 0.5 ||
            el.scrollWidth > el.clientWidth + 2 ||
            el.scrollHeight > el.clientHeight + 2 ||
            getComputedStyle(el).visibility === 'hidden'
          )
            issues.push('Clipped ' + label);
          if (
            el !== ticker &&
            !el.contains(
              document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2),
            )
          ) {
            issues.push('Obstructed ' + label);
          }
          if (
            el.closest('#orders') &&
            rect.x < area.right &&
            rect.right > area.left &&
            rect.y < area.bottom &&
            rect.bottom > area.top
          )
            issues.push('Instruction overlaps ' + label);
        }
        if (ticker.querySelector('strong') && !/\d AP/.test(ticker.innerText))
          issues.push('AP hidden');
        return {
          instruction: ticker.innerText,
          buttons: buttons.map((b) => b.ariaLabel || b.innerText),
          issues,
        };
      });
      report.views.push({ screen, name, width, height, ...sample });
      if (sample.issues.length) console.log(name, width, height, sample.issues);
    }
  }
  async function start() {
    await click('menu');
    await page.selectOption('[name=seatA]', 'human');
    await page.selectOption('[name=seatB]', 'human');
    await page.selectOption('[name=initiative]', 'A');
    await page.fill('#seed', '275');
    const replacing = Number((await state()).revision) > 0;
    await hit($('#setup button[type=submit]'));
    if (replacing) await click('confirm');
    await at(0, 'turn', 'A');
  }
  async function at(revision, phase, seat) {
    const s = await state();
    assert.deepEqual([Number(s.revision), s.phase, s.seat], [revision, phase, seat]);
  }
  async function pick(pos) {
    const b = await tile(pos).boundingBox();
    const x = b.x + b.width / 2,
      y = b.y + b.height / 2;
    if (touch) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  }
  async function step(action, count = 1) {
    const before = await state();
    await action();
    const after = await state();
    assert.equal(+after.revision, +before.revision + count);
    if (after.seat !== before.seat) {
      assert.equal(after.phase, 'hidden');
      assert.equal(await $('#ticker').isVisible(), false);
      assert.equal(await $('#orders button:visible, .handcard, .tile[data-ready=true]').count(), 0);
      assert.match(await $('#veil h1').innerText(), new RegExp('player ' + after.seat, 'i'));
      await page.keyboard.press('1');
      assert.equal(await $('dialog[open]').count(), 0);
      if (after.revision === '5' && before.round === '2') await screenshot('handoff');
      await click('reveal');
      report.handoffs++;
      assert.equal((await state()).seat, after.seat);
    }
  }
  const act = (kind) => step(() => hit(order(kind)));
  const pass = () => act('pass');
  async function deploy(name, pos) {
    const card = $('.handcard[aria-label^="' + name + ' "]').first();
    if ((await card.getAttribute('aria-pressed')) !== 'true') await hit(card);
    assert.equal(await tile(pos).getAttribute('data-legal'), 'deploy');
    await step(() => pick(pos));
    assert.ok((await tile(pos).getAttribute('aria-label')).includes(name));
  }
  async function passStyle(only = false) {
    assert.equal(await order('pass').isVisible(), true);
    assert.equal(
      await order('pass').evaluate((b) => b.classList.contains('primary')),
      only,
      'Pass should be primary only when no play is available',
    );
  }
  async function ready(...positions) {
    const visible = await $('.tile[data-ready=true]').evaluateAll((cells) =>
      cells.map((c) => c.ariaLabel.split(' ')[0]),
    );
    assert.deepEqual(visible.sort(), positions.slice().sort());
    for (const pos of positions) assert.match(await tile(pos).innerText(), /ready/i);
  }
  async function focused(pos) {
    assert.equal(await $('dialog[open]').count(), 0, 'Board selection should stay on the board');
    const selected = await $('.tile.active').evaluateAll((tiles) =>
      tiles.map((t) => t.ariaLabel.split(' ')[0]),
    );
    assert.deepEqual(selected, [pos]);
  }
  async function inspectSelection(revision, phase, pos, name, status, sample, seat = 'A') {
    const check = async () => {
      await at(revision, phase, seat);
      if (pos) {
        await focused(pos);
      } else {
        assert.equal(await $('dialog[open]').count(), 0);
        assert.match(await $('.handcard[aria-pressed=true]').getAttribute('aria-label'), name);
      }
      assert.match(await instruction(), name);
      assert.match(await instruction(), status);
      const back = $('[data-do=next-unit]');
      const label = phase === 'reaction' ? 'Back to defense' : 'Back to unit';
      assert.equal((await back.innerText()).trim().toLowerCase(), label.toLowerCase());
      assert.equal(await back.getAttribute('aria-label'), label);
      assert.equal(await $('[data-do=inspect]:visible').count(), 1);
    };
    await check();
    await view(sample, true);
    await click('inspect');
    assert.match(await $('#panel[open]').innerText(), name);
    await screenshot(sample + '-details');
    await click('close');
    await check();
    await click('next-unit');
    await at(revision, phase, seat);
  }
  async function preview(revision, pos) {
    await at(revision, 'turn', 'A');
    await focused(pos);
    assert.equal(await $('[data-kind=activate]:visible,[data-kind=finish]:visible').count(), 0);
    assert.equal(await order('guard').isVisible(), true);
    assert.ok(await $('.tile[data-legal=move]').count());
    assert.match(await instruction(), /move/i);
    assert.match(await instruction(), /2 AP/i);
    await passStyle();
  }
  try {
    await page.goto(pathToFileURL(file).href);
    await $('.board-canvas').waitFor();
    await start();
    if (threeReady) {
      // With just two choices, a reversed keyboard shortcut is undetectable.
      await deploy('Recon Specialist', 'D1');
      await pass();
      await deploy('Response Operative', 'E1');
      await pass();
      await pass();
      await pass();
      await deploy('Bulwark', 'C1');
      await pass();
      await pass();
      await ready('D1', 'E1', 'C1');
      const selected = () => $('.tile.active').evaluate((el) => el.ariaLabel.split(' ')[0]);
      const expected = [await selected()];
      await click('next-unit');
      expected.push(await selected());
      await click('next-unit');
      expected.push(await selected());
      assert.equal(new Set(expected).size, 3);
      await click('next-unit');
      await at(9, 'turn', 'A');
      assert.equal(await selected(), expected[0]);
      for (const [key, i] of [
        ['q', 2],
        ['Shift+n', 1],
        ['e', 2],
        ['n', 0],
      ]) {
        await page.keyboard.press(key);
        await at(9, 'turn', 'A');
        assert.equal(await selected(), expected[i]);
      }
      await view('three-ready', true);
      done('forward and backward controls cycle three units without cost');
      await pick('E1');
      await preview(9, 'E1');
      assert.match(await order('ability').innerText(), /protect.*D1/i);
      await view('protect-options', true);
      await pick('D1');
      await preview(9, 'D1');
      assert.doesNotMatch(await tile('D1').getAttribute('aria-label'), /guard/i);
      await pick('E1');
      await preview(9, 'E1');
      await step(() => hit(order('ability')), 2);
      await at(11, 'activation', 'A');
      await focused('E1');
      assert.match(await tile('D1').getAttribute('aria-label'), /guard/i);
      assert.match(await instruction(), /1 AP/i);
      done('selecting D1 is free, only the Protect order grants Guard and spends 1 AP');
      return;
    }
    await passStyle();
    await deploy('Recon Specialist', 'D1');
    await pass();
    await at(2, 'turn', 'A');
    await ready();
    await passStyle();
    assert.ok(await $('.handcard[data-playable=true]').count());
    await view('cards-only');
    assert.match(await instruction(), /play|card|deploy/i);
    await pass();
    await pass();
    await preview(4, 'D1');
    await ready('D1');
    await deploy('Response Operative', 'E1');
    await pass();

    // E1 is exhausted, D1 can act, and the opponent just passed.
    await ready('D1');
    await preview(6, 'D1');
    await view('preview', true);
    const cp = await $('#power strong').innerText();
    await pick('G7');
    await preview(6, 'D1');
    await pick('E1');
    await inspectSelection(
      6,
      'turn',
      'E1',
      /Response Operative/i,
      /exhausted|next round|spent|not ready/i,
      'exhausted',
    );
    await preview(6, 'D1');

    // A deployable card and a unit are both reversible previews.
    const bulwark = $('.handcard[aria-label^="Bulwark "]').first();
    await hit(bulwark);
    await hit(bulwark);
    assert.equal(await $('dialog[open]').count(), 0);
    if ((await bulwark.getAttribute('aria-pressed')) !== 'true') await hit(bulwark);
    await at(6, 'turn', 'A');
    assert.ok(await $('.tile[data-legal=deploy]').count());
    assert.equal(await $('.tile[data-legal=move]').count(), 0);
    await passStyle();
    await view('card-selected', true);
    await click('inspect');
    assert.match(await $('#panel[open]').innerText(), /Bulwark/i);
    await click('close');
    await click('next-unit');
    await preview(6, 'D1');
    assert.equal(await $('#power strong').innerText(), cp);
    assert.equal(await tile('D4').getAttribute('data-legal'), 'move');
    await step(() => pick('D4'), 2);
    await at(8, 'activation', 'A');
    await view('one-action', true);
    assert.match(await instruction(), /1 AP/i);
    assert.match(await instruction(), /guard|finish/i);
    assert.equal(await order('finish').isVisible(), true);
    assert.equal(await $('.tile[data-legal=move]').count(), 0);
    assert.equal(await $('[data-do=next-unit]:visible').count(), 0);
    assert.match(await tile('D4').getAttribute('aria-label'), /Recon Specialist/);
    await act('guard');
    done('misclick, inspection and card preview spent nothing, move committed exactly once');

    // A passes with legal cards, then the round starts with two ready units.
    await pass();
    await passStyle();
    await pass();
    await preview(11, 'D4');
    await ready('D4', 'E1');
    await view('two-ready', true);
    await click('next-unit');
    await preview(11, 'E1');
    await click('next-unit');
    await preview(11, 'D4');
    await pick('E1');
    await preview(11, 'E1');
    await pick('E1');
    await preview(11, 'E1');
    if (!touch) {
      for (const [key, pos] of [
        ['n', 'D4'],
        ['Shift+n', 'E1'],
        ['e', 'D4'],
        ['q', 'E1'],
      ]) {
        await page.keyboard.press(key);
        await preview(11, pos);
      }
    }
    await hit($('.handcard[aria-label^="Bulwark "]').first());
    assert.match(await $('[data-do=next-unit]').innerText(), /back to unit/i);
    if (touch) await click('next-unit');
    else await page.keyboard.press('Escape');
    await preview(11, 'E1');
    await pick('D4');
    await preview(11, 'D4');
    await pick('E1');
    await preview(11, 'E1');
    await step(() => hit(order('guard')), 2);
    await at(13, 'activation', 'A');
    assert.match(await tile('E1').getAttribute('aria-label'), /Guard/);
    await pick('D4');
    await inspectSelection(
      13,
      'activation',
      'D4',
      /Recon Specialist/i,
      /committed|finish|active|E1|Operative/i,
      'other-unit',
    );
    await focused('E1');
    assert.match(await instruction(), /1 AP/i);
    await hit(bulwark);
    await inspectSelection(
      13,
      'activation',
      null,
      /Bulwark/i,
      /finish.*E1|E1.*first/i,
      'other-card',
    );
    await at(13, 'activation', 'A');
    await focused('E1');
    assert.match(await instruction(), /1 AP/i);
    await view('committed');
    await act('finish');
    await pass();
    await preview(15, 'D4');
    await ready('D4');
    done('cycling and tapping are free, Guard commits E1, D4 is next after Finish');

    // Empty the CP pool before the first refresh. Neither new unit can act yet.
    await start();
    await deploy('Recon Specialist', 'D1');
    await pass();
    await deploy('Response Operative', 'E1');
    await pass();
    await at(4, 'turn', 'A');
    await view('pass-only');
    assert.equal(await $('#power strong').innerText(), '0');
    await ready();
    await passStyle(true);
    assert.equal(await $('.handcard[data-playable=true]').count(), 0);
    assert.match(await instruction(), /pass|end round/i);
    await pass();
    assert.equal((await state()).round, '2');
    done('spending all CP with only exhausted units promotes the only remaining order');
    await deploy('Heavy Brute', 'D7');
    await preview(6, 'D1');
    // D1 is both ready and eligible for Protect. Selecting it must remain free.
    await pick('E1');
    await preview(6, 'E1');
    assert.match(await order('ability').innerText(), /protect.*D1/i);
    await pick('D1');
    await preview(6, 'D1');
    await step(() => pick('D4'), 2);
    await act('guard');
    await pass();
    await pass();
    await pass();
    await at(12, 'turn', 'B');
    await step(() => pick('D6'), 2);
    await act('guard');
    await preview(15, 'D4');
    await ready('D4', 'E1');
    await view('attack-options', true);
    assert.match(await instruction(), /attack/i);
    assert.match(await instruction(), /mark/i);
    // Targeting stays on the board. Only an explicit order spends AP.
    const target = async () => {
      await pick('D6');
      await at(15, 'turn', 'A');
      await focused('D6');
      assert.match(await instruction(), /Heavy Brute|D6/i);
      assert.match(await order('attack').innerText(), /attack.*1\s*(?:damage|dmg)/is);
      assert.match(await order('ability').innerText(), /mark/i);
      assert.match(await $('[data-do=next-unit]').innerText(), /back to unit/i);
      assert.match(await tile('D6').getAttribute('aria-label'), /6 HP/);
    };
    await target();
    await view('target', true);
    await click('inspect');
    assert.match(await $('#panel[open]').innerText(), /Heavy Brute/i);
    await click('close');
    await focused('D6');
    await at(15, 'turn', 'A');
    await click('next-unit');
    await preview(15, 'D4');
    if (!touch) {
      await target();
      await page.keyboard.press('Escape');
      await preview(15, 'D4');
    }
    await target();
    await step(() => hit(order('attack')), 2);
    await at(17, 'reaction', 'B');
    await ready();
    // Recon is already dealing the minimum. Spending Cover would still cost 1 HP.
    assert.match(await instruction(), /1 damage either way.*decline/i);
    assert.match(await order('react').innerText(), /1 CP.*1 DMG/is);
    assert.match(await order('decline').innerText(), /1 DMG/i);
    assert.equal(await order('react').evaluate((b) => b.classList.contains('primary')), false);
    assert.equal(await order('decline').evaluate((b) => b.classList.contains('primary')), true);
    if (!touch) {
      await page.keyboard.press('o');
      assert.equal(await order('decline').evaluate((b) => document.activeElement === b), true);
      await at(17, 'reaction', 'B');
    }
    await view('reaction', true);
    await hit($('.handcard[aria-label^="Cover Protocol "]').first());
    await inspectSelection(
      17,
      'reaction',
      null,
      /Cover Protocol/i,
      /defen|react/i,
      'reaction-card',
      'B',
    );
    assert.equal(await order('react').isVisible(), true);
    await act('decline');
    await at(18, 'activation', 'A');
    assert.match(await instruction(), /1 AP/i);
    assert.match(await tile('D6').getAttribute('aria-label'), /5 HP/);
    assert.equal(await $('.tile[data-legal=attack]').count(), 0);
    done('canceling a target costs nothing, confirmed attack resolves once after the reaction');
  } catch (error) {
    console.error(screen, await state(), await instruction(), await $('#orders').innerText());
    await screenshot('failure');
    throw error;
  } finally {
    await page.close();
  }
}

(async () => {
  const browser = await chromium.launch({
    args: ['--enable-unsafe-swiftshader', '--use-gl=angle', '--use-angle=swiftshader'],
  });
  report.chromium = browser.version();
  try {
    await test(browser, true);
    await test(browser, false);
    assert.deepEqual(report.errors, []);
    assert.deepEqual(report.network, []);
    assert.deepEqual(
      report.views.filter((v) => v.issues.length),
      [],
    );
    assert.equal(digest(), report.sha256, 'Rebuild during test, rerun against the updated file');
    report.completed = true;
    console.log(
      'Verified',
      report.handoffs,
      'handoffs and',
      report.views.length,
      'guidance layouts',
    );
  } catch (error) {
    report.failure = String(error);
    throw error;
  } finally {
    await browser.close();
    fs.writeFileSync(path.join(output, 'receipt.json'), JSON.stringify(report, null, 2) + '\n');
  }
})().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
