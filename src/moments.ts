import { cardById } from './rules/cards';
import { required } from './required';
import { coordinate, debrief, type Debrief } from './debrief';
import { paths } from './geometry';
import type { Match } from './replay';
import { mobile } from './rules/choices';
import type { Observation, Pack, Piece } from './types';

export interface Moment {
  /** The deciding seat can fork here, before committing its order. */
  revision: number;
  round: number;
  seat: 'A' | 'B';
  kind: 'defense' | 'site' | 'attack' | 'deploy' | 'pass' | 'move';
  title: string;
  detail: string;
  cell?: number;
}
interface Candidate {
  moment: Moment;
  weight: number;
}

// Only reach visible on the board counts. A pass with an exhausted army
// reveals nothing about whether the player could have paid for a card.
function openSite(pack: Pack, view: Observation, unit: Piece, sites: number[]) {
  const card = cardById(pack.cards, unit.card);
  if (!sites.length || !unit.ready || !mobile(card)) return;
  const blocked = [...view.blocked, ...view.pieces.map((piece) => piece.cell)];
  const steps = Math.max(1, card.mov - Number(!!unit.slowed));
  const reach = paths(pack.map, blocked, unit.cell, steps, card.effect === 'hover');
  return sites.find((cell) => reach.has(cell));
}

function select(candidates: Candidate[], lastRound: number) {
  candidates.sort((a, b) => b.weight - a.weight || a.moment.revision - b.moment.revision);
  const picks: Moment[] = [];
  // Keep both the opening plan and a later decision in view. Offer each
  // cursor only once, even when a move and shot belong to the same unit.
  function pick(filter: (m: Moment) => boolean) {
    const item = candidates.find(
      ({ moment }) =>
        filter(moment) &&
        !picks.some(
          (m) =>
            m.revision === moment.revision ||
            m.detail === moment.detail ||
            (m.kind === 'deploy' && moment.kind === 'deploy'),
        ),
    );
    if (item) picks.push(item.moment);
  }
  const early = (m: Moment) => m.round <= Math.ceil(lastRound / 2);
  pick(() => true);
  const first = picks[0];
  if (first) pick((m) => early(m) !== early(first));
  for (const distinct of ['kind', 'round'] as const) {
    if (picks.length < 3) pick((m) => !picks.some((p) => m[distinct] === p[distinct]));
  }
  return picks;
}

