import { neighbors, objectives } from './geometry';
import type { Card, Pack, Terrain } from './types';

export const MAX_MANIFEST_BYTES = 262144;
export const UNIT_EFFECTS = [
  'none',
  'protect',
  'mark',
  'rush',
  'repair',
  'link',
  'brace',
  'hover',
  'slow',
  'disrupt',
] as const;
export const TACTIC_EFFECTS = ['heal', 'cover', 'spread', 'homing', 'cargo', 'lockdown'] as const;
export type CardFace = Card & { role: string };
export type PreviewFace = Omit<CardFace, 'effect'>;
export type Manifest = Omit<Pack, 'cards' | 'presentation'> & {
  format: 'command.pack/1';
  title: string;
  mapName: string;
  factions: Record<string, string>;
  cards: Record<string, CardFace>;
  audio?: 'relay';
  designs?: Record<string, PreviewFace>;
};

const slug = /^[a-z][a-z0-9-]{0,23}$/;
const cardId = /^[A-Z][A-Z0-9]{1,7}$/;
const version = /^\d{1,3}(?:\.\d{1,3}){0,2}$/;
const terrain: Terrain[] = ['floor', 'wall', 'cover', 'objective', 'relay'];
const forbidden = new Set([
  '__proto__',
  'constructor',
  'prototype',
  ...Object.getOwnPropertyNames(Object.prototype),
]);

function check(ok: unknown, path: string, reason: string): asserts ok {
  if (!ok) throw Error(path + ' — ' + reason);
}
function safeKey(key: string) {
  return key.slice(0, 40).replace(/[^A-Za-z0-9_.-]/g, '?');
}
function record(value: unknown, path: string, fields?: string[]) {
  check(
    value !== null &&
      typeof value === 'object' &&
      Object.getPrototypeOf(value) === Object.prototype,
    path,
    'Expected a JSON object',
  );
  for (const key of Object.keys(value)) {
    check(!forbidden.has(key), path, 'Reserved key');
    if (fields) check(fields.includes(key), path + '.' + safeKey(key), 'Unknown field');
  }
}
function list(value: unknown, path: string, min: number, max: number) {
  check(Array.isArray(value), path, 'Expected a list');
  check(
    value.length >= min && value.length <= max,
    path,
    min === max ? 'Expected ' + min + ' entries' : 'Expected ' + min + ' to ' + max + ' entries',
  );
}
function int(value: unknown, path: string, min: number, max: number) {
  check(
    typeof value === 'number' && Number.isSafeInteger(value) && value >= min && value <= max,
    path,
    min === max ? 'Expected ' + min : 'Expected a whole number from ' + min + ' to ' + max,
  );
}
function id(value: unknown, path: string, pattern: RegExp) {
  check(
    typeof value === 'string' &&
      pattern.test(value) &&
      value.split('.').every((part) => !forbidden.has(part)),
    path,
    'Invalid or reserved ID',
  );
}
function text(value: unknown, path: string, max: number, empty = false) {
  check(
    typeof value === 'string' && value.length <= max && (empty || value.trim().length > 0),
    path,
    'Expected ' + (empty ? 0 : 1) + ' to ' + max + ' characters',
  );
  check(
    !/[\p{Cc}\p{Cf}\p{Cs}<>"\\\x60]|(?:javascript|vbscript|data|file|blob|https?):|\/\//iu.test(
      value,
    ),
    path,
    'Use plain text without markup, URLs or control characters',
  );
}

function validateMap(map: Pack['map']) {
  record(map, 'map', ['id', 'version', 'width', 'height', 'tiles', 'deployment']);
  id(map.id, 'map.id', /^[a-z][a-z0-9-]{0,31}$/);
  id(map.version, 'map.version', version);
  int(map.width, 'map.width', 4, 9);
  int(map.height, 'map.height', 4, 9);
  const size = map.width * map.height;
  list(map.tiles, 'map.tiles', size, size);
  for (const [i, tile] of map.tiles.entries())
    check(terrain.includes(tile), 'map.tiles[' + i + ']', 'Unknown terrain');
  const sites = objectives(map);
  check(sites.length >= 1 && sites.length <= 3, 'map.tiles', 'Expected 1 to 3 scoring sites');
  check(
    sites.filter((i) => map.tiles[i] === 'relay').length <= 1,
    'map.tiles',
    'At most one relay',
  );
  record(map.deployment, 'map.deployment', ['A', 'B']);
  const homes = new Set<number>();
  for (const seat of ['A', 'B']) {
    const path = 'map.deployment.' + seat,
      zone = map.deployment[seat];
    check(zone, path, 'Missing deployment zone');
    list(zone, path, 1, map.width);
    for (const [i, cell] of zone.entries()) {
      int(cell, path + '[' + i + ']', 0, size - 1);
      check(!homes.has(cell), path + '[' + i + ']', 'Duplicate or overlapping deployment tile');
      check(
        !sites.includes(cell) && map.tiles[cell] !== 'wall',
        path + '[' + i + ']',
        'Deploy on floor or cover',
      );
      homes.add(cell);
    }
    const reachable = new Set(zone);
    for (const cell of reachable) {
      for (const next of neighbors(map, cell)) if (map.tiles[next] !== 'wall') reachable.add(next);
    }
    for (const n of sites)
      check(reachable.has(n), 'map.tiles[' + n + ']', 'Unreachable from ' + path);
  }
}

