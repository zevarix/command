import { cardById } from './rules/cards';
import { required } from './required';
import { standardPack, setup } from './pack';
import { Match, type Transcript } from './replay';
import type { Pack, Terrain } from './types';

// These are authored simulations. The mission descriptor in a tape identifies
// built-in data, never executable code or an uploaded rules definition.
export const missions = {
  dock: {
    title: 'Last Light',
    goal: 4,
    rounds: 4,
    first: 'A',
    art: 'R02',
    story:
      'An orbital tug has lost power. Secure the docking beacons so a rescue squad can cross to the station.',
    objective: 'The center lane is open. Get a scout to D4 and send a second unit to a flank.',
    rows: ['.......', '..C.C..', '.#...#.', 'O..R..O', '.#...#.', '..C.C..', '.......'],
  },
  splice: {
    title: 'The Switchyard',
    goal: 5,
    rounds: 5,
    first: 'B',
    art: 'R04',
    story:
      'The crew is aboard, but the tug is drifting. The switchyard controls the direct flight path out.',
    objective:
      'Hold D4 when the match ends to open the fast route. If you lose it, take the service tunnels instead.',
    rows: ['.......', '.C...C.', '..#.#..', 'OC.R.CO', '..#.#..', '.C...C.', '.......'],
  },
  lift: {
    title: 'Clear Skies',
    goal: 5,
    rounds: 5,
    first: 'A',
    art: 'R06',
    story:
      'Your squad opened the flight path. Secure the outer gantries while the rescue tug clears the station.',
    objective:
      'The outside lanes are exposed. Break through cover and hold two beacons for a clean extraction.',
    rows: ['.......', '..#.#..', '.C...C.', 'O.CRC.O', '.C...C.', '..#.#..', '.......'],
  },
  tunnel: {
    title: 'Service Tunnel',
    goal: 4,
    rounds: 5,
    first: 'B',
    art: 'R05',
    story:
      'Security locked the direct flight path. Get the survivors through the narrow service tunnels to a backup shuttle.',
    objective:
      'Move around the bulkheads at D3 and D5. Reach the center from C4 or E4 and protect the evacuees.',
    rows: ['.......', '.C...C.', '.#.#.#.', 'O..R..O', '.#.#.#.', '.C...C.', '.......'],
  },
} as const;
export type Mission = keyof typeof missions;
const stage = { dock: 1, splice: 2, lift: 3, tunnel: 3 } as const;
const tiles: Record<string, Terrain> = {
  '.': 'floor',
  '#': 'wall',
  C: 'cover',
  R: 'relay',
  O: 'objective',
};
const prefix = 'command.duel.orbit.';
const fresh = '000000000000';
const entryKey = 'command.stargazer.orbit.v1.';
type Status = '0' | '1' | '2' | 'x';
interface Descriptor {
  mission: Mission;
  ranks: string;
  previous: string;
}
export const crew = (
  [
    ['K01', 'Echo', 'R01', 'Escort'],
    ['K02', 'Rook', 'R01', 'Escort'],
    ['K03', 'Kite', 'R02', 'Recon'],
    ['K04', 'Swift', 'R02', 'Recon'],
    ['K05', 'Fuse', 'R03', 'Breach'],
    ['K06', 'Bolt', 'R03', 'Breach'],
    ['K07', 'Patch', 'R04', 'Tech'],
    ['K08', 'Solder', 'R04', 'Tech'],
    ['K09', 'Bastion', 'R05', 'Shield'],
    ['K10', 'Vault', 'R05', 'Shield'],
    ['K11', 'Halo', 'R06', 'Support'],
    ['K12', 'Quill', 'R06', 'Support'],
  ] satisfies [string, string, string, string][]
).map(([id, name, template, role]) => ({ id, name, template, role }));
const initial: Descriptor = { mission: 'dock', ranks: fresh, previous: 'root' };
const keyOf = ({ mission, ranks, previous }: Descriptor) =>
  prefix + mission + '.' + ranks + '.' + previous + '@1';
