export const eliminationRule =
  'After both sides deploy, clear the opposing force. At two passes, an empty side loses if it could deploy but passed, or has no reinforcements left. If short on CP or waiting for a draw, it can regroup next round.';
export const eliminationLimit =
  'At the round cap, most pieces wins. Count troops, drones and structures. Break ties by total HP, then draw.';
export const relayRule =
  'Sites award no VP. A mobile piece on the relay still earns +1 CP next round.';

export function eliminationCopy(full: boolean) {
  return full
    ? 'After both sides deploy, an empty side loses at round end if it has no reserves or ended its turn empty despite being able to deploy. A side wiped out after its turn can still reinforce next round.'
    : eliminationRule;
}
