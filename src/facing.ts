import type { Cell, Facing, Pack, Piece } from './types';

export const compass: Record<Facing, string> = { N: 'North', E: 'East', S: 'South', W: 'West' };
export type Aspect = 'front' | 'side' | 'rear';

/** Keep the ordinary duel's rules and recording identity untouched. */
export function directionalPack(base: Pack): Pack {
  if (base.rules.facing) return base;
  return {
    ...base,
    rules: { ...base.rules, id: base.rules.id + '.facing', version: '1', facing: true },
  };
}

// North is increasing rank. Attack direction is measured from the defender.
export function aspect(piece: Piece, attackerCell: Cell, width: number): Aspect | undefined {
  if (!piece.facing) return;
  const dx = (attackerCell % width) - (piece.cell % width);
  const dy = Math.floor(attackerCell / width) - Math.floor(piece.cell / width);
  const vertical = piece.facing === 'N' || piece.facing === 'S';
  const along = vertical ? dy : dx;
  const across = vertical ? dx : dy;
  if (Math.abs(along) <= Math.abs(across)) return 'side';
  const positive = piece.facing === 'N' || piece.facing === 'E';
  return along > 0 === positive ? 'front' : 'rear';
}

export function aspectModifier(piece: Piece, attackerCell: Cell, width: number): number {
  const direction = aspect(piece, attackerCell, width);
  return direction === 'front' ? -1 : direction === 'rear' ? 2 : direction === 'side' ? 1 : 0;
}
