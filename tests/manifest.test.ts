import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  parseManifest,
  loadManifest,
  assertCustom,
  MAX_MANIFEST_BYTES,
  type Manifest,
} from '../src/manifest';
import { foundations, pack } from '../src/pack';
import { second } from '../src/second-pack';
import { hash, Match, type Transcript } from '../src/replay';
import original from './fixtures/relay-07.json' with { type: 'json' };
import alternative from './fixtures/relay-07-decline.json' with { type: 'json' };

function draft() {
  const m = structuredClone(second);
  m.id = 'custom.breakwater';
  return m;
}

void test('Foundations projects to the exact pre-manifest content and both replay fixtures remain valid', () => {
  const classic = loadManifest(structuredClone(foundations));
  assert.deepEqual(classic, pack);
  assert.equal(hash(classic), '85e09edeeceee484');
  assert.equal(foundations.audio, 'relay');
  assert.equal(foundations.factions['response'], 'Stargazer Response');
  assert.equal(fixtureAt(foundations.cards, 'R01').art, './art/R01.jpg');
  assert.equal(Object.keys(foundations.designs!).length, 70);
  for (const tape of [original, alternative]) {
    assert.deepEqual(Match.load(classic, tape as Transcript).exportPrivate(), tape);
  }
});

void test('workshop data round-trips into a detached match with all presentation metadata bound to its identity', () => {
  const m = draft();
  m.audio = 'relay';
  fixtureAt(m.cards, 'B01').flavor = '';
  const copy = parseManifest(JSON.stringify(m));
  assertCustom(copy);
  assert.deepEqual(copy, m);
  const game = loadManifest(copy);
  assert.deepEqual(game.presentation, {
    title: m.title,
    mapName: m.mapName,
    factions: m.factions,
    audio: 'relay',
  });
  assert.equal(fixtureAt(game.cards, 'B01').name, 'Buoy Keeper');
  for (const edit of [
    (n: Manifest) => (n.factions['kite'] = 'Birds'),
    (n: Manifest) => (n.title = 'Sunset'),
    (n: Manifest) => (n.mapName = 'Bay'),
    (n: Manifest) => delete n.audio,
    (n: Manifest) => (fixtureAt(n.cards, 'B01').role = 'Deckhand'),
  ]) {
    const edited = structuredClone(m);
    edit(edited);
    assert.notEqual(hash(game), hash(loadManifest(edited)));
  }
  copy.map.tiles[0] = 'wall';
  fixtureAt(copy.cards, 'K01').hp = 9;
  fixtureAt(copy.decks, 'kite').length = 0;
  assert.equal(game.map.tiles[0], 'floor');
  assert.equal(fixtureAt(game.cards, 'K01').hp, 3);
  assert.equal(fixtureAt(game.decks, 'kite').length, 16);
  assert.throws(() => assertCustom(second), /custom/);
  assert.throws(() => parseManifest(JSON.stringify(foundations)), /Reserved/);
});

void test('JSON boundaries reject duplicate keys, invalid JSON, unsupported capabilities and oversize UTF-8', () => {
  const raw = JSON.stringify(draft());
  assert.throws(() => parseManifest('{'), /Invalid JSON/);
  assert.throws(() => parseManifest('null'), /Expected a JSON object/);
  assert.throws(
    () => parseManifest(raw.replace('"K01":{', '"K01":{},"K01":{')),
    /Duplicate key K01/,
  );
  assert.throws(
    () => parseManifest(raw.replace('"K01":{', '"K01":{},"K0\\u0031":{')),
    /Duplicate key K01/,
  );
  assert.throws(
    () => parseManifest(raw.replace('{"format"', '{"__proto__":{},"format"')),
    /Reserved/,
  );
  assert.throws(() => parseManifest(' '.repeat(MAX_MANIFEST_BYTES + 1)), /256 KiB/);
  assert.throws(() => parseManifest('森'.repeat(MAX_MANIFEST_BYTES / 2)), /256 KiB/);
  const appended = raw.slice(0, -1) + ',"<script>":1}';
  assert.throws(
    () => parseManifest(appended),
    (e) => e instanceof Error && !e.message.includes('<script>'),
  );
  assert.throws(
    () => parseManifest(raw.replace('"factions":{', '"factions":{"constructor":"Bad",')),
    /Reserved/,
  );
});

