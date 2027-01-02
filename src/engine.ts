import { cardById } from './rules/cards';
import { required } from './required';
import type {
  Action,
  Cell,
  Decision,
  Event,
  Observation,
  Pack,
  Piece,
  Player,
  Seat,
  State,
} from './types';
import { Choices, mobile, pieceById } from './rules/choices';
import { eliminationResult } from './rules/elimination';
export { create } from './rules/setup';

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    for (const item of Object.values(value)) freeze(item);
    Object.freeze(value);
  }
  return value;
}

export function legal(pack: Pack, state: State): Action[] {
  return freeze(new Choices(pack, state).enumerate());
}

/** Explicit projection. An unknown seat gets a spectator's public view. */
export function observe(pack: Pack, state: State, seat: Seat): Observation {
  const {
    revision,
    round,
    first,
    active,
    decision,
    passes,
    pieces,
    blocked,
    activation,
    pending,
    outcome,
  } = state;
  const players = Object.fromEntries(
    Object.values(state.players).map((p) => [
      p.id,
      {
        id: p.id,
        deck: p.deck,
        team: p.team,
        cp: p.cp,
        vp: p.vp,
        reacted: p.reacted,
        handCount: p.hand.length,
        pileCount: p.pile.length,
        discard: p.discard.slice(),
      },
    ]),
  );
  const view: Observation = {
    self: seat,
    players,
    revision,
    round,
    first,
    active,
    decision,
    passes,
    pieces: pieces.map((p) => ({ ...p })),
    blocked: blocked.slice(),
    hand: Object.hasOwn(state.players, seat)
      ? required(state.players[seat], 'player').hand.slice()
      : [],
    legal: seat === decision ? legal(pack, state) : [],
  };
  if (state.followUp) view.followUp = true;
  if (state.lateWipe) view.lateWipe = true;
  if (state.autoGuardUsed) view.autoGuardUsed = true;
  if (activation) view.activation = { ...activation };
  if (pending) view.pending = { ...pending };
  if (outcome) view.outcome = { ...outcome };
  return freeze(view);
}

export function apply(
  pack: Pack,
  state: State,
  command: Decision,
): { state: State; events: Event[] } {
  if (
    !command ||
    typeof command !== 'object' ||
    Array.isArray(command) ||
    Object.keys(command).length !== 3 ||
    !['seat', 'revision', 'action'].every((k) => Object.hasOwn(command, k)) ||
    typeof command.seat !== 'string' ||
    typeof command.action !== 'string' ||
    !Number.isSafeInteger(command.revision)
  )
    throw Error('Malformed decision');
  if (state.outcome) throw Error('Match is over');
  if (command.revision !== state.revision) throw Error('Stale revision');
  if (command.seat !== state.decision) throw Error('Wrong decision owner');
  const action = new Choices(pack, state).enumerate().find((a) => a.id === command.action);
  if (!action) throw Error('Illegal action');
  // The only mutable state in the transition is a fresh copy. Rejected commands
  // and independently restored branches cannot spend the original's resources.
  const next = structuredClone(state);
  next.revision++;
  const transition = new Transition(pack, next);
  transition.run(action);
  return { state: next, events: transition.events };
}

/** A single accepted decision and its immediate consequences, with no I/O. */
class Transition {
  readonly events: Event[] = [];

  constructor(
    private readonly pack: Pack,
    private readonly state: State,
  ) {}

  private log(kind: string, text: string, cell?: Cell) {
    const event: Event = { kind, text };
    if (cell !== undefined) event.cell = cell;
    this.events.push(event);
  }

  private other(seat: Seat) {
    return Object.keys(this.state.players).find((id) => id !== seat)!;
  }

  private name(p: Piece) {
    return cardById(this.pack.cards, p.card).name;
  }

  private coordinate(cell: Cell) {
    const width = this.pack.map.width;
    return String.fromCharCode(65 + (cell % width)) + (Math.floor(cell / width) + 1);
  }

