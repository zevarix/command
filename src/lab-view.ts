import { required } from './required';
import {
  gamesPerSeed,
  maxSeeds,
  simulate,
  summarize,
  type LabGame,
  type LabOptions,
  type LabReport,
} from './lab';
import { opponentNames, type Difficulty } from './opponents';
import { foundations } from './pack';
import { turnNames, type TurnMode } from './victory';
import { trialCopy } from './trial-copy';
import type { Pack } from './types';
import { $, dialog, esc, icon } from './ui';
import './lab.css';

function list(items: Record<string, string>, selected: string) {
  return Object.entries(items)
    .map(
      ([id, label]) =>
        `<option value="${esc(id)}"${selected === id ? ' selected' : ''}>${esc(label)}</option>`,
    )
    .join('');
}

function result(pack: Pack, games: LabGame[]) {
  if (!games.length) return '';
  const s = summarize(games);
  const pct = (count: number) => (100 * count) / games.length + '%';
  const names = (pack.presentation ?? foundations).factions;
  return `<div class="lab-heading"><strong>${(100 * s.firstShare!).toFixed(1)}%</strong><span>First player share<br>${games.length} games · ${s.meanRounds!.toFixed(1)} rounds on average</span></div>
    <div class="lab-bar" aria-hidden="true"><i style="width:${pct(s.first)}"></i><i style="width:${pct(s.draws)}"></i><i style="width:${pct(s.second)}"></i></div>
    <div class="lab-legend"><b>First ${s.first}</b><span>Draws ${s.draws}</span><b>Second ${s.second}</b></div>
    <div class="lab-stats"><div><small>Seat wins</small><span>A <b>${s.wins.A}</b></span><span>B <b>${s.wins.B}</b></span></div>
      <div><small>Faction wins</small>${Object.entries(s.factions)
        .map(([id, n]) => `<span>${esc(names[id])} <b>${n}</b></span>`)
        .join('')}</div></div>
    <p>Each draw counts as half a win for first player share. Small samples can swing widely.</p>`;
}