void test('all validation failures identify the file location before preview or play', () => {
  const cases: [string, (m: Manifest) => unknown][] = [
    ['format', (m) => Object.assign(m, { format: 'command.pack/2' })],
    ['id', (m) => (m.id = 'custom.prototype')],
    ['id', (m) => (m.id = 'custom.here.or-there')],
    ['id', (m) => (m.id = 'a/../../x')],
    ['version', (m) => (m.version = '1e2')],
    ['rules.id', (m) => (m.rules.id = 'scripts')],
    ['rules.goal', (m) => (m.rules.goal = 11)],
    ['rules.rounds', (m) => (m.rules.rounds = 2)],
    ['title', (m) => (m.title = '<img src=x>')],
    ['mapName', (m) => (m.mapName = 'javascript:alert(1)')],
    ['audio', (m) => Object.assign(m, { audio: 'https://example.invalid/file' })],
    ['factions.kite', (m) => (m.factions['kite'] = 'a\u202eb')],
    ['designs', (m) => (m.designs = {})],
    ['cards.K01.id', (m) => (fixtureAt(m.cards, 'K01').id = 'B02')],
    ['cards.K01.text', (m) => (fixtureAt(m.cards, 'K01').text = '<script>')],
    ['cards.K01.art', (m) => (fixtureAt(m.cards, 'K01').art = './art/K01.jpg')],
    ['cards.K01.faction', (m) => (fixtureAt(m.cards, 'K01').faction = 'absent')],
    ['cards.K01.effect', (m) => (fixtureAt(m.cards, 'K01').effect = 'cover')],
    ['cards.K01.mov', (m) => (fixtureAt(m.cards, 'K01').mov = 0)],
    ['cards.K01.rng', (m) => (fixtureAt(m.cards, 'K01').rng = 5.5)],
    ['cards.K01.cost', (m) => (fixtureAt(m.cards, 'K01').cost = 6)],
    ['cards.K01.hp', (m) => (fixtureAt(m.cards, 'K01').hp = 10)],
    ['cards.K01.creates', (m) => (fixtureAt(m.cards, 'K01').creates = 'B03')],
    ['cards.K01.target', (m) => Object.assign(fixtureAt(m.cards, 'K01'), { target: 'any' })],
    ['cards.K01.onPlay', (m) => Object.assign(fixtureAt(m.cards, 'K01'), { onPlay: 'run()' })],
    ['cards.K05.mov', (m) => (fixtureAt(m.cards, 'K05').mov = 1)],
    [
      'cards.K05.creates',
      (m) => Object.assign(fixtureAt(m.cards, 'K05'), { effect: 'cargo', creates: 'B01' }),
    ],
    ['decks.kite[0]', (m) => (fixtureAt(m.decks, 'kite')[0] = 'W02')],
    ['decks.kite[0]', (m) => (fixtureAt(m.decks, 'kite')[0] = 'X79')],
    ['decks.kite[4]', (m) => (m.decks['kite'] = Array.from({ length: 5 }, () => 'B01'))],
    ['decks.kite', (m) => (m.decks['kite'] = ['K05', 'B02', 'B03', 'K01'])],
    ['decks.kite', (m) => Object.values(m.cards).forEach((c) => (c.cost = 5))],
    ['map.width', (m) => (m.map.width = 10)],
    ['map.height', (m) => (m.map.height = 3)],
    ['map.tiles', (m) => m.map.tiles.pop()],
    ['map.tiles', (m) => m.map.tiles.fill('floor')],
    ['map.tiles[3]', (m) => Object.assign(m.map.tiles, { 3: 'ocean' })],
    ['map.tiles[14]', (m) => m.map.tiles.fill('wall', 7, 14)],
    ['map.deployment.A[0]', (m) => (fixtureAt(m.map.deployment, 'A')[0] = 17)],
    ['map.deployment.B[0]', (m) => (fixtureAt(m.map.deployment, 'B')[0] = 0)],
    ['map.deployment.B[0]', (m) => (fixtureAt(m.map.deployment, 'B')[0] = 35)],
  ];
  for (const [path, change] of cases) {
    const m = draft();
    change(m);
    const at = (e: unknown) => e instanceof Error && e.message.startsWith(path + ' —');
    assert.throws(() => parseManifest(JSON.stringify(m)), at, path);
    assert.throws(() => loadManifest(m), at, path);
    assert.throws(() => assertCustom(m), at, path);
  }
});

void test('content references distinguish token production from deck slots', () => {
  const m = draft();
  m.cards['K06'] = {
    ...fixtureAt(m.cards, 'K01'),
    id: 'K06',
    type: 'token',
    cost: 0,
    effect: 'none',
  };
  fixtureAt(m.cards, 'K05').effect = 'cargo';
  fixtureAt(m.cards, 'K05').creates = 'K06';
  const maker = {
    ...fixtureAt(m.cards, 'K02'),
    type: 'structure' as const,
    effect: 'generate' as const,
    creates: 'K06',
    mov: 0,
    atk: 0,
    rng: 0,
  };
  m.cards['K02'] = maker;
  assert.deepEqual(parseManifest(JSON.stringify(m)), m);
  fixtureAt(m.decks, 'kite')[0] = 'K06';
  assert.throws(() => loadManifest(m), /decks.kite\[0\].*Tokens/);
  fixtureAt(m.cards, 'K06').faction = 'tide';
  assert.throws(() => loadManifest(m), /cards.K02.creates/);
});