function validateCards(m: Manifest, classic: boolean) {
  record(m.factions, 'factions');
  check(
    Object.keys(m.factions).length >= 2 && Object.keys(m.factions).length <= (classic ? 12 : 3),
    'factions',
    'Expected two crews and optional neutral cards',
  );
  for (const [key, name] of Object.entries(m.factions)) {
    id(key, 'factions key', slug);
    text(name, 'factions.' + key, 28);
  }
  const fields = [
    'id',
    'name',
    'faction',
    'type',
    'role',
    'cost',
    'hp',
    'atk',
    'arm',
    'mov',
    'rng',
    'text',
    'flavor',
    'art',
  ];
  const live = [...fields, 'effect', 'creates'];
  function face(c: PreviewFace, key: string, preview = false) {
    const path = preview ? 'designs.' : 'cards.';
    id(key, path + 'key', cardId);
    const at = path + key;
    record(c, at, preview ? fields : live);
    check(c.id === key, at + '.id', 'Must match ' + key);
    id(c.faction, at + '.faction', slug);
    check(Object.hasOwn(m.factions, c.faction), at + '.faction', 'Unknown faction');
    text(c.name, at + '.name', 28);
    text(c.role, at + '.role', 32);
    text(c.text, at + '.text', 280);
    text(c.flavor, at + '.flavor', 100, true);
    check(
      c.art === (classic ? './art/' + key + '.jpg' : ''),
      at + '.art',
      'Only built-in art or the empty fallback is allowed',
    );
    check(
      ['unit', 'token', 'structure', 'tactic'].includes(c.type),
      at + '.type',
      'Unknown card type',
    );
    const token = c.type === 'token',
      tactic = c.type === 'tactic',
      mobile = token || c.type === 'unit';
    int(c.cost, at + '.cost', token ? 0 : 1, token ? 0 : 5);
    int(c.hp, at + '.hp', tactic ? 0 : 1, tactic ? 0 : 9);
    int(c.arm, at + '.arm', 0, tactic ? 0 : 2);
    int(c.mov, at + '.mov', mobile ? 1 : 0, mobile ? 5 : 0);
    for (const s of ['atk', 'rng'] as const)
      int(c[s], at + '.' + s, mobile ? 1 : 0, mobile || (preview && !tactic) ? 5 : 0);
  }
  record(m.cards, 'cards');
  check(
    Object.keys(m.cards).length >= 1 && Object.keys(m.cards).length <= 32,
    'cards',
    'Expected 1 to 32 playable cards',
  );
  for (const [key, c] of Object.entries(m.cards)) {
    face(c, key);
    const effects: readonly string[] =
      c.type === 'structure' ? ['generate'] : c.type === 'tactic' ? TACTIC_EFFECTS : UNIT_EFFECTS;
    check(
      effects.includes(c.effect),
      'cards.' + key + '.effect',
      'Use a supported ' + c.type + ' effect and target pattern',
    );
    const ref = 'cards.' + key + '.creates';
    if (c.effect === 'generate' || c.effect === 'cargo') {
      id(c.creates, ref, cardId);
      const token = m.cards[c.creates!];
      check(
        token?.type === 'token' && token.faction === c.faction,
        ref,
        'Expected a token from the same faction',
      );
    } else check(!Object.hasOwn(c, 'creates'), ref, 'Only generate or cargo can create a token');
  }
  if (m.designs !== undefined) {
    check(classic, 'designs', 'Preview designs are reserved for bundled content');
    record(m.designs, 'designs');
    int(Object.keys(m.designs).length, 'designs count', 0, 100);
    for (const [key, c] of Object.entries(m.designs)) {
      face(c, key, true);
      check(!Object.hasOwn(m.cards, key), 'designs.' + key, 'Already used by a playable card');
    }
  }
}

