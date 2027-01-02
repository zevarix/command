import { required } from './required';
import type { Observation, Pack, Seat } from './types';

export const opponentNames = {
  easy: 'Cadet',
  standard: 'Tactical',
  aggressive: 'Aggressive',
  defensive: 'Defensive',
  objective: 'Site control',
  opportunist: 'Opportunist',
  adaptive: 'Adaptive',
} as const;

export type Difficulty = keyof typeof opponentNames;
export const isOpponent = (mode: unknown): mode is Difficulty =>
  typeof mode === 'string' && Object.hasOwn(opponentNames, mode);

export const playStyle: Record<Difficulty, string> = {
  easy: 'Favors simple moves and shots. A forgiving first opponent.',
  standard: 'Balances objectives, move-and-fire opportunities and threats.',
  aggressive: 'Closes distance, fields heavy hitters and accepts risk to land shots.',
  defensive: 'Seeks cover, protects threatened pieces and invests in repairs.',
  objective:
    'Prioritizes capturing and clearing sites. In Elimination it values the relay and reserves.',
  opportunist: 'Hunts wounded targets and moves into position for a finishing shot.',
  adaptive:
    'Starts at Cadet. From round 2 it plays Tactical when tied or behind, and Cadet when ahead. Uses VP or, in Elimination, pieces then HP. Resets each match.',
};

// The public position is the entire adaptive state. Reloads, forks and lab
// runs therefore reproduce every tier without consulting a profile or a seed.
export function adaptiveStep(pack: Pack, v: Observation, seat: Seat) {
  if (v.round === 1) return { level: 'easy', why: 'Opening round' } as const;
  const rival = Object.values(v.players).find((p) => p.id !== seat)!;
  let lead = required(v.players[seat], 'player').vp - rival.vp,
    metric = 'VP';
  if (pack.rules.elimination) {
    const compare = (value: (hp: number) => number) =>
      v.pieces.reduce((n, p) => n + (p.owner === seat ? 1 : -1) * value(p.hp), 0);
    lead = compare(() => 1);
    metric = 'pieces';
    if (!lead) {
      lead = compare((hp) => hp);
      metric = 'HP';
    }
  }
  const why =
    lead === 0
      ? 'Tied on ' + metric
      : (lead > 0 ? 'Ahead by ' : 'Behind by ') +
        Math.abs(lead) +
        ' ' +
        (metric === 'pieces' && Math.abs(lead) === 1 ? 'piece' : metric);
  return { level: lead > 0 ? 'easy' : 'standard', why } as const;
}
