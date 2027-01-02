import { Match, type Snapshot } from './replay';
import { standardPack } from './pack';
import { second } from './second-pack';
import { assertCustom, loadManifest, type Manifest } from './manifest';
import { campaignPack } from './campaign';
import type { Transcript } from './replay';
import { directionalPack } from './facing';
import { maxRulesKeyLength, restoreSkirmish } from './victory';
import type { Pack } from './types';

import { isOpponent, type Difficulty } from './opponents';

export type Mode = 'human' | Difficulty;
export type Modes = Record<string, Mode>;
export interface Session {
  game: Match;
  modes: Modes;
  original?: Match | undefined;
}
export interface Save {
  format: 'command.autosave/1';
  position: Snapshot;
  modes: Modes;
  original?: Snapshot;
  custom?: Manifest;
}
interface Focus {
  tile: number | null;
  selected: number | null;
  cardIndex: number | null;
  replay: number | null;
}
type Slot = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
// Keep one slot across web builds. The engine verifies content and rules compatibility.
export const saveKey = 'command.stargazer.autosave';
const focusKey = saveKey + '.focus';
export const maxSize = 4_100_000;
const validMode = (m: unknown) => m === 'human' || isOpponent(m);

export const cloudbreak = loadManifest(second);
const key = (p: Pack) => p.rules.id + '@' + p.rules.version;
const packId = (p: Pack) => p.id + '@' + p.version;
// Resolve a recording against a shipped pack or its own strictly checked
// workshop data. Never substitute the current editor draft or accept code.
export function matchPack(rulesKey: string, id = packId(standardPack), custom?: Manifest): Pack {
  const mission =
    typeof rulesKey === 'string' && rulesKey.startsWith('command.duel.orbit.')
      ? campaignPack(rulesKey)
      : undefined;
  if (mission && !custom && packId(mission) === id) return mission;
  let base: Pack;
  if (custom !== undefined) {
    assertCustom(custom);
    base = loadManifest(custom);
  } else base = id === packId(cloudbreak) ? cloudbreak : standardPack;
  if (packId(base) === id) {
    if (rulesKey === key(base)) return base;
    const directional = directionalPack(base);
    if (rulesKey === key(directional)) return directional;
    if (!custom) {
      const variant = restoreSkirmish(base, rulesKey);
      if (variant) return variant;
    }
  }
  throw Error('Incompatible recording. Open with the matching pack and rules version.');
}
export function resolveSave(data: Save) {
  const t = data.position.tape;
  return matchPack(t.rules, t.pack, data.custom);
}
export function embedded(pack: Pack): Manifest | undefined {
  if (!pack.id.startsWith('custom.')) return;
  const { presentation, rules, ...content } = pack;
  if (!presentation) throw Error('Missing custom presentation');
  const { facing, ...base } = rules;
  if (facing) base.id = base.id.replace(/\.facing$/, '');
  const m = { format: 'command.pack/1', ...content, ...presentation, rules: base } as Manifest;
  assertCustom(m);
  return m;
}
interface Bundle {
  format: 'command.recording/1';
  custom: Manifest;
  tape: Transcript;
}
export function portableRecording(tape: Transcript, custom?: Manifest): Transcript | Bundle {
  return custom ? { format: 'command.recording/1', custom, tape } : tape;
}
export function openRecording(data: Transcript | Bundle) {
  const bundled = data?.format === 'command.recording/1';
  const tape = bundled ? data.tape : data;
  const pack = matchPack(tape?.rules, tape?.pack, bundled ? data.custom : undefined);
  return Match.load(pack, tape);
}

// Before deployment, both variants can have the same board hash. Retain the
// original focus key for classic games and isolate the variant's tab state.
const focusTip = ({ hash, tape }: Snapshot) =>
  tape.pack === packId(standardPack) && tape.rules === key(standardPack)
    ? hash
    : tape.content + ':' + hash;

export function restore(pack: Pack, data: Save): Session {
  if (
    data?.format !== 'command.autosave/1' ||
    !validMode(data.modes?.['A']) ||
    !validMode(data.modes?.['B']) ||
    Object.keys(data.modes).length !== 2
  )
    throw Error('Unknown save format');
  const game = Match.restore(pack, data.position);
  const original = data.original === undefined ? undefined : Match.restore(pack, data.original);
  if (original) {
    const parent = game.branch;
    if (
      !original.result ||
      parent?.recording !== original.id ||
      parent.stateHash !== original.snapshot(parent.revision).hash
    )
      throw Error('Wrong branch source');
  }
  return { game, modes: data.modes, original };
}

