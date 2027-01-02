import type { Mode, Modes } from './autosave';
import { adaptiveStep, isOpponent, opponentNames, playStyle, type Difficulty } from './opponents';
import type { Observation, Pack, Seat } from './types';
import './opponents.css';

export const playerOptions: Record<string, string> = {
  human: 'Human',
  ...Object.fromEntries(Object.entries(opponentNames).map(([key, name]) => [key, 'AI · ' + name])),
};

export function aiLabel(mode: Mode, pack: Pack, view: Observation, seat: Seat) {
  if (mode === 'adaptive') return 'Auto · ' + opponentNames[adaptiveStep(pack, view, seat).level];
  return playerOptions[mode];
}

// Attach to the existing selectors. Changes affect the next game until a
// player explicitly applies the new policy to an existing computer seat.
export function bindOpponents(
  form: HTMLFormElement,
  pack: Pack,
  view: Observation,
  modes: Modes,
  apply?: (seat: Seat, mode: Difficulty) => void,
) {
  for (const seat of ['A', 'B']) {
    const select = form.querySelector<HTMLSelectElement>('[name=seat' + seat + ']')!;
    const wrap = document.createElement('section');
    wrap.id = 'opponent-' + seat;
    wrap.className = 'ai-style';
    wrap.setAttribute('aria-live', 'polite');
    select.setAttribute('aria-describedby', wrap.id);
    select.closest('.menurow')!.after(wrap);
    function explain() {
      const current = modes[seat],
        next = select.value;
      wrap.hidden = !isOpponent(next) && current !== 'adaptive';
      wrap.replaceChildren();
      if (current === 'adaptive' && !view.outcome) {
        const now = adaptiveStep(pack, view, seat),
          level = document.createElement('strong');
        level.textContent = 'Seat ' + seat + ' now · ' + opponentNames[now.level] + ' · ' + now.why;
        wrap.append(level);
      }
      if (!isOpponent(next)) return;
      const help = document.createElement('span');
      help.textContent = opponentNames[next] + ' · ' + playStyle[next];
      wrap.append(help);
      if (!apply || view.outcome || current === next || !isOpponent(current)) return;
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = 'Use ' + opponentNames[next] + ' in this match';
      button.onclick = () => {
        try {
          apply(seat, next);
          modes = { ...modes, [seat]: next };
          explain();
          select.focus();
        } catch (err) {
          help.textContent = (err as Error).message;
        }
      };
      wrap.append(button);
    }
    select.addEventListener('change', explain);
    explain();
  }
}