function download(report: LabReport) {
  const url = URL.createObjectURL(
    new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
  );
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Command-Lab-' + report.options.seed + '.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export function openLab(back: () => void, packs: Map<string, Pack>, initial: string) {
  const labels = Object.fromEntries(
    Array.from(packs, ([key, p]) => [
      key,
      (p.presentation ?? foundations).mapName +
        (key === 'draft' ? ' · Draft' : key === 'current' ? ' · Playing' : ''),
    ]),
  );
  dialog(
    'Balance Laboratory',
    `<form id="lab">
    <div class="lab-top"><small>Local simulations</small><button type="button" id="lab-back">${icon('left')} Game menu</button></div>
    <fieldset id="lab-options">
      <label class="lab-map">Battlefield<select name="pack">${list(labels, initial)}</select></label>
      ${['A', 'B'].map((id) => `<label>Deck ${id}<select name="deck${id}"></select></label>`).join('')}
      ${['A', 'B'].map((id) => `<label>Seat ${id}<select name="ai${id}">${list(opponentNames, 'standard')}</select></label>`).join('')}
      <label>Turn order<select name="turns">${list(turnNames, 'full')}</select></label>
      <label>Win condition<select name="victory"><option value="vp">Victory points</option><option value="elimination">Elimination</option></select></label>
      <label>Round cap<input type="number" name="rounds" required min="1" max="20"></label>
      <label id="lab-goal">Target VP<input type="number" name="goal" required min="1" max="30"></label>
      <label>Armor<select name="armor"><option value="standard">Standard</option><option value="facing">Directional</option></select></label>
      <label class="lab-check"><input type="checkbox" name="trial"> Balance trial</label>
      <p id="lab-rules" class="lab-map"></p>
      <label>First seed<input type="number" name="seed" min="0" max="4294967295" value="275" required></label>
      <label>Shuffles · 1 to ${maxSeeds}<input type="number" name="count" min="1" max="${maxSeeds}" value="4" required></label>
    </fieldset>
    <p id="lab-pairing"></p>
    <div class="lab-actions">
      <button type="submit" id="lab-run" class="primary"></button>
      <button type="button" id="lab-stop" hidden>Cancel run</button>
      <button type="button" id="lab-export" hidden>${icon('save')} Export JSON</button>
    </div>
    <progress id="lab-progress" aria-label="Games finished" value="0" max="1" hidden></progress>
    <p id="lab-status" role="status"></p>
    <section id="lab-results" aria-label="Matchup results"></section>
  </form>`,
  );
  const form = $('lab') as HTMLFormElement;
  const field = $('lab-options') as HTMLFieldSetElement;
  const run = $('lab-run') as HTMLButtonElement;
  const stop = $('lab-stop'),
    save = $('lab-export');
  const status = $('lab-status'),
    results = $('lab-results');
  const progress = $('lab-progress') as HTMLProgressElement;
  const input = (key: string) => form.elements.namedItem(key) as HTMLInputElement;
  const select = (key: string) => form.elements.namedItem(key) as HTMLSelectElement;
  const content = () => packs.get(select('pack').value)!;
  const decks = (): [string, string] => [select('deckA').value, select('deckB').value];
  const elimination = () => select('victory').value === 'elimination';
  const trial = input('trial');
  const cap = () => (input('rounds').valueAsNumber = elimination() ? 20 : content().rules.rounds);
  function updatePack() {
    const pack = content(),
      factions = (pack.presentation ?? foundations).factions;
    const ids = Object.keys(pack.decks),
      items = Object.fromEntries(ids.map((id) => [id, factions[id] ?? id]));
    select('deckA').innerHTML = list(items, required(ids[0], 'first deck'));
    select('deckB').innerHTML = list(items, required(ids[1], 'second deck'));
    input('goal').valueAsNumber = pack.rules.goal;
    cap();
  }
  function update() {
    const pack = content();
    const paired = gamesPerSeed(decks());
    const count = input('count').valueAsNumber;
    // WebKit cancels a click if the number input's blur replaces the text
    // under the pointer between mousedown and mouseup.
    const label =
      Number.isInteger(count) && count > 0 && count <= maxSeeds
        ? 'Run ' + paired * count + ' games'
        : 'Run games';
    if (run.textContent !== label) run.textContent = label;
    $('lab-goal').hidden = input('goal').disabled = elimination();
    trial.disabled =
      pack.id.startsWith('custom.') ||
      select('turns').value !== 'full' ||
      select('armor').value !== 'standard';
    if (trial.disabled) trial.checked = false;
    $('lab-rules').textContent = trial.checked
      ? trialCopy(pack, elimination()) + ' Tactical uses the trial forecast.'
      : trial.disabled
        ? 'Trials need a bundled battlefield, Full Command and standard armor.'
        : '';
    $('lab-pairing').textContent =
      'Both seats open on each consecutive seed. ' +
      (paired === 4
        ? 'Then decks swap and both start again. Opponents stay in their seats.'
        : 'Identical decks need just two games per shuffle.');
    save.hidden = progress.hidden = results.hidden = true;
    save.onclick = null;
    status.textContent = '';
  }
  updatePack();
  update();
  field.onchange = (e) => {
    if (e.target === select('pack')) updatePack();
    if (e.target === select('victory')) cap();
    update();
  };
  field.oninput = update;
  let frame = 0;
  function finish(message: string) {
    cancelAnimationFrame(frame);
    field.disabled = run.hidden = false;
    stop.hidden = true;
    status.textContent = message;
  }
  stop.onclick = () => {
    finish('Run cancelled. Partial results discarded.');
    results.hidden = progress.hidden = true;
    run.focus();
  };
  $('lab-back').onclick = () => {
    cancelAnimationFrame(frame);
    back();
  };
  form.onsubmit = (e) => {
    e.preventDefault();
    if (field.disabled) return;
    const pack = content();
    const o: LabOptions = {
      decks: decks(),
      bots: [select('aiA').value as Difficulty, select('aiB').value as Difficulty],
      seed: input('seed').valueAsNumber,
      count: input('count').valueAsNumber,
      turns: select('turns').value as TurnMode,
      armor: select('armor').value === 'facing' ? 'facing' : 'standard',
      trial: trial.checked,
      mode: elimination() ? 'elimination' : 'vp',
      rounds: input('rounds').valueAsNumber,
      goal: elimination() ? pack.rules.goal : input('goal').valueAsNumber,
    };
    const batch = simulate(pack, o);
    const finished: LabGame[] = [];
    progress.max = o.count * gamesPerSeed(o.decks);
    progress.value = 0;
    field.disabled = run.hidden = save.hidden = true;
    stop.hidden = progress.hidden = results.hidden = false;
    status.textContent = 'Running locally…';
    results.textContent = '';
    stop.focus();
    function step() {
      if (!form.isConnected || !$('panel').hasAttribute('open')) return;
      try {
        const before = finished.length,
          deadline = performance.now() + 8;
        do {
          const next = batch.next();
          if (next.done) {
            const report = next.value;
            finish(
              'Complete · ' +
                finished.length +
                ' games. Export includes settings and results.' +
                (report.custom ? ' A copy of the Workshop pack is included.' : ''),
            );
            save.onclick = () => download(report);
            save.hidden = false;
            progress.value = progress.max;
            results.innerHTML = result(pack, finished);
            save.focus({ preventScroll: true });
            results.scrollIntoView({ block: 'nearest' });
            return;
          }
          if (next.value) finished.push(next.value);
        } while (performance.now() < deadline);
        if (finished.length !== before) {
          progress.value = finished.length;
          status.textContent = finished.length + ' of ' + progress.max + ' games · running locally';
          results.innerHTML = result(pack, finished);
        }
        frame = requestAnimationFrame(step);
      } catch (error) {
        finish((error as Error).message);
        results.hidden = progress.hidden = true;
      }
    }
    frame = requestAnimationFrame(step);
  };
}