function descriptor(key: string): Descriptor | undefined {
  if (typeof key !== 'string' || !key.startsWith(prefix)) return;
  const match =
    /^command\.duel\.orbit\.(dock|splice|lift|tunnel)\.([012x]{12})\.(root|[0-9a-f]{16})@1$/.exec(
      key,
    );
  if (match?.[0] !== key) return;
  const mission = match[1] as Mission,
    ranks = match[2],
    previous = match[3];
  if (!ranks || !previous) return;
  if (mission === 'dock' ? ranks !== fresh || previous !== 'root' : previous === 'root') return;
  if (mission === 'splice' && ranks.includes('2')) return;
  return { mission, ranks, previous };
}

export function missionName(pack: Pack) {
  const d = descriptor(pack.rules.id + '@' + pack.rules.version);
  return d && missions[d.mission].title;
}

function roster(ranks: string) {
  return crew.map((c, i) => ({ ...c, status: ranks[i] as Status }));
}

export function campaignPack(rulesKey: string): Pack | undefined {
  const state = descriptor(rulesKey);
  if (!state) return;
  const mission = missions[state.mission];
  const pack = structuredClone(standardPack);
  pack.rules = {
    ...pack.rules,
    id: rulesKey.slice(0, -2),
    version: '1',
    goal: mission.goal,
    rounds: mission.rounds,
  };
  pack.map = {
    ...pack.map,
    id: 'orbit-' + state.mission,
    version: '1',
    tiles: Array.from(mission.rows.join(''), (c) => required(tiles[c], 'mission terrain')),
  };

  // The duel can treat physically different copies as different definitions.
  // Order IDs and the standard engine's recording ABI remain unchanged.
  const units: string[] = [];
  for (const c of roster(state.ranks)) {
    if (c.status === 'x') continue;
    const source = cardById(pack.cards, c.template);
    const hp = Number(c.status !== '0'),
      atk = Number(c.status === '2');
    const bonus = atk ? 'Elite · +1 HP and +1 ATK. ' : hp ? 'Veteran · +1 HP. ' : '';
    pack.cards[c.id] = {
      ...source,
      id: c.id,
      name: c.name + ' · ' + c.role,
      hp: source.hp + hp,
      atk: source.atk + atk,
      text: bonus + source.text,
    };
    units.push(c.id);
  }
  // Losses stay permanent. Temporary relief operators can never be promoted
  // and never reuse a lost squad member's ID.
  while (units.length < 2) {
    const id = 'V' + stage[state.mission] + (units.length + 1);
    const relief = cardById(pack.cards, 'R01');
    pack.cards[id] = {
      ...relief,
      id,
      name: 'Relief ' + id,
      text: 'Temporary escort. ' + relief.text,
    };
    units.push(id);
  }
  // The field manual enumerates card definitions. Retire anonymous unit
  // templates here as well, so its search only shows this mission's roster.
  for (const c of crew) delete pack.cards[c.template];
  pack.decks['response'] = [
    ...units,
    ...required(pack.decks['response'], 'Response deck').filter(
      (id) => cardById(standardPack.cards, id).type === 'tactic',
    ),
  ];
  return pack;
}

export interface Report {
  mission: Mission;
  previous: string;
  round: number;
  outcome: 'Victory' | 'Draw' | 'Defeat';
  vp: [number, number];
  rankBefore: string;
  ranks: string;
  heldCenter: boolean;
  next?: Mission;
  survivors: string[];
  fallen: string[];
}

function missionState(tape: Transcript) {
  const state = descriptor(tape.rules);
  if (
    !state ||
    tape.setup.seats[0]?.deck !== 'response' ||
    tape.setup.seats[1]?.deck !== 'security' ||
    tape.setup.first !== missions[state.mission].first
  )
    return;
  return state;
}

