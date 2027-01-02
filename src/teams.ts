import { cardById } from './rules/cards';
import { required } from './required';
import { distance, objectives, paths, visible } from './geometry';
import { hash } from './replay';
import type { BoardMap, Pack, Terrain } from './types';

export type Pilot = 'A' | 'B' | 'C' | 'D';
export type Side = 'blue' | 'orange';
export type TeamMode = 'coop' | 'versus';
export interface TeamSetup {
  mode: TeamMode;
  seed: number;
  first: Side;
}
export interface TeamOrder {
  kind:
    'move' | 'attack' | 'guard' | 'finish' | 'protect' | 'brace' | 'repair' | 'cover' | 'decline';
  cell?: number;
  damage?: number;
}
export interface TeamCommand {
  revision: number;
  seat: Pilot;
  order: string;
}
type Support = 'N01' | 'N02';
interface Member {
  seat: Pilot;
  side: Side;
  card: string;
  cell: number;
  hp: number;
  guard: boolean;
}
interface Interruption {
  target: Pilot;
  damage: number;
}
interface Phase {
  revision: number;
  round: number;
  queue: Pilot[];
  active: Pilot;
  decision: Pilot;
  ap: number;
  moved: boolean;
  attacked: boolean;
  braced: boolean;
  pending?: Interruption;
  score: Record<Side, number>;
  units: Record<Pilot, Member>;
  result?: { winner: Side | null; reason: 'Elimination' | 'Round limit' | 'Signal secured' };
  log: string[];
}
type State = Phase & { hands: Record<Pilot, Support[]> };
export type TeamView = Phase & {
  mode: TeamMode;
  self: Pilot | null;
  hand: Support[];
  alliedStock: Partial<Record<Pilot, number>>;
  legal: TeamOrder[];
  paused: Pilot[];
};
interface Step {
  command: TeamCommand;
  hash: string;
}
interface TeamTape {
  format: 'command.team-ops/1';
  content: string;
  setup: TeamSetup;
  steps: Step[];
}

export const pilots: Pilot[] = ['A', 'B', 'C', 'D'];
export const sideOf: Record<Pilot, Side> = { A: 'blue', B: 'orange', C: 'blue', D: 'orange' };
const partner: Record<Pilot, Pilot> = { A: 'C', C: 'A', B: 'D', D: 'B' };
export const sides = { blue: 'Response', orange: 'Security' };
export const goal = 4,
  rounds = 4;
const key: Record<string, Terrain> = {
  '.': 'floor',
  '#': 'wall',
  C: 'cover',
  O: 'objective',
  R: 'relay',
};
export const signalMap: BoardMap = {
  id: 'signal-run',
  version: '1',
  width: 5,
  height: 5,
  tiles: ['.....', '.C#C.', 'O.R.O', '.C#C.', '.....']
    .join('')
    .split('')
    .map((k) => required(key[k], 'team terrain')),
  deployment: { A: [1], B: [23], C: [3], D: [21] },
};
const cards: Record<Pilot, string> = { A: 'R01', B: 'S01', C: 'R06', D: 'S02' };
export const coordinate = (cell: number) =>
  String.fromCharCode(65 + (cell % signalMap.width)) + (1 + Math.floor(cell / signalMap.width));
export const orderKey = (order: TeamOrder) =>
  order.kind + (order.cell === undefined ? '' : '-' + order.cell);
export const localPilot = (mode: TeamMode, seat: Pilot) =>
  mode === 'coop' && sideOf[seat] === 'orange';
const alive = (s: Phase) => pilots.filter((p) => s.units[p].hp > 0);
const clone = <T>(x: T) => structuredClone(x);
function privateRecord<T>(make: (seat: Pilot) => T) {
  return Object.fromEntries(pilots.map((seat) => [seat, make(seat)])) as Record<Pilot, T>;
}

// Both sides lead twice. Rotate the pilots within each side independently.
function initiative(first: Side, round: number): Pilot[] {
  const order: Pilot[] = first === 'blue' ? ['A', 'B', 'C', 'D'] : ['B', 'A', 'D', 'C'];
  return order.slice(round - 1).concat(order.slice(0, round - 1));
}

