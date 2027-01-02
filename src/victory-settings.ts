import { required } from './required';
import type { Observation, Pack } from './types';
import {
  turnNames,
  type TurnMode,
  hasDeployed,
  victoryBase,
  victoryOptions,
  type VictoryOptions,
} from './victory';
import { dialog, esc, icon } from './ui';
import { eliminationCopy, eliminationLimit, relayRule } from './victory-copy';
import { secondSeat, trialCopy } from './trial-copy';
import './victory.css';

const turnText: Record<TurnMode, string> = {
  classic:
    'Play a card or command one ready unit. Deploying ends your turn. Two consecutive passes end the round.',
  reinforce:
    'Deploy, then command one ready unit if you have one. Otherwise the opponent goes next. Two consecutive passes end the round.',
  full: 'Play cards and command each ready unit in any order. Choose End turn to hand over. Each side gets one turn per round, in the same order.',
};

export function readTurns(form: HTMLFormElement): TurnMode {
  const turns = new FormData(form).get('turns');
  return turns === 'full' || turns === 'reinforce' ? turns : 'classic';
}

export function readTrial(form: HTMLFormElement) {
  return new FormData(form).has('balance');
}

export function victorySettings() {
  return `<fieldset class="turn-rules">
    <legend>Turn order</legend>
    <select name="turns" aria-label="Turn order" aria-describedby="turns-help">
      ${Object.entries(turnNames)
        .map(([mode, label]) => `<option value="${mode}">${esc(label)}</option>`)
        .join('')}
    </select><p id="turns-help" aria-live="polite"></p>
    <section class="trial-option" hidden>
      <label><input type="checkbox" name="balance" aria-describedby="trial-help" disabled> Balance trial</label>
      <p id="trial-help" aria-live="polite"></p>
    </section>
  </fieldset>
  <fieldset class="win-rules">
    <legend>Victory rules</legend>
    <div>
      <label>Win condition<select name="victory">
        <option value="vp">Victory points</option><option value="elimination">Elimination</option>
      </select></label>
      <label>Target VP<input type="number" name="goal" required min="1" max="30" inputmode="numeric"></label>
      <label>Round cap<input type="number" name="rounds" required min="1" max="20" inputmode="numeric"></label>
      <button type="button" data-defaults>${icon('reset')} Defaults</button>
    </div>
    <p aria-live="polite"></p>
  </fieldset>`;
}

export function bindVictory(form: HTMLFormElement, pack: Pack, initial = pack, first = 'A') {
  const field = form.querySelector<HTMLFieldSetElement>('.win-rules')!;
  field.hidden = field.disabled = pack.id.startsWith('custom.');
  const timing = form.querySelector<HTMLFieldSetElement>('.turn-rules')!;
  timing.hidden = timing.disabled = field.hidden;
  if (field.hidden) return;
  const turns = timing.querySelector('select')!;
  turns.value = initial.rules.turns ?? 'classic';
  turns.onchange = explain;
  const defaults = victoryBase(pack);
  const box = timing.querySelector<HTMLInputElement>('[name=balance]')!;
  const option = timing.querySelector<HTMLElement>('.trial-option')!;
  const armor = form.querySelector<HTMLSelectElement>('[name=armor]');
  const initiative = form.querySelector<HTMLSelectElement>('[name=initiative]');
  box.checked = !!initial.rules.balance;
  box.onchange = explain;
  if (armor) armor.onchange = explain;
  if (initiative) initiative.onchange = explain;
  const mode = field.querySelector('select')!;
  const goal = field.querySelector<HTMLInputElement>('[name=goal]')!;
  const rounds = field.querySelector<HTMLInputElement>('[name=rounds]')!;
  function explain() {
    const order = readTurns(form);
    const eligible = order === 'full' && defaults.rules.id === 'command.duel';
    const facing = armor ? armor.value === 'facing' : !!initial.rules.facing;
    option.hidden = !eligible;
    box.disabled = !eligible || facing;
    if (box.disabled) box.checked = false;
    const testing = readTrial(form);
    const warning = testing
      ? ''
      : order === 'full'
        ? ' Experimental. Going first can give a large advantage, especially on Windward Span.'
        : order === 'reinforce'
          ? ' Experimental.'
          : '';
    timing.querySelector('p')!.textContent =
      turnText[order] + ' New pieces act next round.' + warning;
    const elimination = mode.value === 'elimination';
    option.querySelector('p')!.textContent = facing
      ? 'The balance trial needs standard armor.'
      : trialCopy(pack, elimination, initiative?.value ?? first) +
        ' Tactical AI anticipates next round’s threats.' +
        (elimination && pack.id === 'command.cloudbreak'
          ? ' Windward still favors the first player in bot tests.'
          : '');
    goal.parentElement!.hidden = goal.disabled = elimination;
    const note = field.querySelector('p')!;
    note.textContent = elimination
      ? eliminationCopy(order === 'full') + ' ' + eliminationLimit + ' ' + relayRule
      : 'Each held site scores 1 VP at round end. Reach the target or lead at the round cap. Ties draw.';
    if (!elimination && rounds.valueAsNumber === 1)
      note.textContent +=
        ' One round usually ends in a draw. New units need another round to move.';
  }
  rounds.oninput = explain;
  const lengths = { vp: defaults.rules.rounds, elimination: 20 };
  let previous: VictoryOptions['mode'];
  function set(content: Pack) {
    const settings = victoryOptions(content);
    mode.value = previous = settings.mode;
    lengths.vp = defaults.rules.rounds;
    lengths.elimination = 20;
    goal.defaultValue = String(settings.goal);
    goal.valueAsNumber = settings.goal;
    rounds.valueAsNumber = settings.rounds;
    explain();
  }
  mode.onchange = () => {
    if (rounds.validity.valid) lengths[previous] = rounds.valueAsNumber;
    previous = mode.value === 'vp' ? 'vp' : 'elimination';
    rounds.valueAsNumber = lengths[previous];
    explain();
  };
  field.querySelector('button')!.onclick = () => set(defaults);
  set(initial);
}