export function report(game: Match): Report {
  const state = missionState(game.exportPrivate());
  if (!state || !game.result) throw Error('Finish a Broken Orbit mission first.');
  const { mission, previous, ranks: rankBefore } = state;
  const view = game.view('spectator');
  const { A, B } = view.players;
  if (!A || !B) throw Error('Missing campaign players');
  const team = view.pieces.filter((p) => p.owner === 'A');
  const survivors = team.map((p) => p.card);
  const heldCenter = team.some((p) => p.cell === 24);
  const fallen = crew.filter((c) => A.discard.includes(c.id)).map((c) => c.id);
  const ranks = roster(rankBefore)
    .map((c) =>
      fallen.includes(c.id)
        ? 'x'
        : survivors.includes(c.id)
          ? String(Math.min(2, Number(c.status) + 1))
          : c.status,
    )
    .join('');
  const outcome =
    game.result.winner === 'A' ? 'Victory' : game.result.winner === 'B' ? 'Defeat' : 'Draw';
  const next =
    mission === 'dock'
      ? 'splice'
      : mission === 'splice'
        ? heldCenter
          ? 'lift'
          : 'tunnel'
        : undefined;
  return {
    mission,
    previous,
    round: view.round,
    outcome,
    vp: [A.vp, B.vp],
    rankBefore,
    ranks,
    heldCenter,
    ...(next ? { next } : {}),
    survivors,
    fallen,
  };
}

function randomSeed() {
  return required(crypto.getRandomValues(new Uint32Array(1))[0], 'random seed');
}

export function beginMission(previous?: Match, seed = randomSeed()) {
  const d: Descriptor = { ...initial };
  if (previous) {
    const result = report(previous);
    if (!result.next) throw Error('This campaign has ended.');
    d.mission = result.next;
    d.ranks = result.ranks;
    d.previous = previous.id;
  }
  const pack = campaignPack(keyOf(d))!;
  return new Match(pack, setup(seed, ['response', 'security'], missions[d.mission].first));
}

export function describeMission(game: Match) {
  const d = missionState(game.exportPrivate());
  return (
    d && { ...d, stage: stage[d.mission], crew: roster(d.ranks), details: missions[d.mission] }
  );
}

type StorageView = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem'>;
interface Saved {
  format: 'command.orbit/1';
  created: number;
  tape: Transcript;
}
export interface ArchiveEntry {
  id: string;
  created: number;
  game: Match;
  report: Report;
}
const maxBytes = 2_000_000;

function readEntry(key: string, raw: string): ArchiveEntry {
  if (raw.length > maxBytes) throw Error('Campaign record is too large.');
  const data = JSON.parse(raw) as Saved;
  const pack = campaignPack(data?.tape?.rules);
  if (
    !pack ||
    data.format !== 'command.orbit/1' ||
    !Number.isSafeInteger(data.created) ||
    data.created < 0
  )
    throw Error('Unknown campaign record.');
  const game = Match.load(pack, data.tape);
  const id = game.id;
  if (entryKey + id !== key) throw Error('Campaign entry does not match its recording.');
  return { id, created: data.created, game, report: report(game) };
}

// The source recording is immutable. Every completed line has an independent
// key, including a replay that happens to yield the same final score.
export function recordMission(game: Match, store: StorageView = localStorage) {
  const tape = game.exportPrivate();
  if (!game.result || !missionState(tape)) return;
  report(game);
  const key = entryKey + game.id;
  const existing = store.getItem(key);
  if (existing !== null) {
    const old = readEntry(key, existing);
    if (JSON.stringify(old.game.exportPrivate()) !== JSON.stringify(tape))
      throw Error('A different mission occupies this slot. Your saved mission is unchanged.');
    return;
  }
  const entry: Saved = { format: 'command.orbit/1', created: Date.now(), tape };
  const raw = JSON.stringify(entry);
  if (raw.length > maxBytes) throw Error('Campaign record is too large.');
  store.setItem(key, raw);
}

export function readArchive(store: StorageView = localStorage) {
  const entries: ArchiveEntry[] = [];
  let unavailable = 0;
  for (let i = 0; i < store.length; i++) {
    const key = store.key(i);
    if (!key?.startsWith(entryKey)) continue;
    try {
      const raw = store.getItem(key);
      if (raw !== null) entries.push(readEntry(key, raw));
    } catch {
      unavailable++;
    }
  }
  entries.sort((a, b) => b.created - a.created || a.id.localeCompare(b.id));
  return { entries, unavailable };
}
