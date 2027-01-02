import { cardById } from './cards';
import { required } from '../required';
import type {
  Action,
  Activation,
  Card,
  Cell,
  Facing,
  Pack,
  Pending,
  Piece,
  Player,
  State,
} from '../types';
import { autoGuardApplies } from '../balance';
import { aspectModifier, compass } from '../facing';
import { distance, neighbors, paths, visible } from '../geometry';

export function mobile(card: Card): boolean {
  return (card.type === 'unit' || card.type === 'token') && card.mov > 0;
}

export function pieceById(state: State, id: string): Piece {
  const piece = state.pieces.find((p) => p.id === id);
  if (!piece || piece.hp <= 0) throw Error('Missing live piece');
  return piece;
}

/** Enumerate all fully specified choices for just the current decision owner. */
export class Choices {
  private readonly list: Action[] = [];
  private readonly player: Player;
  private readonly allies: Piece[];
  private readonly enemies: Piece[];
  private readonly obstacles: Cell[];
  private readonly canGenerate: boolean;

  constructor(
    private readonly pack: Pack,
    private readonly state: State,
  ) {
    const { pieces, decision, blocked } = state;
    this.player = required(state.players[decision], 'deciding player');
    this.allies = pieces.filter((p) => p.owner === decision);
    this.enemies = pieces.filter((p) => p.owner !== decision);
    this.obstacles = [...blocked, ...pieces.map((p) => p.cell)];
    this.canGenerate =
      this.allies.length < pack.rules.cap &&
      this.allies.filter((p) => cardById(pack.cards, p.card).type === 'token').length <
        pack.rules.tokenCap;
  }

  enumerate(): Action[] {
    if (this.state.outcome) return [];
    if (this.state.pending) this.reactions(this.state.pending);
    else if (this.state.activation) this.activation(this.state.activation);
    else this.turn();
    return this.list;
  }

  private offer(option: Omit<Action, 'id'>) {
    this.list.push({ id: this.state.revision + '.' + this.list.length, ...option });
  }

  private empty(cell: Cell) {
    return this.pack.map.tiles[cell] !== 'wall' && !this.obstacles.includes(cell);
  }

  private cardPlays() {
    const { cards, map, rules } = this.pack;
    for (const card of new Set(this.player.hand)) {
      const def = cardById(cards, card);
      if (def.cost > this.player.cp) continue;
      if (def.type === 'tactic') this.tactic(def);
      else if (def.type !== 'token' && this.allies.length < rules.cap) {
        for (const cell of required(map.deployment[this.player.id], 'deployment area')) {
          if (this.empty(cell))
            this.offer({ kind: 'deploy', card, cell, label: 'Deploy ' + def.name });
        }
      }
    }
  }

  private turn() {
    const { cards, rules } = this.pack;
    const { followUp } = this.state;
    if (!followUp) this.cardPlays();
    for (const p of this.allies) {
      if (p.ready)
        this.offer({
          kind: 'activate',
          piece: p.id,
          cell: p.cell,
          label: 'Activate ' + cardById(cards, p.card).name,
        });
    }
    this.offer({
      kind: 'pass',
      label: followUp ? 'Skip order' : rules.turns === 'full' ? 'End turn' : 'Pass',
    });
  }

  private tactic(def: Card) {
    const { map, cards } = this.pack;
    const { effect, id: card, name: label } = def;
    if (effect === 'cargo' || effect === 'lockdown') {
      if (effect === 'cargo' && !this.canGenerate) return;
      const homes = new Set(Object.values(map.deployment).flat());
      const destinations = new Set<Cell>();
      for (const p of this.allies) {
        const source = cardById(cards, p.card);
        if (!mobile(source) || (effect === 'cargo' && source.faction !== def.faction)) continue;
        for (const cell of neighbors(map, p.cell)) {
          if (!this.empty(cell)) continue;
          if (
            effect === 'lockdown' &&
            (homes.has(cell) || map.tiles[cell] === 'objective' || map.tiles[cell] === 'relay')
          )
            continue;
          destinations.add(cell);
        }
      }
      for (const cell of destinations) this.offer({ kind: 'tactic', card, label, cell });
      return;
    }
    for (const p of this.allies) {
      const target = cardById(cards, p.card);
      const repair = effect === 'heal' && p.hp < target.hp;
      const equip =
        (effect === 'spread' || effect === 'homing') &&
        mobile(target) &&
        target.atk > 0 &&
        p.module !== effect;
      if (repair || equip) this.offer({ kind: 'tactic', card, label, cell: p.cell, target: p.id });
    }
  }

