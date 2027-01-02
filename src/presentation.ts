import { standardPack, foundations, manual as originals, type Entry } from './pack';
import type { Card, Pack } from './types';

// Only the current board is bound here. Practice can temporarily use an
// entirely different presentation without changing a paused game or its tape.
export let pack = standardPack;
export let names = foundations.factions;
export let manual: Entry[] = originals;
export let sceneTitle = foundations.mapName;
export function present(content: Pack, mapName?: string) {
  pack = content;
  names = pack.presentation?.factions ?? foundations.factions;
  sceneTitle = mapName ?? pack.presentation?.mapName ?? foundations.mapName;
  manual =
    content.id === standardPack.id && content.rules.id.startsWith('command.duel') && !mapName
      ? originals
      : Object.values(content.cards).map((c) => ({ ...c, role: (c as Entry).role ?? c.type }));
}
export function factionClass(id: string) {
  if (!pack.presentation) return id;
  return id === 'neutral' ? 'neutral' : Object.keys(pack.decks)[0] === id ? 'A' : 'B';
}

// Local, text-free card faces for packs without illustrations. All SVG paths
// and colors are supplied by the game, never taken from the imported file.
const palettes = [
  ['#071827', '#027998', '#83ffdb', '#e6ffed'],
  ['#19142d', '#884049', '#ffb35a', '#fff1bc'],
  ['#101630', '#564787', '#cfadff', '#fff7eb'],
] as const;
export function emblem(c: Card | Entry, side = factionClass(c.faction)) {
  const [night, sky, light, ivory] = palettes[side === 'A' ? 0 : side === 'B' ? 1 : 2];
  const n = Array.from(c.id).reduce((a, s) => (a * 31 + s.charCodeAt(0)) >>> 0, 0);
  const wings = 38 + (n % 43);
  const rig =
    c.type === 'tactic'
      ? '<g fill="none" stroke="' +
        ivory +
        '" stroke-width="3"><circle r="46"/><circle r="34" stroke-dasharray="1 7"/><path d="M0 -65V-34M0 34V65M-65 0H-34M34 0H65"/></g><path fill="' +
        light +
        '" d="M-12 0L0 -22L12 0L0 22Z"/>'
      : c.type === 'structure'
        ? '<path fill="' +
          night +
          '" d="M-64 46L-30 15L-18 15L-12 -63L12 -63L18 15L30 15L64 46Z"/><path fill="' +
          light +
          '" d="M-18 -47L0 -79L18 -47L0 -20Z"/><path fill="' +
          ivory +
          '" d="M0 -79L18 -47L0 -54Z"/>'
        : '<g transform="rotate(' +
          ((n % 31) - 15) +
          ')"><path fill="' +
          night +
          '" stroke="' +
          light +
          '" stroke-width="2" d="M-96 6L0 -' +
          wings +
          'L96 6L28 22L0 55L-28 22Z"/><path fill="' +
          sky +
          '" d="M-96 6L0 -' +
          wings +
          'L-23 5L0 55L-38 14Z"/><path fill="' +
          light +
          '" d="M0 -' +
          wings +
          'L96 6L32 -1L0 55L19 -3Z"/><path fill="' +
          ivory +
          '" d="M0 -' +
          (wings - 9) +
          'L8 2L0 24L-8 2Z"/><path fill="none" stroke="' +
          ivory +
          '" stroke-width="2" d="M-88 5L-28 -6M88 5L28 -6"/></g>';
  const insignia =
    c.type !== 'unit'
      ? ''
      : c.effect === 'repair' || c.effect === 'protect'
        ? '<path d="M-13 0H13M0 -13V13" stroke-width="6" stroke="' + ivory + '"/>'
        : c.rng >= 3
          ? '<circle r="12" stroke-width="3" stroke="' +
            ivory +
            '" fill="none"/><circle r="4" fill="' +
            ivory +
            '"/>'
          : c.arm
            ? '<path d="M0 -14L12 -8L10 6L0 15L-10 6L-12 -8Z" fill="' + ivory + '"/>'
            : '<path d="M-10 3L0 -8L10 3M-10 12L0 1L10 12" stroke="' +
              ivory +
              '" stroke-width="4" fill="none"/>';
  const badge = insignia
    ? '<g transform="translate(349 54)"><circle r="23" stroke="' +
      light +
      '" stroke-width="2" fill="' +
      night +
      '"/>' +
      insignia +
      '</g>'
    : '';
  const clouds = Array.from(
    { length: 8 },
    (_, i) =>
      '<path d="M' +
      ((((n % 83) + i * 101) % 460) - 120) +
      ' ' +
      (58 + ((i * 47) % 120)) +
      'q42 -16 88 -2l100 4h-220Z" fill="' +
      ivory +
      '" opacity=".12"/>',
  ).join('');
  const svg =
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 420 260"><defs><linearGradient id="sky" x2="0" y2="1"><stop stop-color="' +
    night +
    '"/><stop offset=".75" stop-color="' +
    sky +
    '"/><stop offset="1" stop-color="' +
    light +
    '"/></linearGradient></defs><rect width="420" height="260" fill="url(#sky)"/><circle fill="' +
    light +
    '" cx="' +
    (110 + (n % 191)) +
    '" cy="95" r="' +
    (38 + (n % 30)) +
    '" opacity=".68"/>' +
    clouds +
    '<path fill="' +
    night +
    '" opacity=".62" d="M0 190L82 135L120 179L166 150L210 183L298 133L337 155L392 88L420 121V260H0Z"/><path fill="' +
    night +
    '" d="M0 130L58 155L78 150L138 203L255 221L326 183L366 177L420 126V260H0Z"/><g transform="translate(212 106)">' +
    rig +
    '</g>' +
    badge +
    '</svg>';
  return 'data:image/svg+xml,' + encodeURIComponent(svg);
}
