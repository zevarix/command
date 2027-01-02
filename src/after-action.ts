import { cardById } from './rules/cards';
import { required } from './required';
import { bankForecast } from './advisor';
import { coordinate, debrief } from './debrief';
import { apply, legal } from './engine';
import { objectives } from './geometry';
import { threatMap } from './intel';
import type { Match } from './replay';
import { mobile } from './rules/choices';
import type { Action, Observation, Pack, State } from './types';

type Side = 'A' | 'B';
type Category = 'attack' | 'site' | 'support';
export interface Alternative {
  kind: Category;
  round: number;
  revision: number;
  recorded: string;
  proposed: string;
  effect: string;
  from: number;
  move?: number;
  brace?: boolean;
  cell: number;
  splash?: number;
  damage?: number;
}
export interface BankNote {
  round: number;
  revision: number;
  cp: number;
  kept: number;
  excess: number;
  final: boolean;
}
export interface AfterAction {
  alternatives: Alternative[];
  spending: BankNote[];
}

/** Construct a board-only rule query. Unit movement, abilities and attack
 * previews need neither player's hidden cards. Never resolve the shot, ask
 * for private reactions or apply a pass that would cause a draw. */
function board(v: Observation): State {
  const players = Object.fromEntries(
    Object.values(v.players).map((p) => [
      p.id,
      {
        id: p.id,
        team: p.team,
        deck: p.deck,
        cp: p.cp,
        vp: p.vp,
        reacted: p.reacted,
        hand: [],
        pile: [],
        discard: [],
      },
    ]),
  );
  return {
    players,
    revision: v.revision,
    round: v.round,
    first: v.first,
    active: v.active,
    decision: v.decision,
    pieces: v.pieces,
    blocked: v.blocked,
    passes: v.passes,
    ...(v.followUp ? { followUp: v.followUp } : {}),
    ...(v.autoGuardUsed ? { autoGuardUsed: v.autoGuardUsed } : {}),
  };
}

function issue(pack: Pack, s: State, a: Action) {
  return apply(pack, s, { revision: s.revision, seat: s.decision, action: a.id }).state;
}

/** Compare an order sequence with another legal line starting at the
 * same public decision. One example per kind keeps the report readable. */