/** Public, recorded turning points. No simulated outcomes or hand inspection. */
export function moments(game: Match, seat: 'A' | 'B', ledger?: Debrief): Moment[] {
  if (!game.result || (seat !== 'A' && seat !== 'B')) return [];
  const rounds = (ledger ?? debrief(game)).rounds;
  const pack = game.contentPack();
  const label = (cell: number) => coordinate(pack.map, cell);
  const elimination = !!pack.rules.elimination;
  const full = pack.rules.turns === 'full';
  const passing = full ? 'ending the turn' : 'passing';
  const candidates: Candidate[] = [];
  const rival = seat === 'A' ? 'B' : 'A';
  for (const row of rounds) {
    const scores = (cell: number) => !elimination && row.sites.some((s) => s.cell === cell);
    const swing = row.before[seat] >= row.before[rival] && row.after[seat] < row.after[rival];
    const final = row.end === game.length;
    const open = row.sites.filter((site) => !site.owner && !elimination).map((site) => site.cell);
    let activation: Observation | undefined;
    for (let revision = row.start; revision < row.end; revision++) {
      const view = game.at(revision, 'spectator');
      if (view.decision !== seat) continue;
      const event = game.events(revision + 1, revision)[0];
      if (!event) continue;
      if (event.kind === 'activate') {
        activation = view;
        continue;
      }
      // A fork for a move or shot belongs before unit selection. Choosing
      // another unit or passing must still be possible at that boundary.
      const start = view.activation && !view.pending ? activation : view;
      if (!start) continue;
      const add = (
        kind: Moment['kind'],
        cell: number,
        weight: number,
        title: string,
        detail: string,
      ) => {
        candidates.push({
          weight,
          moment: { seat, round: row.round, revision: start.revision, kind, cell, title, detail },
        });
      };
      if (view.pending) {
        const target = view.pieces.find((piece) => piece.id === view.pending!.target)!;
        const damage = view.pending.damage;
        if (damage <= 1 || target.hp === 1 || damage >= target.hp + 2) continue;
        const at = label(target.cell);
        const lethal = target.hp <= damage;
        add(
          'defense',
          target.cell,
          90 + Number(lethal) * 12 + Number(scores(target.cell)) * 8,
          'Defend ' + at,
          seat +
            ' faced ' +
            damage +
            ' damage with ' +
            target.hp +
            ' HP left. Compare reacting with declining.',
        );
        continue;
      }
      if (event.kind === 'pass' && open.length) {
        for (const unit of view.pieces) {
          if (unit.owner !== seat || scores(unit.cell)) continue;
          const cell = openSite(pack, view, unit, open);
          if (cell === undefined) continue;
          const skipped = view.followUp;
          const action = skipped ? 'skipped an order' : full ? 'ended the turn' : 'passed';
          add(
            'pass',
            cell,
            swing ? 98 : final ? 95 : 82,
            'Reach ' + label(cell) + ' before ' + (skipped ? 'skipping the order' : passing),
            seat +
              ' ' +
              action +
              ' with an open route from ' +
              label(unit.cell) +
              '. ' +
              label(cell) +
              ' was empty at round end.',
          );
          break;
        }
        continue;
      }
      const cell = event.cell;
      if (cell === undefined) continue;
      const at = label(cell);
      if (event.kind === 'deploy') {
        // Some skirmish rules let the deploying player keep issuing orders.
        if (game.at(revision + 1, 'spectator').active === seat) continue;
        const ready = view.pieces.filter((p) => p.owner === seat && p.ready);
        if (ready.length) {
          const order =
            ready.length === 1
              ? '1 unit ready at ' +
                label(required(ready[0], 'ready unit').cell) +
                '. Try ordering it first.'
              : ready.length + ' units ready. Try ordering one first.';
          add(
            'deploy',
            cell,
            88,
            'Deployment at ' + at,
            'Deploying at ' + at + ' handed the turn to ' + rival + '. ' + seat + ' had ' + order,
          );
        } else {
          add(
            'deploy',
            cell,
            view.round === 1 ? 35 : 25,
            'Deployment at ' + at,
            seat +
              ' deployed at ' +
              at +
              '. Try ' +
              passing +
              ' here to change the deployment timing.',
          );
        }
        continue;
      }
      if (!view.activation) continue;
      const unit = view.pieces.find((p) => p.id === view.activation!.piece)!;
      const from = label(unit.cell);
      if (event.kind === 'attack') {
        const site = scores(cell);
        const victim = view.pieces.find((piece) => piece.cell === cell)!;
        const holder = site && mobile(cardById(pack.cards, victim.card));
        const target = holder
          ? 'the site holder at ' + at
          : 'a target with ' + victim.hp + ' HP at ' + at;
        add(
          'attack',
          cell,
          holder ? 89 : elimination ? 80 : 60,
          'Attack on ' + at,
          seat + ' attacked ' + target + ' from ' + from + '. Compare shooting with holding back.',
        );
      } else if (event.kind === 'move') {
        const held = scores(cell) && row.sites.some((s) => s.cell === cell && s.owner === seat);
        const left = scores(unit.cell) && !scores(cell);
        if (held) {
          add(
            'site',
            cell,
            76,
            'Control of ' + at,
            seat +
              ' moved onto ' +
              at +
              ' and scored there at round end. Compare taking the site with holding back.',
          );
        } else if (left) {
          add(
            'site',
            unit.cell,
            85 + Number(swing) * 10,
            'Leaving ' + from,
            seat + ' left ' + from + ' for ' + at + '. Try keeping the unit on the site instead.',
          );
        } else {
          add(
            'move',
            cell,
            45,
            'Route to ' + at,
            seat +
              ' moved from ' +
              from +
              ' to ' +
              at +
              '. Compare that route with staying in place.',
          );
        }
      }
    }
  }
  return select(candidates, rounds.at(-1)?.round ?? 0);
}