  run(action: Action) {
    const s = this.state;
    const player = required(s.players[s.decision], 'deciding player');
    const { kind, cell, piece, target } = action;
    switch (kind) {
      case 'pass':
        if (s.followUp) {
          delete s.followUp;
          this.log(kind, player.id + ' skips the follow-up order');
          this.completeOrder();
          return;
        }
        this.log(kind, player.id + (this.pack.rules.turns === 'full' ? ' ends turn' : ' passes'));
        if (++s.passes === 2) this.scoreRound();
        else s.decision = s.active = this.other(s.active);
        return;
      case 'deploy':
        this.pay(player, action.card!);
        this.place(player, action.card!, cell!);
        if (
          this.pack.rules.turns === 'reinforce' &&
          s.pieces.some((p) => p.owner === player.id && p.ready)
        ) {
          s.passes = 0;
          s.followUp = true;
          return;
        }
        this.completeOrder();
        return;
      case 'tactic':
        this.pay(player, action.card!);
        this.tactic(player, action);
        this.completeOrder();
        return;
      case 'activate': {
        delete s.followUp;
        const p = pieceById(s, piece!);
        s.activation = { piece: p.id, ap: p.disrupted ? 1 : 2 };
        if (p.slowed) s.activation.slowed = true;
        delete p.disrupted;
        delete p.slowed;
        p.ready = false;
        this.log(
          kind,
          player.id + ' activates ' + this.name(p) + ' · ' + s.activation.ap + ' AP',
          p.cell,
        );
        return;
      }
      case 'finish':
        this.log(kind, player.id + ' ends activation', cell);
        this.finishUnit();
        return;
      case 'face': {
        const actor = pieceById(s, piece!);
        actor.facing = action.facing!;
        this.log(kind, this.name(actor) + ' faces ' + actor.facing, actor.cell);
        this.completeOrder();
        return;
      }
      case 'react':
      case 'decline':
        if (kind === 'react') {
          if (action.card) this.pay(player, action.card);
          player.reacted = true;
          this.log(kind, player.id + ' uses ' + action.label, cell);
        } else this.log(kind, player.id + ' declines reaction', cell);
        this.resolveAttack(action.damage!);
        return;
    }

    const a = s.activation!;
    const p = pieceById(s, a.piece);
    a.ap--;
    switch (kind) {
      case 'move':
        a.moved = action.path!.length;
        p.cell = cell!;
        this.log(kind, this.name(p) + ' moves to ' + this.coordinate(p.cell), p.cell);
        break;
      case 'guard':
        a.guarded = p.guard = true;
        this.log(kind, this.name(p) + ' guards', p.cell);
        break;
      case 'ability':
        a.ability = true;
        this.ability(p, action);
        break;
      case 'attack': {
        a.attacked = true;
        const defender = pieceById(s, target!);
        s.pending = { attacker: p.id, target: defender.id, damage: action.damage! };
        if (action.secondary) s.pending.secondary = action.secondary;
        s.decision = defender.owner;
        this.log(kind, this.name(p) + ' attacks ' + this.name(defender), defender.cell);
        if (action.autoGuard) {
          // Damage was priced in the legal shot. The marker prevents Shield
          // Link from stacking and resolves like a normal Guard on contact.
          s.autoGuardUsed = true;
          s.pending.autoGuard = true;
          defender.guard = true;
          this.log(
            'guard',
            defender.owner +
              ' uses automatic Guard at ' +
              this.coordinate(defender.cell) +
              ' · −1 damage',
            defender.cell,
          );
        }
        // Reserve AP at announcement, then resolve exactly once. No animation
        // callback or attacker-side command is needed for a pending attack.
        const options = new Choices(this.pack, s).enumerate();
        if (!options.some((option) => option.kind === 'react'))
          this.resolveAttack(s.pending.damage);
        return;
      }
    }
    if (a.ap === 0) this.finishUnit();
  }

