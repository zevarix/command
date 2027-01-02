import type { Setup, Seat } from './types';
import { loadManifest, type Manifest, type CardFace, type PreviewFace } from './manifest';
import data from './stargazer/manifest.json' with { type: 'json' };
import cards from './stargazer/cards.json' with { type: 'json' };
import decks from './stargazer/decks.json' with { type: 'json' };
import factions from './stargazer/factions.json' with { type: 'json' };
import designs from './stargazer/designs.json' with { type: 'json' };

// Only bundled content can link to the local illustration set and include a
// preview catalog. No file supplied through the workshop is imported here.
export const foundations: Manifest = { ...data, cards, decks, factions, designs } as Manifest;
export const pack = loadManifest(foundations);
export const standardPack = pack;
export const names = foundations.factions;
export type Entry = PreviewFace & { effect?: CardFace['effect'] };
export const manual: Entry[] = Object.values({ ...foundations.cards, ...foundations.designs });

export function setup(
  seed: number,
  decks = ['response', 'security'],
  first: Seat = seed % 2 ? 'A' : 'B',
): Setup {
  return {
    seed,
    first,
    seats: decks.map((deck, i) => ({
      id: String.fromCharCode(65 + i),
      team: String.fromCharCode(65 + i),
      deck,
    })),
  };
}
