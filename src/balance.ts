import type { Pack, Piece, Position } from './types';

// The skirmish resolver owns the recording key. Apply the corresponding rules
// to a copy, preserving the installed definitions for other games and replays.
export function balancedPack(pack: Pack): Pack {
  const { id, rules, map } = pack;
  const windward = id === 'command.cloudbreak' && map.id === 'windward-span';
  const relay = id === 'stargazer.foundations' && map.id === 'relay-07';
  if (
    (!relay && !windward) ||
    rules.turns !== 'full' ||
    rules.facing ||
    !rules.id.startsWith('command.duel.skirmish.')
  ) {
    throw Error('Balance requires a bundled Full Command skirmish with standard armor.');
  }
  const opening = { ...rules, balance: true as const };
  if (!windward || rules.elimination) return { ...pack, rules: opening };

  // Only columns B, C, E and F accept deployments. All original terrain and
  // movement routes are still available once the pieces are on the board.
  const deployment = Object.fromEntries(
    Object.entries(map.deployment).map(([seat, home]) => [
      seat,
      home.filter((cell) => [1, 2, 4, 5].includes(cell % map.width)),
    ]),
  );
  return { ...pack, rules: opening, map: { ...map, deployment } };
}

export function openingBonus(pack: Pack): number {
  if (!pack.rules.balance || pack.rules.elimination) return 0;
  return pack.map.id === 'windward-span' ? 2 : 1;
}

// Evaluate a direct shot after ordinary modifiers, but before defense cards.
// An existing Guard already protects the target. Save this charge for later.
export function autoGuardApplies(
  pack: Pack,
  view: Position,
  target: Piece,
  damage: number,
): boolean {
  return (
    !!pack.rules.balance &&
    !!pack.rules.elimination &&
    !view.autoGuardUsed &&
    target.owner !== view.first &&
    !target.guard &&
    damage >= 2
  );
}