export function readVictory(form: HTMLFormElement): VictoryOptions {
  const data = new FormData(form);
  const mode = data.get('victory') === 'elimination' ? 'elimination' : 'vp';
  const goal = form.querySelector<HTMLInputElement>('[name=goal]')!;
  const vp = goal.valueAsNumber;
  return {
    mode,
    goal: Number.isInteger(vp) && vp >= 1 && vp <= 30 ? vp : Number(goal.defaultValue),
    rounds: Number(data.get('rounds')),
  };
}

export function forces(v: Observation, seat: string) {
  const army = v.pieces.filter((piece) => piece.owner === seat);
  return { count: army.length, hp: army.reduce((sum, p) => sum + p.hp, 0) };
}

export function eliminationStatus(pack: Pack, v: Observation) {
  if (!['A', 'B'].every((seat) => hasDeployed(pack, v, seat)))
    return 'Elimination starts once both sides deploy.';
  const empty = ['A', 'B'].find((seat) => !forces(v, seat).count);
  if (!empty) return 'Clear the enemy force by round end.';
  if (v.self === empty && v.legal.some((order) => order.kind === 'deploy'))
    return 'Deploy now. Ending the round empty can cost you the match.';
  if (pack.rules.turns === 'full')
    return 'Seat ' + empty + ' has no pieces in play. Reinforcements are checked at round end.';
  return 'Seat ' + empty + ' has no pieces in play. Two passes check for reinforcements.';
}

export function showVictory(pack: Pack, v: Observation) {
  const { elimination, goal, rounds } = pack.rules;
  const turns = pack.rules.turns ?? 'classic';
  dialog(
    elimination ? 'Elimination' : 'Victory points',
    `<section class="victory-info">
    <small>Round ${v.round} of ${rounds}</small>
    ${
      elimination
        ? `<h2>${eliminationStatus(pack, v)}</h2>
      <p>${eliminationCopy(turns === 'full')}</p><p>${eliminationLimit}</p><p>${relayRule}</p>`
        : `<h2>First to ${goal} VP</h2>
      <p>Hold a gold site with a mobile piece at round end to earn 1 VP.</p>
      <p>The higher score wins when either side reaches ${goal} VP or round ${rounds} ends. Equal scores draw.</p>`
    }
    <h2>${esc(turnNames[turns])}</h2><p>${turnText[turns]} New pieces act next round.</p>
    ${
      pack.rules.balance
        ? `<h2>Balance trial</h2><p>${trialCopy(pack, !!elimination, v.first)}</p>
      ${elimination ? '<p>Seat ' + secondSeat(v.first) + ' · Auto Guard ' + (v.autoGuardUsed ? 'spent' : 'ready') + '</p>' : ''}
      <p>Tactical AI anticipates next round’s threats. After the match, swap sides to try the same deal.</p>`
        : ''
    }
    <div>${['A', 'B']
      .map((seat) => {
        const army = forces(v, seat);
        return `<b class="${seat}">Seat ${seat} · ${elimination ? army.count + ' in play · ' + army.hp + ' HP' : required(v.players[seat], 'seat').vp + ' VP'}</b>`;
      })
      .join('')}</div>
  </section>`,
  );
}