function start(pack: Pack, setup: TeamSetup): State {
  const { mode, seed, first } = setup;
  if (
    Object.keys(setup).sort().join() !== 'first,mode,seed' ||
    !Number.isInteger(seed) ||
    seed < 0 ||
    seed > 0xffffffff ||
    !['blue', 'orange'].includes(first) ||
    !['coop', 'versus'].includes(mode)
  )
    throw Error('Invalid team setup');
  const queue = initiative(first, 1);
  const leader = required(queue[0], 'initiative leader');
  const units = privateRecord((seat) => ({
    seat,
    side: sideOf[seat],
    cell: required(signalMap.deployment[seat]?.[0], 'deployment'),
    card: cards[seat],
    hp: cardById(pack.cards, cards[seat]).hp,
    guard: false,
  }));
  // Each pilot gets one of each support card in a private, seeded order.
  let roll = seed;
  const hands = privateRecord<Support[]>(() => {
    roll = (Math.imul(1664525, roll) + 1013904223) >>> 0;
    return roll < 0x80000000 ? ['N01', 'N02'] : ['N02', 'N01'];
  });
  return {
    revision: 0,
    round: 1,
    queue,
    active: leader,
    decision: leader,
    ap: 2,
    moved: false,
    attacked: false,
    braced: false,
    score: { blue: 0, orange: 0 },
    units,
    hands,
    log: ['Hold gold sites to score. ' + queue[0] + ' leads.'],
  };
}

function orders(pack: Pack, s: State): TeamOrder[] {
  const legal: TeamOrder[] = [];
  const a = s.units[s.active],
    def = cardById(pack.cards, a.card);
  if (s.result) return legal;
  if (s.pending)
    return [
      { kind: 'cover', damage: Math.max(1, s.pending.damage - 2) },
      { kind: 'decline', damage: s.pending.damage },
    ];
  const units = alive(s).map((p) => s.units[p]);
  if (!s.moved) {
    const routes = paths(
      signalMap,
      units.map((p) => p.cell),
      a.cell,
      def.mov,
      def.effect === 'hover',
    );
    for (const cell of routes.keys()) legal.push({ kind: 'move', cell });
  }
  for (const unit of units) {
    const { cell } = unit;
    const d = distance(signalMap, a.cell, cell);
    if (unit.side === a.side) {
      if (def.effect === 'protect' && d === 1 && !unit.guard) legal.push({ kind: 'protect', cell });
      if (s.hands[s.active][0] === 'N01' && unit.hp < cardById(pack.cards, unit.card).hp)
        legal.push({ kind: 'repair', cell });
    } else if (
      !s.attacked &&
      d <= def.rng + Number(s.braced) &&
      visible(signalMap, [], a.cell, cell)
    ) {
      const damage = Math.max(
        1,
        def.atk -
          cardById(pack.cards, unit.card).arm -
          Number(signalMap.tiles[cell] === 'cover') -
          Number(unit.guard),
      );
      legal.push({ kind: 'attack', cell, damage });
    }
  }
  if (def.effect === 'brace' && !s.attacked && s.ap === 2) legal.push({ kind: 'brace' });
  if (!a.guard) legal.push({ kind: 'guard' });
  legal.push({ kind: 'finish' });
  return legal;
}

function log(s: State, line: string) {
  s.log.push(line);
  if (s.log.length > 5) s.log.shift();
}
function result(s: State, reason: NonNullable<Phase['result']>['reason'], winner: Side | null) {
  s.result = { winner, reason };
  s.ap = 0;
  s.queue = [];
  log(s, reason + ' · ' + (winner ? sides[winner] + ' win' : 'Draw'));
}
function endTurn(s: State, setup: TeamSetup) {
  const survivors = alive(s);
  const side = sideOf[s.active];
  if (survivors.every((p) => sideOf[p] === side)) {
    result(s, 'Elimination', side);
    return;
  }
  s.queue = s.queue.slice(1).filter((p) => s.units[p].hp > 0);
  if (!s.queue.length) {
    const tally = { blue: 0, orange: 0 };
    const sites = objectives(signalMap);
    for (const p of survivors) {
      const unit = s.units[p];
      unit.guard = false;
      if (sites.includes(unit.cell)) tally[unit.side]++;
    }
    s.score.blue += tally.blue;
    s.score.orange += tally.orange;
    log(s, 'Round ' + s.round + ' · Response +' + tally.blue + ' · Security +' + tally.orange);
    const { blue, orange } = s.score,
      reached = Math.max(blue, orange) >= goal;
    if (reached || s.round === rounds) {
      result(
        s,
        reached ? 'Signal secured' : 'Round limit',
        blue === orange ? null : blue > orange ? 'blue' : 'orange',
      );
      return;
    }
    s.round++;
    s.queue = initiative(setup.first, s.round).filter((p) => s.units[p].hp > 0);
  }
  s.active = s.decision = required(s.queue[0], 'next pilot');
  s.ap = 2;
  s.attacked = s.moved = s.braced = false;
}

