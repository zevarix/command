import { balancedPack } from './balance';
import { campaignPack, missionName } from './campaign';
import { directionalPack } from './facing';
import { loadManifest } from './manifest';
import { standardPack } from './pack';
import { second } from './second-pack';
import type { Pack } from './types';

export { hasDeployed } from './rules/elimination';
export type TurnMode = 'classic' | 'reinforce' | 'full';
export const turnNames: Record<TurnMode, string> = {
  classic: 'Alternating',
  reinforce: 'Reinforce & Order',
  full: 'Full Command',
};
export interface VictoryOptions {
  mode: 'vp' | 'elimination';
  goal: number;
  rounds: number;
}

export function victoryOptions({ rules }: Pack): VictoryOptions {
  return { mode: rules.elimination ? 'elimination' : 'vp', goal: rules.goal, rounds: rules.rounds };
}

// A bounded suffix keeps the complete mission roster and parent identity.
// Reconstruct from installed definitions. A tape never supplies a rules object.
const suffix =
  /\.skirmish\.(vp|elimination)\.([1-9]\d?)\.([1-9]\d?)(?:\.turns\.(reinforce|full))?(\.balance1)?$/;
function rootId(pack: Pack) {
  return pack.rules.id.replace(/\.facing$/, '').replace(suffix, '');
}
function source(base: Pack, id: string) {
  if (base.id === standardPack.id && base.version === standardPack.version) {
    if (id === standardPack.rules.id) return standardPack;
    const mission = campaignPack(id + '@1');
    if (mission) return mission;
  }
  if (base.id === second.id && base.version === second.version && id === second.rules.id) {
    return loadManifest(second);
  }
  throw Error('Expected a bundled duel or mission.');
}

export function victoryBase(pack: Pack): Pack {
  return source(pack, rootId(pack));
}

export function skirmishMission(pack: Pack) {
  const id = rootId(pack);
  if (id.startsWith('command.duel.orbit.') && pack.rules.id.includes('.skirmish.')) {
    // Rendering a title needs only the descriptor, never a fresh roster.
    return missionName({ ...pack, rules: { ...pack.rules, id } });
  }
  return undefined;
}

function variant(
  base: Pack,
  options: VictoryOptions,
  facing: boolean,
  turns: TurnMode,
  balance: boolean,
) {
  if (turns !== 'classic' && turns !== 'reinforce' && turns !== 'full')
    throw Error('Unknown turn mode.');
  if (
    typeof balance !== 'boolean' ||
    (balance && (turns !== 'full' || facing || base.rules.id !== 'command.duel'))
  ) {
    throw Error('The balance trial needs a bundled Full Command skirmish with standard armor.');
  }
  const { mode, goal, rounds } = options;
  if (
    Object.keys(options).length !== 3 ||
    (mode !== 'vp' && mode !== 'elimination') ||
    !Number.isSafeInteger(goal) ||
    goal < 1 ||
    goal > 30 ||
    !Number.isSafeInteger(rounds) ||
    rounds < 1 ||
    rounds > 20
  ) {
    throw Error('Choose VP or elimination, 1–30 VP and 1–20 rounds.');
  }
  const rules = base.rules;
  // A practice mission is always a distinct skirmish, even with identical goals.
  if (
    turns === 'classic' &&
    rules.id === 'command.duel' &&
    mode === 'vp' &&
    goal === rules.goal &&
    rounds === rules.rounds
  ) {
    return facing ? directionalPack(base) : base;
  }
  // Omitting both the suffix and the field preserves classic replay hashes.
  const id =
    rules.id +
    '.skirmish.' +
    mode +
    '.' +
    goal +
    '.' +
    rounds +
    (turns === 'classic' ? '' : '.turns.' + turns) +
    (balance ? '.balance1' : '');
  const match = {
    ...base,
    rules: {
      ...rules,
      id,
      goal,
      rounds,
      ...(mode === 'elimination' ? { elimination: true } : {}),
      ...(turns === 'classic' ? {} : { turns }),
    },
  };
  if (balance) return balancedPack(match);
  return facing ? directionalPack(match) : match;
}

export function skirmishPack(
  base: Pack,
  options: VictoryOptions,
  turns: TurnMode = base.rules.turns ?? 'classic',
  balance = turns === 'full' && !!base.rules.balance,
): Pack {
  const original = victoryBase(base);
  const chosen = variant(original, options, !!base.rules.facing, turns, balance);
  return base.rules.id === chosen.rules.id ? base : chosen;
}

// A finale with a roster, elimination, reinforce and facing uses 107 characters.
export const maxRulesKeyLength = 107;

export function restoreSkirmish(base: Pack, key: string): Pack | undefined {
  if (typeof key !== 'string' || key.length > maxRulesKeyLength || !key.endsWith('@1')) return;
  const id = key.slice(0, -2).replace(/\.facing$/, '');
  const params = suffix.exec(id);
  if (!params) return;
  const [, mode, goal, rounds, turns = 'classic', trial] = params;
  if (turns !== 'classic' && turns !== 'reinforce' && turns !== 'full') return;
  const original = source(base, id.slice(0, params.index));
  const result = variant(
    original,
    {
      mode: mode === 'vp' ? 'vp' : 'elimination',
      goal: Number(goal),
      rounds: Number(rounds),
    },
    key.endsWith('.facing@1'),
    turns,
    !!trial,
  );
  if (result.rules.id + '@' + result.rules.version === key) return result;
  return undefined;
}