export function afterAction(game: Match, seat: Side): AfterAction {
  const spending: BankNote[] = [];
  const alternatives: Alternative[] = [];
  if (!game.result) return { spending, alternatives };
  const pack = game.contentPack();
  const { map, rules, cards } = pack;
  const tile = (cell: number) => coordinate(map, cell);
  const sites = objectives(map);
  const best = new Map<Category, { line: Alternative; priority: number }>();
  const offer = (line: Alternative, priority: number) => {
    if (priority > (best.get(line.kind)?.priority ?? -1)) best.set(line.kind, { line, priority });
  };
  for (const r of debrief(game).rounds) {
    // At this boundary any reactions, cards and paid abilities have already
    // been deducted. A player can have spent CP after their own last pass.
    const end = game.at(r.end - 1, 'spectator');
    const cp = required(end.players[seat], 'seat').cp;
    const final = r.end === game.length;
    const { saved, excess } = bankForecast(pack, r.round, cp);
    let lastPass: number | undefined;
    for (let revision = r.start; revision < r.end; revision++) {
      const v = game.at(revision, 'spectator');
      if (v.decision !== seat || v.activation || v.pending) continue;
      const event = game.events(revision + 1, revision)[0];
      if (!event) continue;
      const skip = event.kind === 'pass';
      if (skip && !v.followUp) lastPass = revision;
      if (!skip && event.kind !== 'activate') continue;
      const units = v.pieces.filter(
        (p) => p.owner === seat && p.ready && (skip || p.cell === event.cell),
      );
      if (!units.length) continue;
      const played = [];
      if (!skip) {
        // A complete activation can include an intervening defender decision.
        for (let n = revision + 1; n < r.end; n++) {
          const before = game.at(n, 'spectator');
          if (!before.activation) break;
          if (before.decision === seat)
            played.push(required(game.events(n + 1, n)[0], 'decision event'));
        }
      }
      const targets = v.pieces.filter((p) => p.owner !== seat);
      const threats = threatMap(pack, v, seat, 'current');
      const base = board(v);
      const choices = legal(pack, base);
      for (const unit of units) {
        const activate = choices.find((a) => a.kind === 'activate' && a.piece === unit.id);
        if (!activate) continue;
        const start = issue(pack, base, activate);
        const orders = legal(pack, start);
        const from = unit.cell;
        const name = cardById(cards, unit.card).name + ' at ' + tile(from);
        const action = played
          .map((e) =>
            e.kind === 'move'
              ? 'moved to ' + tile(e.cell!)
              : e.kind === 'attack'
                ? 'fired on ' + tile(e.cell!)
                : e.kind === 'guard'
                  ? 'guarded'
                  : e.kind === 'ability'
                    ? 'used an ability'
                    : '',
          )
          .filter(Boolean);
        const recorded = skip
          ? 'Seat ' +
            seat +
            (v.followUp
              ? ' skipped the follow-up order.'
              : rules.turns === 'full'
                ? ' ended the turn.'
                : ' passed.')
          : name + ' ' + (action.join(' and ') || 'finished without an order') + '.';
        const common = { revision, round: v.round, from, recorded };
        if (mobile(cardById(cards, unit.card)) && !sites.includes(from)) {
          for (const cell of sites) {
            const relay = map.tiles[cell] === 'relay';
            if (rules.elimination && (!relay || final)) continue;
            if (!orders.some((a) => a.kind === 'move' && a.cell === cell)) continue;
            if (played.some((e) => e.kind === 'move' && e.cell === cell)) continue;
            const row = r.sites.find((s) => s.cell === cell);
            if (row?.owner === seat) continue;
            const benefit = rules.elimination ? '+1 CP next round' : '1 VP';
            offer(
              {
                ...common,
                kind: 'site',
                cell,
                move: cell,
                proposed: 'Move ' + name + ' to ' + tile(cell) + '.',
                effect:
                  'Holding ' +
                  tile(cell) +
                  ' at round end could earn ' +
                  benefit +
                  '. The enemy can still contest it if they get another order.',
              },
              row?.owner ? 85 : 70,
            );
          }
        }
        if (skip && cardById(cards, unit.card).effect === 'generate' && excess && !final) {
          const create = orders.find((o) => o.kind === 'ability');
          if (create)
            offer(
              {
                ...common,
                kind: 'support',
                cell: create.cell!,
                proposed: 'Use ' + name + ' to build at ' + tile(create.cell!) + ' for 1 CP.',
                effect:
                  'This adds a piece that can act next round if it survives. Check your deployment limit.',
              },
              excess,
            );
        }
        for (const target of targets) {
          const cell = target.cell;
          if (played.some((e) => e.kind === 'attack' && e.cell === cell)) continue;
          const line = threats.get(cell)?.find((t) => t.piece.id === unit.id);
          if (!line) continue;
          const brace = line.via === 'brace';
          const move = line.via === 'move' ? line.from : undefined;
          const prepare = brace
            ? orders.find((a) => a.kind === 'ability')
            : move !== undefined
              ? orders.find((a) => a.kind === 'move' && a.cell === move)
              : undefined;
          if (line.via !== 'direct' && !prepare) continue;
          const aimed = prepare ? legal(pack, issue(pack, start, prepare)) : orders;
          const attack = aimed.find((a) => a.kind === 'attack' && a.target === target.id);
          if (!attack) continue;
          const damage = attack.damage!;
          const splash = v.pieces.find((p) => p.id === attack.secondary)?.cell;
          const holder =
            !rules.elimination && sites.includes(cell) && mobile(cardById(cards, target.card));
          const lethal = target.hp <= damage;
          const sequence =
            move !== undefined
              ? 'Move ' + name + ' to ' + tile(move) + ', then fire on '
              : brace
                ? 'Brace ' + name + ', then fire on '
                : 'Use ' + name + ' to fire on ';
          offer(
            {
              ...common,
              kind: 'attack',
              cell,
              ...(move === undefined ? {} : { move }),
              brace,
              damage,
              ...(splash === undefined ? {} : { splash }),
              proposed:
                sequence +
                tile(cell) +
                (splash !== undefined ? ' with splash at ' + tile(splash) : '') +
                '.',
              effect:
                damage +
                ' damage before reactions against ' +
                target.hp +
                ' HP.' +
                (lethal ? ' A defeat was possible.' : '') +
                (holder ? ' A site was at stake.' : '') +
                (move !== undefined && sites.includes(from)
                  ? ' Moving gives up your position on ' + tile(from) + '.'
                  : ''),
            },
            Number(lethal) * 50 +
              Number(holder) * 30 +
              Math.min(target.hp, damage) +
              Number(!prepare),
          );
        }
      }
    }
    if (lastPass !== undefined && cp > 0) {
      spending.push({
        round: r.round,
        revision: lastPass,
        cp,
        kept: final ? 0 : saved,
        excess: final ? cp : excess,
        final,
      });
    }
  }
  for (const { line } of best.values()) alternatives.push(line);
  alternatives.sort((a, b) => a.revision - b.revision);
  return { alternatives, spending };
}