  // Reactions resolve before a final facing decision. The active player
  // keeps the decision until the facing is chosen, with no AP to spend.
  private finishUnit() {
    const activation = this.state.activation!;
    if (this.pack.rules.facing && pieceById(this.state, activation.piece).facing) {
      activation.ap = 0;
      return;
    }
    this.completeOrder();
  }

  private completeOrder() {
    const s = this.state;
    delete s.activation;
    // End turn is explicit in Full Command. The other seat may already have
    // ended its turn, so preserve that count across every order and reaction.
    if (this.pack.rules.turns === 'full') return;
    s.passes = 0;
    s.decision = s.active = this.other(s.active);
  }

  private pay(player: Player, id: string) {
    const def = cardById(this.pack.cards, id);
    player.cp -= def.cost;
    player.hand.splice(player.hand.indexOf(id), 1);
    if (def.type === 'tactic') player.discard.push(id);
  }

  private place(player: Player, card: string, cell: Cell) {
    const def = cardById(this.pack.cards, card);
    const piece: Piece = {
      id: 'p' + this.state.revision,
      owner: player.id,
      card,
      cell,
      hp: def.hp,
      ready: false,
    };
    if (this.pack.rules.facing && mobile(def)) piece.facing = player.id === 'A' ? 'N' : 'S';
    if (def.effect === 'generate') piece.charges = 2;
    this.state.pieces.push(piece);
    const token = def.type === 'token';
    this.log(
      token ? 'generate' : 'deploy',
      player.id + (token ? ' creates ' : ' deploys ') + def.name + ' at ' + this.coordinate(cell),
      cell,
    );
  }

  private heal(piece: Piece) {
    const previous = piece.hp;
    piece.hp = Math.min(previous + 2, cardById(this.pack.cards, piece.card).hp);
    this.log('heal', this.name(piece) + ' recovers ' + (piece.hp - previous) + ' HP', piece.cell);
  }

  private tactic(player: Player, action: Action) {
    const def = cardById(this.pack.cards, action.card!);
    const cell = action.cell!;
    this.log('tactic', player.id + ' plays ' + def.name + ' at ' + this.coordinate(cell), cell);
    switch (def.effect) {
      case 'lockdown':
        this.state.blocked.push(cell);
        break;
      case 'cargo':
        this.place(player, def.creates!, cell);
        break;
      case 'heal':
        this.heal(pieceById(this.state, action.target!));
        break;
      case 'homing':
      case 'spread':
        pieceById(this.state, action.target!).module = def.effect;
        break;
      default:
        throw Error('Unsupported tactic');
    }
  }

  private ability(p: Piece, action: Action) {
    const s = this.state;
    const def = cardById(this.pack.cards, p.card);
    const target = action.target ? pieceById(s, action.target) : undefined;
    this.log(
      'ability',
      this.name(p) + ' · ' + action.label + (target ? ' · ' + this.name(target) : ''),
      action.cell,
    );
    switch (def.effect) {
      case 'generate': {
        const owner = required(s.players[p.owner], 'token owner');
        p.charges = p.charges! - 1;
        owner.cp--;
        this.place(owner, def.creates!, action.cell!);
        break;
      }
      case 'protect':
        target!.guard = true;
        break;
      case 'mark':
        target!.marked = p.owner;
        break;
      case 'repair':
        this.heal(target!);
        break;
      case 'brace':
        p.guard = s.activation!.braced = true;
        break;
      default:
        throw Error('Unsupported ability');
    }
  }