function validateDecks(m: Manifest, classic: boolean) {
  record(m.decks, 'decks');
  check(Object.keys(m.decks).length === 2, 'decks', 'Expected two decks');
  for (const [key, deck] of Object.entries(m.decks)) {
    id(key, 'decks key', slug);
    const path = 'decks.' + key;
    check(key !== 'neutral' && Object.hasOwn(m.factions, key), path, 'Use a named faction');
    list(deck, path, 4, 24);
    const count = new Map<string, number>();
    let cost = 0,
      pieces = 0,
      units = 0;
    const available = new Set<string>();
    for (const [i, entry] of deck.entries()) {
      const at = path + '[' + i + ']';
      id(entry, at, cardId);
      const c = m.cards[entry];
      check(c, at, 'Unknown card ' + entry);
      check(c.type !== 'token', at, 'Tokens must be created during play');
      check(c.faction === 'neutral' || c.faction === key, at, 'Card belongs to another faction');
      const copies = (count.get(entry) ?? 0) + 1;
      check(copies <= 4, at, 'At most 4 copies of ' + entry);
      count.set(entry, copies);
      cost += c.cost;
      if (c.type === 'unit') {
        units++;
        available.add(c.faction);
      }
      if (c.type !== 'tactic') pieces++;
    }
    check(cost <= 60, path, 'Deck costs ' + cost + ' CP. Maximum 60 CP');
    check(
      pieces >= 2 && units >= 1,
      path,
      'Include at least two pieces and at least one mobile unit',
    );
    for (const [i, entry] of deck.entries()) {
      const c = m.cards[entry];
      if (c?.effect === 'cargo')
        check(
          available.has(c.faction),
          path + '[' + i + ']',
          'Cargo requires a unit of the same faction',
        );
    }
  }
  if (!classic)
    for (const key of Object.keys(m.factions)) {
      check(
        key === 'neutral' || Object.hasOwn(m.decks, key),
        'factions.' + key,
        'Faction has no deck',
      );
    }
}

function validate(m: Manifest, allowBundled: boolean) {
  record(m, 'pack', [
    'format',
    'id',
    'version',
    'title',
    'mapName',
    'rules',
    'map',
    'factions',
    'cards',
    'decks',
    'audio',
    'designs',
  ]);
  check(m.format === 'command.pack/1', 'format', 'Expected command.pack/1');
  id(m.id, 'id', /^[a-z][a-z0-9-]{0,23}(?:\.[a-z][a-z0-9-]{0,23}){1,2}$/);
  if (m.id.startsWith('custom.'))
    check(m.id.split('.').length === 2, 'id', 'Expected custom.<slug>');
  const classic = m.id === 'stargazer.foundations';
  check(!classic || allowBundled, 'id', 'Reserved for the bundled Foundations pack');
  id(m.version, 'version', version);
  text(m.title, 'title', 40);
  text(m.mapName, 'mapName', 40);
  check(
    m.audio === undefined || m.audio === 'relay',
    'audio',
    'Choose a bundled theme or omit audio',
  );
  const base = {
    id: 'command.duel',
    version: '1',
    cap: 6,
    tokenCap: 2,
    income: 5,
    bank: 2,
    handCap: 7,
  };
  record(m.rules, 'rules', [...Object.keys(base), 'goal', 'rounds']);
  for (const k of Object.keys(base) as (keyof typeof base)[]) {
    check(m.rules[k] === base[k], 'rules.' + k, 'Expected ' + base[k] + ' for command.duel v1');
  }
  int(m.rules.goal, 'rules.goal', 3, 10);
  int(m.rules.rounds, 'rules.rounds', 3, 10);
  validateMap(m.map);
  validateCards(m, classic);
  validateDecks(m, classic);
}

// JSON.parse keeps the last value for duplicate keys. Scan valid JSON once
// to reject ambiguous definitions, including equivalent escaped key spellings.
function checkKeys(raw: string) {
  const objects: Set<string>[] = [];
  for (const match of raw.matchAll(/"(?:\\.|[^"\\])*"\s*:?|[{}]/g)) {
    const token = match[0];
    if (token === '{') objects.push(new Set());
    else if (token === '}') objects.pop();
    else if (token.endsWith(':')) {
      const key: unknown = JSON.parse(token.slice(0, -1));
      if (typeof key !== 'string') throw Error('pack — Invalid key');
      const keys = objects.at(-1)!;
      check(!keys.has(key), 'JSON at ' + match.index, 'Duplicate key ' + safeKey(key));
      keys.add(key);
    }
  }
}

export function parseManifest(raw: string): Manifest {
  check(typeof raw === 'string', 'pack', 'Expected JSON text');
  check(
    raw.length <= MAX_MANIFEST_BYTES && new TextEncoder().encode(raw).length <= MAX_MANIFEST_BYTES,
    'pack',
    'File exceeds 256 KiB',
  );
  let m: Manifest;
  try {
    m = JSON.parse(raw) as Manifest;
  } catch {
    throw Error('pack — Invalid JSON');
  }
  checkKeys(raw);
  validate(m, false);
  return m;
}

export function assertCustom(m: Manifest) {
  validate(m, false);
  check(m.id.startsWith('custom.'), 'id', 'Workshop packs need a custom.<slug> ID');
}

// Keep the v1 pack shape exactly intact for existing recordings. In new
// packs, the content fingerprint covers labels and the optional theme too.
export function loadManifest(m: Manifest): Pack {
  validate(m, true);
  const { id, version, cards, decks, map, rules, title, mapName, factions, audio } = m;
  const core = { id, version, cards, decks, map, rules };
  const presentation = { title, mapName, factions, ...(audio ? { audio } : {}) };
  return structuredClone(id === 'stargazer.foundations' ? core : { ...core, presentation });
}
