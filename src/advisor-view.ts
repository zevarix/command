import { cardById } from './rules/cards';
import { advise, type Advice } from './advisor';
import { coordinate } from './debrief';
import type { Observation, Pack } from './types';
import { $, close, dialog, esc, icon } from './ui';
import './advisor.css';

const preference = 'command.advisor.alerts';
let alerts = true;
try {
  alerts = localStorage.getItem(preference) !== 'off';
} catch {
  /* Local play can work without storage. */
}

function headline(a: Advice, full: boolean) {
  if (a.budget.excess && a.playable.length)
    return a.budget.last ? a.budget.cp + ' CP left' : a.budget.excess + ' over bank';
  if (a.routes.length) return 'Open site';
  if (a.exposed.length) return 'At risk';
  if (a.ready.length) return a.ready.length + ' ready';
  if (a.playable.length && (full || a.closes)) return 'Card ready';
  return '';
}

function review(
  pack: Pack,
  v: Observation,
  a: Advice,
  pass: HTMLButtonElement,
  refresh: () => void,
) {
  const { budget: b, playable, ready, closes, exposed, routes } = a;
  const full = pack.rules.turns === 'full';
  const label = (cell: number) => coordinate(pack.map, cell);
  const action = full ? 'End turn' : v.followUp ? 'Skip order' : closes ? 'End round' : 'Pass';
  const timing = v.followUp
    ? 'Skip your follow-up order and hand control to the opponent.'
    : closes
      ? 'This ends the round immediately.'
      : full
        ? 'The opponent acts next. Only reactions are available to you until round end.'
        : 'The opponent can pass to close the round or act and return control to you.';
  const spending = playable.length
    ? playable.length +
      ' playable card' +
      (playable.length === 1 ? '' : 's') +
      ' · ' +
      Math.min(...playable.map((id) => cardById(pack.cards, id).cost)) +
      ' CP minimum'
    : v.followUp
      ? 'Cards unavailable during a follow-up order.'
      : !v.hand.length
        ? 'Your hand is empty.'
        : a.covers.length === v.hand.length
          ? 'Only reaction cards in hand.'
          : 'No card has an affordable legal target.';
  const danger = exposed.map(
    ({ cell, attacker }) =>
      label(cell) + ' could take fire from the unit at ' + label(attacker.cell) + '.',
  );
  const openings = routes.map(
    ({ cell, unit }) => 'Reach ' + label(cell) + ' from ' + label(unit.cell) + '.',
  );
  dialog(
    'Tactical advisor',
    `<section class="advisor-report">
    <small>Seat ${esc(v.self)} · Round ${v.round} · ${action}</small>
    <p>${timing}</p>
    <div class="advisor-budget">
      <div><small>Now</small><b>${b.cp} CP</b></div>
      <div><small>Bank limit</small><b>${b.limit} CP</b></div>
      <div><small>${b.last ? 'Unused' : 'Over limit'}</small><b>${b.excess} CP</b></div>
    </div>
    <p>${
      b.last
        ? 'Final round. No CP carry over.'
        : 'If this budget holds to round end, ' + b.saved + ' CP can carry into the next round.'
    }</p>
    <h3>${icon('deck')} ${spending}</h3>
    ${a.reserve ? '<p>You can reserve CP for a defensive reaction.</p>' : ''}
    <h3>${icon('move')} ${ready.length ? ready.length + ' ready · ' + ready.map((p) => label(p.cell)).join(', ') : 'No ready units'}</h3>
    ${ready.length ? '<p>' + (full ? 'You can still order each ready unit.' : 'You can still order one ready unit.') + ' Unit actions use AP. Moving and firing cost no CP.</p>' : ''}
    ${danger.length ? '<h3>' + icon('shield') + ' Exposed sites</h3><p>' + danger.join(' ') + '</p>' : ''}
    ${openings.length ? '<h3>' + icon('flag') + ' Open ' + (pack.rules.elimination ? 'relay' : 'sites') + '</h3><p>' + openings.join(' ') + ' Check what you leave behind.</p>' : ''}
    <label><input type="checkbox" id="advisor-alerts"${alerts ? ' checked' : ''}> Show tactical reminders by my CP</label>
    <footer><button id="advisor-back" class="primary">${icon('left')} Back to orders</button>
      <button id="advisor-proceed">${action} ${icon('pass')}</button></footer>
  </section>`,
  );
  $('advisor-alerts').onchange = (e) => {
    alerts = (e.target as HTMLInputElement).checked;
    try {
      localStorage.setItem(preference, alerts ? 'on' : 'off');
    } catch {
      /* Keep the in-memory setting. */
    }
    refresh();
  };
  $('advisor-back').onclick = close;
  $('advisor-proceed').onclick = () => {
    close();
    if (pass.isConnected && $('game').dataset['revision'] === String(v.revision)) pass.click();
  };
  $('advisor-back').focus({ preventScroll: true });
}

/** Never intercept the real pass order. Open the review only on request. */
export function mountAdvisor(pack: Pack, v: Observation) {
  const panel = $('power');
  panel.querySelector('#advisor')?.remove();
  const pass = $('orders').querySelector<HTMLButtonElement>('[data-kind=pass]');
  if (!pass) return;
  const advice = advise(pack, v);
  if (!advice) return;
  const button = document.createElement('button');
  button.id = 'advisor';
  button.type = 'button';
  button.setAttribute('aria-haspopup', 'dialog');
  const update = () => {
    const cue = alerts && headline(advice, pack.rules.turns === 'full');
    const title = 'Tactical advisor' + (cue ? ' · ' + cue : '');
    button.dataset['alert'] = String(!!cue);
    button.title = title;
    button.setAttribute('aria-label', title);
    button.innerHTML =
      icon(cue ? 'flag' : 'info') + '<span>' + (cue || 'Advisor') + '</span>' + icon('right');
  };
  update();
  button.onclick = () => review(pack, v, advice, pass, update);
  panel.insertBefore(button, panel.lastElementChild);
}
