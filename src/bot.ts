import { cardById } from './rules/cards';
import { required } from './required';
import { autoGuardApplies } from './balance';
import { aspectModifier } from './facing';
import { hitPoints } from './rules/elimination';
import { distance, objectives, paths, visible } from './geometry';
import type { Action, Cell, Decision, Observation, Pack, Piece } from './types';

import { adaptiveStep, type Difficulty } from './opponents';
export type { Difficulty } from './opponents';

/** Choose from the deciding seat's observation. Studies can run the same
 * forecasting policy on both the original and playtest Full Command rules. */
export function choose(
  pack: Pack,
  view: Observation,
  difficulty: Difficulty = 'standard',
  forecast = !!pack.rules.balance,
): Action {
  const first = view.legal[0];
  if (view.self !== view.decision || !first || view.outcome) {
    throw new Error('No decision for this seat');
  }
  if (view.legal.length === 1) return first;

  const { map, cards, rules } = pack;
  const { self, pieces, activation, pending, legal, blocked } = view;
  const style = difficulty === 'adaptive' ? adaptiveStep(pack, view, self).level : difficulty;
  const standard = style !== 'easy';
  const attack = style === 'aggressive';
  const defend = style === 'defensive';
  const secure = style === 'objective';
  const exploit = style === 'opportunist';
  const me = required(view.players[self], 'deciding player');
  const allies = pieces.filter((p) => p.owner === self);
  const enemies = pieces.filter((p) => p.owner !== self);
  const piece = (id: string) => pieces.find((p) => p.id === id)!;
  const goals = rules.elimination ? [] : objectives(map);
  const holds = (p: Piece) => goals.includes(p.cell) && cardById(cards, p.card).mov > 0;
  const finalRound = view.round === rules.rounds;
  const lastScore = finalRound && !rules.elimination;
  const plan =
    (forecast || attack || defend || secure || exploit) && standard && rules.turns === 'full';
  // When acting second, our next exposure is after the round boundary.
  // Guard, modules and Lockdown expire. Slowed and Disrupted persist.
  const lastSide = plan && view.passes > 0 && !pending;
  const nextObstacles = lastSide ? pieces.map((p) => p.cell) : undefined;
  const obstacles = [...blocked, ...pieces.map((p) => p.cell)];
  const dist = (a: Cell, b: Cell) => distance(map, a, b);
  const sight = (a: Cell, b: Cell) => visible(map, blocked, a, b);

  // Passing after the opponent locks in this score without exposing another unit.
  if (standard && view.passes && !activation && !pending) {
    const their = Object.values(view.players).find((p) => p.id !== self)!;
    const ours = me.vp + allies.filter(holds).length;
    const theirs = their.vp + enemies.filter(holds).length;
    const ahead = rules.elimination
      ? finalRound && (allies.length - enemies.length || hitPoints(allies) - hitPoints(enemies)) > 0
      : ours > theirs && (finalRound || ours >= rules.goal);
    if (ahead) {
      return legal.find((a) => a.kind === 'pass')!;
    }
  }

  // Project a single activation from public terrain. A disrupted unit can shoot
  // or move, so movement must never extend its threat radius.
  const routes = new Map<Piece, Map<Cell, Cell[]>>();
  function moves(p: Piece) {
    if (!routes.has(p)) {
      const c = cardById(cards, p.card);
      const slowed = p.slowed === true || (activation?.piece === p.id && activation.slowed);
      const terrain = nextObstacles && p.owner !== self ? nextObstacles : obstacles;
      routes.set(
        p,
        paths(
          map,
          terrain,
          p.cell,
          c.mov ? Math.max(1, c.mov - Number(!!slowed)) : 0,
          c.effect === 'hover',
        ),
      );
    }
    return routes.get(p)!;
  }

  const threats = new Map<Cell, number>();
  function danger(cell: Cell) {
    if (!standard || (lastSide && finalRound)) return 0;
    if (!threats.has(cell)) {
      let risk = 0;
      for (const p of enemies) {
        const c = cardById(cards, p.card);
        if ((!lastSide && !p.ready) || !c.atk) continue;
        const range = c.rng + Number(!lastSide && p.module === 'homing');
        const canHit = (from: Cell) =>
          from !== cell &&
          dist(from, cell) <= range &&
          visible(map, lastSide ? [] : blocked, from, cell);
        if (canHit(p.cell)) risk += c.atk;
        else if (!p.disrupted && [...moves(p).keys()].some(canHit)) risk += 0.6 * c.atk;
      }
      threats.set(cell, risk);
    }
    return threats.get(cell)!;
  }

  // Long-range routing ignores temporary unit congestion. Legal moves below
  // already respect every occupied tile, wall, discount and movement penalty.
  // Hunt the nearest enemy in elimination. When the field is empty, stage
  // near the relay for income instead of chasing unscored objectives.
  const targets = !rules.elimination
    ? goals
    : enemies.length
      ? enemies.map((p) => p.cell)
      : objectives(map).filter((c) => map.tiles[c] === 'relay');
  const lanes = targets.map((cell) => {
    const routes = paths(map, blocked, cell, map.tiles.length);
    const steps = (from: Cell) =>
      from === cell ? 0 : (routes.get(from)?.length ?? map.tiles.length);
    return { cell, steps, holder: pieces.find((p) => p.cell === cell) };
  });
  const assigned = new Map<Piece, Cell>();
  for (const p of allies) {
    if (!cardById(cards, p.card).mov || !lanes.length) continue;
    const nearest = lanes.reduce((a, b) => (a.steps(p.cell) <= b.steps(p.cell) ? a : b));
    assigned.set(p, nearest.cell);
  }

  function position(cell: Cell, mov: number, actor?: Piece) {
    if (rules.elimination) {
      const nearest = Math.min(map.width + map.height, ...lanes.map((l) => l.steps(cell)));
      const support = map.tiles[cell] === 'relay' && !finalRound && mov ? (secure ? 29 : 5) : 0;
      const cover = map.tiles[cell] === 'cover' ? (defend ? 15 : 3) : 0;
      return (
        32 -
        nearest * (attack ? 8 : 4) +
        support +
        cover -
        danger(cell) * (defend ? 4 : attack ? 0.5 : 2)
      );
    }
    if (goals.includes(cell) && mov)
      return (
        (secure ? 176 : attack ? 82 : 115) + (map.tiles[cell] === 'relay' && !finalRound ? 5 : 0)
      );
    let best = -map.tiles.length * 5;
    for (const lane of lanes) {
      const n = lane.steps(cell);
      const friends = allies.filter((p) => p !== actor && assigned.get(p) === lane.cell).length;
      const base = lane.holder?.owner === self && lane.holder !== actor ? 8 : 30;
      const relay = map.tiles[lane.cell] === 'relay' ? 3 : 0;
      const value = base + relay - 5 * n + (n <= mov ? 5 : 0);
      best = Math.max(best, value - (standard ? friends * 9 : 0));
    }
    return (
      best +
      (map.tiles[cell] === 'cover' ? (defend ? 16 : 3) : 0) -
      danger(cell) * (defend ? 4 : attack ? 0.25 : 1.6)
    );
  }

  function hit(p: Piece, damage: number) {
    const kill = damage >= p.hp;
    const bonus = attack
      ? 17 + Math.min(p.hp, damage) * 6
      : exploit
        ? kill
          ? 85
          : 4 * (cardById(cards, p.card).hp - p.hp)
        : secure && holds(p)
          ? 48
          : 0;
    return (
      10 +
      bonus +
      Math.min(p.hp, damage) * 9 +
      (kill ? 32 : 0) +
      (p.ready && standard ? 8 : 0) +
      (holds(p) ? (kill ? 50 : 13) : 0)
    );
  }

  // Estimates rank potential follow-ups only. Attack and reaction choices use
  // the actual values supplied by the engine, including the one-damage floor.
  function shot(p: Piece, from: Cell, brace = false, mark?: string) {
    const c = cardById(cards, p.card);
    if (!c.atk) return 0;
    const homing = p.module === 'homing';
    const rush = c.effect === 'rush' && dist(from, p.cell) === 1;
    const range = c.rng + Number(homing) + Number(brace);
    let best = 0;
    for (const target of enemies) {
      if (dist(from, target.cell) > range || !sight(from, target.cell)) continue;
      const cover = map.tiles[target.cell] === 'cover' && !homing && !rush;
      const marked = target.marked === self || mark === target.id;
      const angle = rules.facing ? aspectModifier(target, from, map.width) : 0;
      const damage = Math.max(
        1,
        c.atk +
          Number(marked) +
          angle -
          cardById(cards, target.card).arm -
          Number(cover) -
          Number(!!target.guard),
      );
      // Score a hypothetical move/brace/mark as the next shot. This does
      // not spend the shared charge. Real attacks already include the bonus.
      const direct = plan && autoGuardApplies(pack, view, target, damage) ? damage - 1 : damage;
      const splash =
        p.module === 'spread'
          ? Math.max(
              0,
              ...enemies
                .filter((e) => dist(e.cell, target.cell) === 1 && sight(from, e.cell))
                .map((e) => hit(e, 1)),
            )
          : 0;
      best = Math.max(best, hit(target, direct) + splash);
    }
    return best;
  }

  function advance(p: Piece, to: Cell) {
    const mov = cardById(cards, p.card).mov;
    return position(to, mov, p) - position(p.cell, mov, p);
  }

  function priority(p: Piece) {
    if (!standard) return 25 + cardById(cards, p.card).atk * 3;
    const effect = cardById(cards, p.card).effect;
    let best = shot(p, p.cell, !p.disrupted && effect === 'brace');
    for (const to of moves(p).keys()) {
      best = Math.max(best, advance(p, to) + (p.disrupted ? 0 : shot(p, to)));
    }
    // Avoid spending a whole turn on an uncontested guard that expires before
    // any enemy can act. Keep useful support activations available.
    if (!best && (lastSide || !danger(p.cell))) {
      const supply =
        effect === 'generate' &&
        p.charges &&
        me.cp &&
        !lastScore &&
        allies.length < rules.cap &&
        allies.filter((a) => cardById(cards, a.card).type === 'token').length < rules.tokenCap;
      const assist = allies.some(
        (a) =>
          dist(a.cell, p.cell) === 1 &&
          ((effect === 'repair' && a.hp < cardById(cards, a.card).hp) ||
            (effect === 'protect' && !lastSide && danger(a.cell))),
      );
      const mark =
        effect === 'mark' &&
        enemies.some((e) => dist(p.cell, e.cell) <= 3 && sight(p.cell, e.cell));
      if (!supply && !assist && !mark) return -1;
    }
    return 6 + best + Math.min(danger(p.cell), p.hp) * 4;
  }

  const reserve =
    standard &&
    !lastSide &&
    !me.reacted &&
    view.hand.some((id) => cardById(cards, id).effect === 'cover') &&
    allies.some((p) => danger(p.cell) >= 2);
  function deployment(a: Action) {
    const c = cardById(cards, a.card!);
    if (lastScore && !goals.includes(a.cell!)) return -1;
    if (rules.elimination && finalRound) {
      // Material beats HP at the limit, so buy two bodies when possible.
      const pair =
        allies.length + 1 < rules.cap &&
        view.hand.some(
          (id, i) =>
            i !== view.hand.indexOf(c.id) &&
            cardById(cards, id).type !== 'tactic' &&
            cardById(cards, id).cost <= me.cp - c.cost,
        );
      return 28 + (pair ? 16 : 0) + c.hp + c.arm - danger(a.cell!) * 2;
    }
    if (!standard) return 20 + c.hp + position(a.cell!, c.mov) * 0.5;
    const spare = me.cp - c.cost;
    const pair =
      allies.length + 1 < rules.cap &&
      view.hand.some(
        (id, i) =>
          i !== view.hand.indexOf(c.id) &&
          cardById(cards, id).mov &&
          cardById(cards, id).cost <= spare,
      );
    const mobility = c.mov ? c.mov * 4 + c.rng * 2 + c.atk * 3 : -7;
    const crowded = c.type === 'structure' && allies.some((p) => !cardById(cards, p.card).mov);
    const placement = position(a.cell!, c.mov) * (c.mov ? 0.8 : -0.15);
    const value =
      10 +
      placement +
      mobility +
      c.hp +
      2 * c.arm -
      c.cost +
      (pair ? 10 : 0) -
      (crowded ? 22 : 0) -
      (reserve && !spare ? 26 : 0);
    const preference = attack
      ? 6 * c.atk + 2 * c.rng
      : defend
        ? 4 * c.hp + 7 * c.arm + (c.effect === 'protect' || c.effect === 'repair' ? 8 : 0)
        : secure
          ? 6 * c.mov + (pair ? 12 : 0)
          : exploit
            ? 4 * c.rng + (pair ? 6 : 0)
            : 0;
    const result = value + preference;
    return rules.elimination && !allies.length ? Math.max(1, result) : result;
  }

  function heal(target: Piece) {
    const hp = Math.min(2, cardById(cards, target.card).hp - target.hp);
    if (hp <= 0) return -1;
    return (
      (defend ? 25 : 12) * hp +
      (holds(target) ? 15 : 0) +
      (danger(target.cell) >= target.hp ? 40 : 0)
    );
  }

  function tactic(a: Action) {
    const c = cardById(cards, a.card!);
    if (c.effect === 'heal') return heal(piece(a.target!));
    if (c.effect === 'cargo') {
      const spot = position(a.cell!, cardById(cards, c.creates!).mov);
      return lastScore && !goals.includes(a.cell!) ? -1 : 15 + spot;
    }
    if (!standard) return -1;
    if (c.effect === 'lockdown') {
      if (lastSide) return -1;
      // Screen a vulnerable unit or scorer from direct fire. Penalize cutting
      // off our own ready shooters along the same line.
      const wall = [...blocked, a.cell!];
      function interrupted(attackers: Piece[], targets: Piece[]) {
        let value = 0;
        for (const p of attackers) {
          const gun = cardById(cards, p.card);
          if (!p.ready || !gun.atk) continue;
          for (const t of targets) {
            if (
              dist(p.cell, t.cell) > gun.rng + Number(p.module === 'homing') ||
              !sight(p.cell, t.cell) ||
              visible(map, wall, p.cell, t.cell)
            )
              continue;
            const damage = Math.max(1, gun.atk - cardById(cards, t.card).arm - Number(!!t.guard));
            value = Math.max(value, 12 + (holds(t) ? 20 : 0) + (damage >= t.hp ? 40 : 0));
          }
        }
        return value;
      }
      let deny = interrupted(enemies, allies);
      // Deny a route to an empty objective only when no alternate path exists.
      for (const enemy of enemies) {
        const card = cardById(cards, enemy.card);
        if (!enemy.ready || !card.mov || holds(enemy)) continue;
        const reachable = goals.filter((g) => moves(enemy).has(g));
        if (!reachable.length) continue;
        const budget = Math.max(1, card.mov - Number(!!enemy.slowed));
        const after = paths(
          map,
          [...obstacles, a.cell!],
          enemy.cell,
          budget,
          card.effect === 'hover',
        );
        if (reachable.every((g) => !after.has(g))) deny = 72;
      }
      return deny - interrupted(allies, enemies) - (reserve && me.cp === c.cost ? 20 : 1);
    }
    if (c.effect === 'spread' || c.effect === 'homing') {
      const target = piece(a.target!);
      if (!target.ready || target.module) return -1;
      const boosted = shot({ ...target, module: c.effect }, target.cell);
      if (boosted > shot(target, target.cell)) return 11 + boosted;
    }
    return -1;
  }

  function score(a: Action): number {
    const actor = a.piece ? piece(a.piece) : undefined;
    const follow = standard && activation && activation.ap > 1 && !activation.attacked;
    switch (a.kind) {
      case 'pass':
      case 'finish':
      case 'decline':
        return 0;
      case 'face': {
        // Prefer protection against nearby ready shooters. Preserve orientation
        // when no visible threat distinguishes the available choices.
        const defender = { ...actor!, facing: required(a.facing, 'facing direction') };
        let value = actor!.facing === a.facing ? 0.01 : 0;
        for (const enemy of enemies) {
          const gun = cardById(cards, enemy.card);
          if (!gun.atk || !sight(enemy.cell, defender.cell)) continue;
          const steps = dist(enemy.cell, defender.cell);
          const inRange = steps <= gun.rng + Number(enemy.module === 'homing');
          const urgency = (enemy.ready ? 3 : 1) * (inRange ? 3 : 1);
          value -= (aspectModifier(defender, enemy.cell, map.width) * gun.atk * urgency) / steps;
        }
        return value;
      }
      case 'react': {
        const hp = piece(pending!.target).hp;
        const saved = Math.min(hp, pending!.damage) - Math.min(hp, a.damage!);
        return saved > 0 ? 10 * saved - Number(!!a.card) : -1;
      }
      case 'deploy':
        return deployment(a);
      case 'activate':
        return priority(actor!);
      case 'tactic':
        return tactic(a);
      case 'attack': {
        const secondary = a.secondary ? hit(piece(a.secondary), 1) : 0;
        // A shot before movement can clear a scoring tile for the second AP.
        const entry =
          follow &&
          !activation.moved &&
          a.damage! >= piece(a.target!).hp &&
          goals.includes(a.cell!) &&
          dist(actor!.cell, a.cell!) === 1;
        return hit(piece(a.target!), a.damage!) + secondary + (entry ? 75 : 0);
      }
      case 'move':
        return advance(actor!, a.cell!) + (follow ? shot(actor!, a.cell!) : 0);
      case 'guard':
        return lastSide ? -1 : 1 + Math.min(6, danger(actor!.cell)) * (defend ? 5 : 1);
      case 'ability': {
        const p = actor!;
        const c = cardById(cards, p.card);
        switch (c.effect) {
          case 'repair':
            return heal(piece(a.target!));
          case 'generate':
            return lastScore && !goals.includes(a.cell!)
              ? -1
              : 24 + position(a.cell!, cardById(cards, c.creates!).mov);
          case 'protect':
            return lastSide ? -1 : 2 + (defend ? 12 : 5) * danger(piece(a.target!).cell);
          case 'mark':
            return follow ? shot(p, p.cell, false, a.target) + 1 : 3;
          case 'brace': {
            const braced = follow ? shot(p, p.cell, true) : 0;
            return lastSide && !braced ? -1 : 2 + braced;
          }
          default:
            return -1;
        }
      }
    }
  }

  // Row-major path enumeration favors one end of the map. Break equal moves
  // by forward progress from our deployment area, then by column.
  const home = required(map.deployment[self], 'deployment area');
  const forward =
    home.reduce((s, cell) => s + cell, 0) / home.length < map.tiles.length / 2 ? 1 : -1;
  const order = (cell: Cell) =>
    forward * Math.floor(cell / map.width) * map.width - (cell % map.width);
  let choice = first,
    best = -Infinity;
  for (const a of legal) {
    let value = score(a);
    // Easy is intentionally less precise but reproducible from the same view.
    if (!standard && value > 0 && !pending && a.kind !== 'face') {
      let salt = view.revision;
      for (const ch of a.id) salt = Math.imul(salt ^ ch.charCodeAt(0), 16777619);
      value += (salt >>> 0) % 10;
    }
    const tie =
      standard &&
      value === best &&
      a.kind === choice.kind &&
      a.cell !== undefined &&
      choice.cell !== undefined &&
      order(a.cell) > order(choice.cell);
    if (value > best || tie) {
      choice = a;
      best = value;
    }
  }
  return choice;
}

