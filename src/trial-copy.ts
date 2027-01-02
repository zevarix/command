import type { Pack } from './types';

export const secondSeat = (first: string) => (first === 'A' ? 'B' : 'A');

export function trialCopy(pack: Pack, elimination: boolean, first?: string) {
  const seat = first ? 'Seat ' + secondSeat(first) + ' goes second and' : 'The second player';
  if (elimination)
    return (
      seat +
      ' gets one automatic Guard for the entire match. The first direct shot dealing 2+ damage to an unguarded unit loses 1 damage before reactions. No CP bonus. Splash is unchanged.'
    );
  const wind = pack.id === 'command.cloudbreak';
  return (
    seat +
    ' starts with ' +
    (wind ? 7 : 6) +
    ' CP instead of 5. Opening only.' +
    (wind
      ? ' Both sides deploy in columns B, C, E and F throughout the match. Movement stays unrestricted by column.'
      : '')
  );
}
