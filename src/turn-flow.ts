import { required } from './required';
import { $, esc, icon } from './ui';
import type { Observation, Event, Seat } from './types';
import type { Modes } from './autosave';
import type { Match } from './replay';
import './turn-flow.css';

interface Situation {
  planned?: number | undefined;
  turns?: 'full' | 'reinforce' | undefined;
  elimination?: boolean | undefined;
  modes: Modes;
  hidden: boolean;
  practice: boolean;
  replay: boolean;
  previewAP?: number | undefined;
  card?: boolean;
  deploy?: boolean;
  playable?: boolean;
  game?: Match;
  facing?: boolean;
  last?: Event[];
}
// Preserve the reason for the last handoff after a quick AI reply and on
// reload. Use public frames only. A defender's reaction is part of the
// attacker's turn, so follow the active seat rather than the decision seat.
function handoff(game: Match, seat: Seat) {
  for (let i = game.length; i > 0; i--) {
    const events = game.events(i, i - 1);
    if (events.some((e) => e.kind === 'round')) return '';
    if (game.at(i - 1, 'spectator').active !== seat) continue;
    switch (events[0]?.kind) {
      case 'deploy':
        return 'You deployed';
      case 'tactic':
        return 'You played a card';
      case 'pass':
        return game.at(i - 1, 'spectator').followUp ? 'You skipped' : 'You passed';
      case 'face':
        return 'You turned';
      case 'finish':
        return 'You finished';
      default:
        return 'You spent your AP';
    }
  }
  return '';
}
export function turnFlow(v: Observation, s: Situation) {
  const bar = $('turn-flow'),
    unit = v.activation;
  const full = s.turns === 'full';
  const ready = v.legal.filter((a) => a.kind === 'activate').length;
  const human = (seat: Seat) => s.modes[seat] === 'human';
  const duo = human('A') === human('B');
  const me = human(v.decision);
  const who = (seat: Seat) => (duo ? 'Player ' + seat : human(seat) ? 'You' : 'Enemy');
  const other = (seat: Seat) => who(seat === 'A' ? 'B' : 'A');
  const owner = who(v.decision);
  const events = s.last ?? [];
  const has = (kind: string) => events.some((e) => e.kind === kind);
  const turn = duo ? owner + ' turn' : me ? 'Your turn' : 'Enemy turn';
  let phase = 'choose',
    now = turn,
    why = '',
    next = '',
    symbol = 'play',
    count = 0;
  if (s.hidden) {
    phase = 'handoff';
    now = 'Private hand';
    why = 'Pass to ' + owner;
  } else if (s.practice) {
    phase = 'practice';
    now = 'Practice';
    why = 'Your match is paused';
  } else if (s.replay) {
    phase = 'replay';
    now = 'Replay';
    why = 'Decision ' + v.revision;
  } else if (v.outcome) {
    phase = 'finished';
    now = 'Match complete';
  } else if (v.pending) {
    phase = 'reaction';
    now = duo ? owner + ' reacts' : me ? 'Your reaction' : 'Enemy reaction';
    symbol = 'shield';
    why = 'Attack paused';
    next = unit?.ap
      ? who(v.active) + ' · ' + unit.ap + ' AP left'
      : s.facing
        ? who(v.active) + ' · Face next'
        : 'Last shot';
  } else if (unit) {
    phase = me ? 'unit' : 'bot';
    const face = s.facing && unit.ap === 0;
    now = face ? owner + ' · Face' : turn;
    symbol = face ? 'aim' : 'bolt';
    count = unit.ap;
    why = face ? 'Choose direction · Free' : unit.ap + ' AP left';
    next =
      s.facing && !face
        ? 'Face unit'
        : full
          ? me
            ? 'Keep control'
            : 'More orders'
          : other(v.decision) + ' turn';
    if (next === 'You turn') next = 'Your turn';
  } else {
    if (!me) phase = 'bot';
    const last = other(v.decision);
    const did = has('round')
      ? 'New round · ' + owner + ' first'
      : has('deploy')
        ? last + ' deployed'
        : has('tactic')
          ? last + ' played a card'
          : has('pass')
            ? last + (s.game?.at(v.revision - 1, 'spectator').followUp ? ' skipped' : ' passed')
            : has('face')
              ? last + ' turned'
              : has('finish')
                ? last + ' finished'
                : events.length
                  ? last + ' spent last AP'
                  : '';
    const endRound = s.elimination ? 'End round' : 'End round to score';
    const passOnly = me && v.legal.length === 1 && v.legal[0]?.kind === 'pass';
    const prior =
      !full && !v.followUp && me && !duo && s.game && !has('round')
        ? handoff(s.game, v.decision)
        : '';
    why = did || 'Choose an order';
    if (full) {
      why = !me
        ? 'Full Command'
        : s.playable
          ? s.deploy
            ? 'Deploy · Keep turn'
            : 'Play · Keep turn'
          : passOnly
            ? 'No orders left'
            : ready + ' ready · ' + required(v.players[v.decision], 'active seat').cp + ' CP';
      next = !me
        ? 'Issuing orders'
        : passOnly
          ? v.passes
            ? 'End turn · Score'
            : 'End turn'
          : s.playable
            ? 'More orders'
            : 'Full Command';
      if (passOnly && v.passes && s.elimination) next = 'End turn · Check';
    } else if (v.followUp) {
      why = 'Reinforced';
      next = 'Order 1 ready unit';
    } else if (passOnly) next = v.passes ? endRound : 'Only pass left';
    else if (!me) next = 'Choosing an order';
    else if (s.playable && s.deploy && s.turns === 'reinforce' && ready) {
      why = 'Deploy · Keep turn';
      next = 'Order 1 ready unit';
    } else if (s.playable) {
      why = s.deploy ? 'Deploying ends your turn' : 'Play 1 card';
      if (s.deploy) symbol = 'deploy';
      next = other(v.decision) + ' turn';
    } else if (s.card) next = 'Choose another order';
    else if (v.passes) next = endRound;
    else if (prior && did) {
      why = prior;
      next = did;
    } else if (s.previewAP) next = '1 unit · ' + s.previewAP + ' AP';
    else next = '1 card or pass';
  }
  if (s.planned !== undefined) {
    phase = 'planning';
    symbol = 'plan';
    now = 'Planning';
    why = s.planned ? s.planned + ' queued' : 'Choose orders';
    next = unit ? unit.ap + ' AP · Preview' : s.planned ? 'Review to commit' : 'Preview only';
  }
  bar.dataset['phase'] = phase;
  bar.hidden = ['replay', 'finished', 'practice', 'handoff'].includes(phase);
  bar.className = v.decision + (symbol === 'deploy' ? ' deploying' : '');
  const dots = count
    ? '<i aria-hidden="true">' +
      Array.from({ length: Math.min(count, 2) }, () => '<em></em>').join('') +
      '</i>'
    : '';
  const view = `<b>${icon(symbol)}${esc(now)}</b><span>${dots}${esc(why)}</span>${next ? icon('right') + '<strong>' + esc(next) + '</strong>' : ''}`;
  if (view !== bar.dataset['content']) {
    bar.innerHTML = view;
    bar.dataset['content'] = view;
  }
}