function hit(s: State, setup: TeamSetup, damage: number) {
  const victim = s.units[s.pending!.target];
  victim.guard = false;
  victim.hp = Math.max(0, victim.hp - damage);
  if (!victim.hp) s.queue = s.queue.filter((p) => p !== victim.seat);
  log(s, victim.seat + ' takes ' + damage + ' damage' + (victim.hp ? '' : ' · Out'));
  s.decision = s.active;
  delete s.pending;
  if (!s.ap || alive(s).every((p) => sideOf[p] === sideOf[s.active])) endTurn(s, setup);
}

function resolve(pack: Pack, s: State, setup: TeamSetup, order: TeamOrder) {
  const a = s.units[s.active],
    seat = s.decision;
  const target = Object.values(s.units).find((u) => u.hp && u.cell === order.cell);
  s.revision++;
  if (s.pending) {
    if (order.kind === 'cover') {
      s.hands[seat].shift();
      log(s, seat + ' uses Cover Protocol for ' + s.pending.target);
    } else {
      log(s, seat + ' declines Cover');
      const ally = partner[seat];
      if (seat === s.pending.target && s.units[ally].hp && s.hands[ally][0] === 'N02') {
        s.decision = ally;
        return;
      }
    }
    hit(s, setup, order.damage!);
    return;
  }
  s.ap--;
  switch (order.kind) {
    case 'finish':
      s.ap = 0;
      log(s, seat + ' ends turn');
      break;
    case 'guard':
      a.guard = true;
      log(s, seat + ' guards');
      break;
    case 'brace':
      a.guard = s.braced = true;
      log(s, seat + ' braces · +1 range');
      break;
    case 'protect':
      target!.guard = true;
      log(s, seat + ' guards ally ' + target!.seat);
      break;
    case 'repair': {
      const unit = target!;
      const amount = Math.min(2, cardById(pack.cards, unit.card).hp - unit.hp);
      unit.hp += amount;
      s.hands[seat].shift();
      log(s, seat + ' repairs ' + unit.seat + ' · +' + amount + ' HP');
      break;
    }
    case 'move':
      s.moved = true;
      a.cell = order.cell!;
      log(s, seat + ' moves to ' + coordinate(a.cell));
      break;
    case 'attack': {
      s.attacked = true;
      const victim = target!.seat,
        damage = order.damage!;
      log(s, seat + ' fires on ' + victim + ' · ' + damage + ' damage');
      s.pending = { target: victim, damage };
      // Only offer a reaction if it changes damage. Target gets priority.
      const responder = [victim, partner[victim]].find(
        (p) => damage > 1 && s.units[p].hp && s.hands[p][0] === 'N02',
      );
      if (responder) s.decision = responder;
      else hit(s, setup, damage);
      return;
    }
  }
  if (!s.ap) endTurn(s, setup);
}