  private activation(a: Activation) {
    const p = pieceById(this.state, a.piece);
    const piece = p.id,
      cell = p.cell;
    const def = cardById(this.pack.cards, p.card);
    if (a.ap === 0 && this.pack.rules.facing && p.facing) {
      for (const facing of Object.keys(compass) as Facing[]) {
        this.offer({ kind: 'face', piece, cell, facing, label: 'Face ' + compass[facing] });
      }
      return;
    }
    if (a.ap > 0) {
      if (!a.moved && def.mov > 0) {
        const budget = Math.max(1, def.mov - Number(!!a.slowed));
        const routes = paths(this.pack.map, this.obstacles, cell, budget, def.effect === 'hover');
        for (const [cell, path] of routes)
          this.offer({ kind: 'move', piece, cell, path, label: 'Move' });
      }
      if (!a.attacked && def.atk > 0) this.attacks(a, def, p);
      if (!a.ability) this.ability(p, def);
      if (!a.guarded && !p.guard) this.offer({ kind: 'guard', piece, cell, label: 'Guard' });
    }
    this.offer({ kind: 'finish', piece, cell, label: 'Finish activation' });
  }

  private ability(p: Piece, def: Card) {
    const { map, cards } = this.pack;
    const { effect } = def;
    const piece = p.id;
    if (effect === 'generate' && p.charges && this.canGenerate && this.player.cp >= 1) {
      for (const cell of neighbors(map, p.cell)) {
        if (this.empty(cell))
          this.offer({
            kind: 'ability',
            piece,
            cell,
            label: 'Create ' + cardById(cards, def.creates!).name + ' · 1 CP',
          });
      }
    } else if (effect === 'brace') {
      this.offer({ kind: 'ability', piece, cell: p.cell, label: 'Brace' });
    } else if (effect === 'mark') {
      for (const enemy of this.enemies) {
        if (
          enemy.marked === p.owner ||
          distance(map, p.cell, enemy.cell) > 3 ||
          !visible(map, this.state.blocked, p.cell, enemy.cell)
        )
          continue;
        this.offer({ kind: 'ability', piece, cell: enemy.cell, target: enemy.id, label: 'Mark' });
      }
    } else if (effect === 'protect' || effect === 'repair') {
      for (const ally of this.allies) {
        if (distance(map, p.cell, ally.cell) !== 1) continue;
        const card = cardById(cards, ally.card);
        if (effect === 'protect' ? !mobile(card) || ally.guard : ally.hp >= card.hp) continue;
        this.offer({
          kind: 'ability',
          piece,
          cell: ally.cell,
          target: ally.id,
          label: effect === 'protect' ? 'Protect' : 'Repair',
        });
      }
    }
  }

  private attacks(a: Activation, def: Card, p: Piece) {
    const { map, cards } = this.pack;
    const { blocked } = this.state;
    const homing = p.module === 'homing';
    const ignoreCover = homing || (def.effect === 'rush' && a.moved === 1);
    const range = def.rng + Number(homing) + Number(!!a.braced);
    for (const enemy of this.enemies) {
      const { id: target, cell } = enemy;
      if (distance(map, p.cell, cell) > range || !visible(map, blocked, p.cell, cell)) continue;
      const cover = !ignoreCover && map.tiles[cell] === 'cover';
      const power = def.atk + Number(enemy.marked === p.owner);
      const angle = this.pack.rules.facing ? aspectModifier(enemy, p.cell, map.width) : 0;
      const damage = Math.max(
        1,
        power + angle - cardById(cards, enemy.card).arm - Number(cover) - Number(!!enemy.guard),
      );
      const automatic = autoGuardApplies(this.pack, this.state, enemy, damage);
      const shot: Omit<Action, 'id'> = {
        kind: 'attack',
        piece: p.id,
        target,
        cell,
        damage: damage - Number(automatic),
        label: 'Attack ' + cardById(cards, enemy.card).name,
      };
      if (automatic) shot.autoGuard = true;
      const splash =
        p.module === 'spread'
          ? this.enemies.filter(
              (secondary) =>
                distance(map, cell, secondary.cell) === 1 &&
                visible(map, blocked, p.cell, secondary.cell),
            )
          : [];
      if (!splash.length) this.offer(shot);
      for (const secondary of splash) this.offer({ ...shot, secondary: secondary.id });
    }
  }

  private reactions(pending: Pending) {
    const { cards, map } = this.pack;
    const { target, damage } = pending;
    const defender = pieceById(this.state, target);
    const cell = defender.cell;
    if (!this.player.reacted) {
      for (const card of new Set(this.player.hand)) {
        const def = cardById(cards, card);
        if (def.effect === 'cover' && def.cost <= this.player.cp)
          this.offer({
            kind: 'react',
            card,
            cell,
            target,
            damage: Math.max(1, damage - 2),
            label: def.name,
          });
      }
      for (const ally of this.allies) {
        if (
          !defender.guard &&
          cardById(cards, ally.card).effect === 'link' &&
          distance(map, cell, ally.cell) === 1
        ) {
          this.offer({
            kind: 'react',
            piece: ally.id,
            cell,
            target,
            damage: Math.max(1, damage - 1),
            label: 'Shield link',
          });
        }
      }
    }
    this.offer({ kind: 'decline', cell, target, damage, label: 'Decline' });
  }
}
