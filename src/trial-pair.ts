import { required } from './required';
import type { Modes } from './autosave';
import { opponentNames } from './opponents';
import type { Match } from './replay';
import { $, dialog, esc, icon } from './ui';

export function pairTrial(game: Match, modes: Modes, start: (next: Modes) => void) {
  const pack = game.contentPack();
  if (!game.result || !pack.rules.balance) return;
  const { first, seats } = game.exportPrivate().setup;
  const next = { A: required(modes['B'], 'mode B'), B: required(modes['A'], 'mode A') };
  const names = { human: 'Human', ...opponentNames };
  const question = (key: string, label: string) => `<label>${label}<select name="${key}">
    <option value="">Skip</option><option value="yes">Yes</option><option value="sometimes">Sometimes</option><option value="no">No</option>
  </select></label>`;
  dialog(
    'Swap sides',
    `<section class="trial-pair">
    <small>Balance trial · Same deal</small>
    <p>Seat ${esc(first)} still opens. Keep the same shuffle, decks and rules. This match goes to the save shelf.</p>
    <p>${next.A === 'human' && next.B === 'human' ? 'Exchange seats before revealing the first hand.' : 'Next game · Seat A · ' + names[next.A] + ' / Seat B · ' + names[next.B]}</p>
    <form id="pair-feedback">
      <h2>How did this match feel?</h2>
      ${question('combos', 'Could you set up combos?')}
      ${question('counterplay', 'Could you respond to threats?')}
      <button type="button" id="save-feedback">${icon('save')} Download notes</button>
      <p>Optional. Saves your answers and match summary to this device. Nothing is sent. Download before swapping sides.</p>
    </form>
    <button type="button" class="primary" id="swap-sides">Start with sides swapped</button>
    <p role="alert"></p></section>`,
  );
  $('save-feedback').onclick = () => {
    const data = new FormData($('pair-feedback') as HTMLFormElement);
    const report = {
      rules: pack.rules.id,
      map: pack.map.id,
      first,
      controllers: modes,
      decks: seats.map((s) => s.deck),
      winner: game.result!.winner ?? 'draw',
      rounds: game.view().round,
      combos: data.get('combos'),
      counterplay: data.get('counterplay'),
    };
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }),
    );
    const a = document.createElement('a');
    a.href = url;
    a.download = 'Command-trial-' + game.id + '.json';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  };
  $('swap-sides').onclick = () => {
    try {
      start(next);
    } catch (error) {
      document.querySelector<HTMLElement>('.trial-pair [role=alert]')!.textContent = (
        error as Error
      ).message;
    }
  };
}