  private resolveAttack(damage: number) {
    const s = this.state;
    const pending = s.pending!;
    const attacker = pieceById(s, pending.attacker);
    const target = pieceById(s, pending.target);
    const secondary = pending.secondary && pieceById(s, pending.secondary);
    const effect = cardById(this.pack.cards, attacker.card).effect;
    delete s.pending;
    delete attacker.module;
    delete target.guard;
    if (target.marked === attacker.owner) delete target.marked;
    this.hit(target, damage);
    if (target.hp > 0) {
      if (effect === 'slow' && mobile(cardById(this.pack.cards, target.card))) {
        target.slowed = true;
        this.log('status', this.name(target) + ' slowed', target.cell);
      }
      if (
        effect === 'disrupt' &&
        !target.disrupted &&
        (target.lastDisrupt === undefined || target.lastDisrupt < s.round - 1)
      ) {
        target.disrupted = true;
        target.lastDisrupt = s.round;
        this.log('status', this.name(target) + ' disrupted', target.cell);
      }
    }
    if (secondary) this.hit(secondary, 1);
    s.decision = s.active;
    if (s.activation!.ap === 0) this.finishUnit();
  }

  private hit(p: Piece, damage: number) {
    const lost = Math.min(p.hp, damage);
    p.hp -= lost;
    this.log('damage', this.name(p) + ' loses ' + lost + ' HP', p.cell);
    if (p.hp > 0) return;
    this.state.pieces = this.state.pieces.filter((other) => other !== p);
    if (cardById(this.pack.cards, p.card).type !== 'token')
      required(this.state.players[p.owner], 'piece owner').discard.push(p.card);
    this.log('defeat', this.name(p) + ' defeated', p.cell);
    const { rules } = this.pack;
    const s = this.state;
    if (
      rules.elimination &&
      rules.turns === 'full' &&
      p.owner === s.first &&
      s.passes === 1 &&
      !s.pieces.some((unit) => unit.owner === p.owner)
    )
      s.lateWipe = true;
  }

  private scoreRound() {
    const s = this.state;
    const { cards, map, rules } = this.pack;
    const players = Object.values(s.players);
    const relay = new Set<Seat>();
    // Round-limited effects also expire on the final recorded position.
    s.blocked = [];
    for (const p of s.pieces) {
      delete p.guard;
      delete p.module;
      delete p.marked;
      const tile = map.tiles[p.cell];
      if (!mobile(cardById(cards, p.card)) || (tile !== 'relay' && tile !== 'objective')) continue;
      if (tile === 'relay') relay.add(p.owner);
      if (rules.elimination) continue;
      required(s.players[p.owner], 'piece owner').vp++;
      this.log('score', p.owner + ' scores at ' + this.coordinate(p.cell), p.cell);
    }
    const [a, b] = players;
    if (!a || !b) throw Error('Missing round participants');
    const reachedGoal = Math.max(a.vp, b.vp) >= rules.goal;
    if (rules.elimination) {
      const result = eliminationResult(this.pack, s);
      delete s.lateWipe;
      if (result) {
        s.outcome = result;
        this.log(
          'result',
          (result.winner ? result.winner + ' wins' : 'Draw') + ' · ' + result.reason,
        );
        return;
      }
    } else if (reachedGoal || s.round >= rules.rounds) {
      const winner = a.vp === b.vp ? null : a.vp > b.vp ? a.id : b.id;
      s.outcome = { winner, reason: reachedGoal ? 'Point goal' : 'Round limit' };
      this.log('result', (winner ? winner + ' wins' : 'Draw') + ' · ' + a.vp + '–' + b.vp);
      return;
    }

    for (const p of players) {
      p.cp = rules.income + Math.min(p.cp, rules.bank) + Number(relay.has(p.id));
      p.reacted = false;
      const count = Math.min(2, rules.handCap - p.hand.length);
      p.hand.push(...p.pile.splice(0, count));
    }
    for (const p of s.pieces) p.ready = true;
    s.passes = 0;
    s.round++;
    if (rules.turns !== 'full') s.first = this.other(s.first);
    s.active = s.decision = s.first;
    this.log('round', 'Round ' + s.round + ' · ' + s.first + ' has initiative');
  }
}