export interface Usage {
  inputTokens?: number;
  outputTokens?: number;
  costUsd?: number;
}
export type Provider = (view: Observation, signal: AbortSignal) => unknown;
export type Fallback = 'invalid' | 'stale' | 'timeout' | 'error';
export interface DecisionResult {
  decision: Decision;
  elapsedMs: number;
  fallback?: Fallback;
  usage?: Usage;
}

function freeze<T>(value: T): T {
  if (value && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const child of Object.values(value)) freeze(child);
  }
  return value;
}

function record(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && Object.getPrototypeOf(value) === Object.prototype
  );
}

// Only copy opt-in numeric counters. Never persist raw replies or provider errors.
function readUsage(value: unknown): Usage | undefined {
  if (!record(value)) return;
  const usage: Usage = {};
  for (const key of ['inputTokens', 'outputTokens', 'costUsd'] as const) {
    const n = value[key];
    if (
      typeof n === 'number' &&
      Number.isFinite(n) &&
      n >= 0 &&
      (key === 'costUsd' || Number.isSafeInteger(n))
    ) {
      usage[key] = n;
    }
  }
  return Object.keys(usage).length ? usage : undefined;
}

/** One bounded attempt. Apply must still validate this revision against live state. */
export async function decide(
  view: Observation,
  provider: Provider,
  timeoutMs = 1000,
): Promise<DecisionResult> {
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 60_000)
    throw new RangeError('Invalid deadline');
  const request = freeze(structuredClone(view));
  const { self: seat, revision, legal } = request;
  const escape =
    legal.find(
      (a) => a.kind === (request.pending ? 'decline' : request.activation ? 'finish' : 'pass'),
    ) ??
    legal.find(
      (a) => a.kind === 'face' && a.facing === request.pieces.find((p) => p.id === a.piece)?.facing,
    );
  if (!escape || request.decision !== seat || request.outcome)
    throw new Error('No decision for this seat');
  const controller = new AbortController();
  const start = performance.now();
  const elapsed = () => performance.now() - start;
  const fail = (fallback: Fallback): DecisionResult => {
    if (fallback === 'timeout') controller.abort();
    return { decision: { seat, revision, action: escape.id }, elapsedMs: elapsed(), fallback };
  };
  const expired = Symbol();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<symbol>((resolve) => {
    timer = setTimeout(() => resolve(expired), timeoutMs);
  });
  try {
    const reply = await Promise.race([provider(request, controller.signal), deadline]);
    // A synchronous adapter can delay timer dispatch. Late output still loses.
    if (reply === expired || elapsed() >= timeoutMs) return fail('timeout');
    if (
      !record(reply) ||
      !Number.isSafeInteger(reply['revision']) ||
      reply['seat'] !== seat ||
      Object.keys(reply).some((key) => !['seat', 'revision', 'action', 'usage'].includes(key))
    ) {
      return fail('invalid');
    }
    if (reply['revision'] !== revision) return fail('stale');
    const selected = legal.find((a) => a.id === reply['action']);
    if (!selected) return fail('invalid');
    const usage = readUsage(reply['usage']);
    return {
      decision: { seat, revision, action: selected.id },
      elapsedMs: elapsed(),
      ...(usage && { usage }),
    };
  } catch {
    return fail(elapsed() >= timeoutMs ? 'timeout' : 'error');
  } finally {
    clearTimeout(timer);
  }
}