// The host holds the command log. No seed, hidden order or other seat's card
// crosses the observation boundary. A disconnect pauses even an interrupted shot.
export class TeamMatch {
  readonly #setup: TeamSetup;
  readonly #pack: Pack;
  readonly #state: State;
  readonly #steps: Step[] = [];
  readonly #paused = new Set<Pilot>();
  constructor(pack: Pack, setup: TeamSetup) {
    this.#pack = pack;
    this.#setup = clone(setup);
    this.#state = start(pack, setup);
  }
  view(viewer?: Pilot): TeamView {
    const { hands, ...state } = this.#state;
    const self =
      viewer && pilots.includes(viewer) && state.units[viewer].hp > 0 && !this.#paused.has(viewer)
        ? viewer
        : null;
    const alliedStock: Partial<Record<Pilot, number>> = {};
    if (self && state.units[partner[self]].hp)
      alliedStock[partner[self]] = hands[partner[self]].length;
    return {
      ...clone(state),
      mode: this.#setup.mode,
      self,
      hand: self ? hands[self].slice(0, 1) : [],
      alliedStock,
      legal: self === state.decision && !this.#paused.size ? orders(this.#pack, this.#state) : [],
      paused: [...this.#paused],
    };
  }
  // Transport liveness is held outside deterministic gameplay and recordings.
  connection(seat: Pilot, connected: boolean) {
    if (!pilots.includes(seat) || typeof connected !== 'boolean') throw Error('Unknown connection');
    if (!this.#state.units[seat].hp || this.#state.result) return;
    if (connected) this.#paused.delete(seat);
    else this.#paused.add(seat);
  }
  play(command: TeamCommand) {
    if (
      !command ||
      Object.keys(command).sort().join() !== 'order,revision,seat' ||
      this.#state.result ||
      command.revision !== this.#state.revision ||
      command.seat !== this.#state.decision ||
      this.#paused.size
    )
      throw Error('Invalid or paused team decision');
    const action = orders(this.#pack, this.#state).find((a) => orderKey(a) === command.order);
    if (!action) throw Error('Illegal team order');
    resolve(this.#pack, this.#state, this.#setup, action);
    this.#steps.push({ command: clone(command), hash: hash(this.#state) });
  }
  save(): TeamTape {
    return {
      format: 'command.team-ops/1',
      content: hash({ cards: this.#pack.cards, signalMap }),
      setup: clone(this.#setup),
      steps: clone(this.#steps),
    };
  }
  static load(pack: Pack, value: unknown) {
    const data = value as TeamTape;
    if (
      data?.format !== 'command.team-ops/1' ||
      !Array.isArray(data.steps) ||
      data.steps.length > 64 ||
      data.content !== hash({ cards: pack.cards, signalMap })
    )
      throw Error('Incompatible team save');
    const match = new TeamMatch(pack, data.setup);
    for (const step of data.steps) {
      match.play(step.command);
      if (match.#steps.at(-1)!.hash !== step.hash) throw Error('Team save has drifted');
    }
    if (hash(match.save()) !== hash(data)) throw Error('Unexpected team save fields');
    return match;
  }
}

// Local controller is confined to the same seat view as a human player.
export function teamBot(pack: Pack, v: TeamView): TeamCommand {
  if (!v.legal.length || v.self !== v.decision) throw Error('No pilot orders');
  const me = v.units[v.active],
    sites = objectives(signalMap);
  const foes = alive(v)
    .map((p) => v.units[p])
    .filter((u) => u.side !== me.side);
  const score = (a: TeamOrder) => {
    const target = Object.values(v.units).find((u) => u.hp && u.cell === a.cell);
    switch (a.kind) {
      case 'cover':
        return 100;
      case 'attack':
        return (
          30 +
          a.damage! * 3 +
          (a.damage! >= target!.hp ? 35 : 0) +
          (sites.includes(target!.cell) ? 8 : 0)
        );
      case 'repair':
        return target!.hp === 1 ? 22 : 12;
      case 'move': {
        const cell = a.cell!;
        const front = Math.min(...sites.map((c) => distance(signalMap, c, cell)));
        const reach =
          !v.attacked &&
          v.ap > 1 &&
          foes.some(
            (u) =>
              distance(signalMap, u.cell, cell) <= cardById(pack.cards, me.card).rng &&
              visible(signalMap, [], cell, u.cell),
          );
        return (
          (sites.includes(me.cell) ? -30 : 10) +
          (sites.includes(cell) ? 18 : 0) -
          front * 4 +
          (reach ? 6 : 0)
        );
      }
      case 'guard':
        return 4;
      case 'brace':
        return 5;
      case 'protect':
        return 6;
      default:
        return 0;
    }
  };
  const order = v.legal.reduce((a, b) => (score(a) >= score(b) ? a : b));
  return { seat: v.self, revision: v.revision, order: orderKey(order) };
}
