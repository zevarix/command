import type { Card, Pack } from '../types';

/** Look up a card referenced by a validated pack or game state. */
export function cardById(cards: Pack['cards'], id: string): Card {
  const card = cards[id];
  if (!card || !Object.hasOwn(cards, id)) throw Error('Unknown card ' + id);
  return card;
}
