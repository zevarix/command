import type { Event } from './types';

export type Cue =
  | 'select'
  | 'deploy'
  | 'move'
  | 'guard'
  | 'attack'
  | 'impact'
  | 'destroy'
  | 'ability'
  | 'react'
  | 'pass'
  | 'turn'
  | 'round'
  | 'victory'
  | 'defeat'
  | 'draw';

export function scoreFor(round: number): 'array' | 'burn' {
  return round >= 6 ? 'burn' : 'array';
}

/** One accepted order (possibly including activation) or one forward replay step. */
export function cuesFor(events: readonly Event[], seat: string): Cue[] {
  const result = events.find((e) => e.kind === 'result');
  if (result) {
    // Version 1 records the verdict in the public result line. A spectator
    // celebrates either winner. Never derive a winner from who passed last.
    const verdict = result.text.split(' · ', 1)[0];
    if (verdict === 'Draw') return ['draw'];
    if (verdict !== 'A wins' && verdict !== 'B wins') return [];
    const lost = (seat === 'A' || seat === 'B') && seat !== verdict[0];
    return [lost ? 'defeat' : 'victory'];
  }

  const kinds = new Set(events.map((e) => e.kind));
  if (kinds.has('round')) return ['round'];

  // An announced attack can wait for the defender. Only play the hit when
  // damage is public, coalescing all hits and casualties from the same shot.
  const combat: Cue[] = [];
  if (kinds.has('attack')) combat.push('attack');
  else if (kinds.has('react')) combat.push('react');
  if (kinds.has('defeat')) combat.push('destroy');
  else if (kinds.has('damage')) combat.push('impact');
  if (combat.length) return combat;

  if (kinds.has('deploy') || kinds.has('generate')) return ['deploy'];
  if (kinds.has('move')) return ['move'];
  if (kinds.has('guard')) return ['guard'];
  if (kinds.has('ability') || kinds.has('tactic') || kinds.has('heal')) return ['ability'];
  if (kinds.has('pass')) return ['pass'];
  if (kinds.has('finish')) return ['turn'];
  if (kinds.has('activate')) return ['select'];
  return [];
}