export function capture({ game, modes, original }: Session): Save {
  const position = game.snapshot();
  const custom = position.tape.pack.startsWith('custom.')
    ? embedded(game.contentPack())
    : undefined;
  return {
    format: 'command.autosave/1',
    position,
    modes,
    ...(original ? { original: original.snapshot() } : {}),
    ...(custom ? { custom } : {}),
  };
}

export class Autosave {
  #last: string | null = null;
  #tip = '';
  #storage: () => Slot;
  problem: 'unavailable' | 'incompatible' | 'changed' | 'write' | null = null;
  constructor(storage: () => Slot = () => window.localStorage) {
    this.#storage = storage;
  }
  get saved() {
    return this.#last !== null;
  }
  read(pack: Pack = standardPack) {
    try {
      this.#last = this.#storage().getItem(saveKey);
    } catch {
      this.problem = 'unavailable';
      return;
    }
    if (this.#last === null) return;
    try {
      if (this.#last.length > maxSize) throw Error('Save too large');
      const data = JSON.parse(this.#last) as Save;
      const rules = pack === standardPack ? resolveSave(data) : pack;
      const session = restore(rules, data);
      this.#tip = focusTip(data.position);
      return session;
    } catch {
      this.problem = 'incompatible';
      return;
    }
  }
  // A tab that has fallen behind must never replace the newer match on its next move.
  check() {
    if (this.problem === 'unavailable' || this.problem === 'changed') return false;
    try {
      if (this.#storage().getItem(saveKey) !== this.#last) {
        this.problem = 'changed';
        return false;
      }
      return true;
    } catch {
      this.problem = 'unavailable';
      return false;
    }
  }
  write({ game, modes, original }: Session) {
    if (this.problem && this.problem !== 'write') return;
    try {
      const save = capture({ game, modes, original });
      const raw = JSON.stringify(save);
      if (raw.length > maxSize) throw Error('Save too large');
      if (!this.check()) return;
      this.#storage().setItem(saveKey, raw);
      this.#last = raw;
      this.#tip = focusTip(save.position);
      this.problem = null;
    } catch {
      this.problem = 'write';
    }
  }
  clear() {
    if (!this.check()) return false;
    try {
      this.#storage().removeItem(saveKey);
      this.#last = null;
      this.#tip = '';
      this.problem = null;
      return true;
    } catch {
      this.problem = 'unavailable';
      return false;
    }
  }
  requirements() {
    if (this.problem !== 'incompatible' || !this.#last || this.#last.length > maxSize) return '';
    try {
      const tape = (JSON.parse(this.#last) as Partial<Save> | null)?.position?.tape;
      const ids = [tape?.rules, tape?.pack, tape?.content];
      if (
        ids.every(
          (x, i) => typeof x === 'string' && x.length <= (i === 0 ? maxRulesKeyLength : 100),
        )
      )
        return ids.join(' · ');
    } catch {
      /* Invalid saves have no requirements to display. */
    }
    return '';
  }
  // If a build cannot read an earlier solo recording, preserve a copy for its original build.
  recovery() {
    if (this.problem !== 'incompatible' || !this.#last || this.#last.length > maxSize) return;
    try {
      const data = JSON.parse(this.#last) as Save;
      if (
        data.format === 'command.autosave/1' &&
        validMode(data.modes?.['A']) &&
        validMode(data.modes?.['B']) &&
        !(data.modes['A'] === 'human' && data.modes['B'] === 'human') &&
        data.position?.tape?.format === 'command.local/1'
      )
        return portableRecording(data.position.tape, data.custom);
    } catch {
      /* A damaged slot can still be explicitly cleared. */
    }
    return undefined;
  }
  // Focus belongs to the tab. Scrubbing and comparing units never write a new match.
  remember(focus: Focus) {
    if (this.problem || !this.#tip) return;
    try {
      window.sessionStorage.setItem(focusKey, JSON.stringify({ tip: this.#tip, ...focus }));
    } catch {
      /* Session storage can be unavailable. */
    }
  }
  focus() {
    if (!this.#tip) return;
    try {
      const data = JSON.parse(window.sessionStorage.getItem(focusKey) ?? 'null') as
        (Focus & { tip: string }) | null;
      if (data?.tip === this.#tip) return data;
    } catch {
      /* Ignore unavailable or invalid tab state. */
    }
    return undefined;
  }
}
