import {
  capture,
  restore,
  resolveSave,
  maxSize,
  saveKey,
  type Save,
  type Session,
  type Modes,
} from './autosave';
import { Practice } from './practice';
import { hash } from './replay';
import { standardPack } from './pack';

const prefix = saveKey + '.shelf.';
interface Notebook {
  lesson: string;
  history: string[];
}
type Data = { drill: Notebook } | { save: Save; cursor: number | null };
export interface Entry {
  format: 'command.slot/1';
  name: string;
  created: number;
  rules: string;
  pack: string;
  content: string;
  data: Data;
}
export interface Row {
  key: string;
  raw: string;
  slot?: Entry;
}
type Store = Pick<Storage, 'length' | 'key' | 'getItem' | 'setItem' | 'removeItem'>;
const practiceVersion = {
  rules: standardPack.rules.id + '@' + standardPack.rules.version,
  pack: standardPack.id + '@' + standardPack.version,
  content: hash(standardPack),
};
export const isSlot = (key: string) => key.startsWith(prefix);
export function compatible(e: Entry) {
  if ('drill' in e.data)
    return (
      e.rules === practiceVersion.rules &&
      e.pack === practiceVersion.pack &&
      e.content === practiceVersion.content
    );
  try {
    const pack = resolveSave(e.data.save);
    if (e.rules !== e.data.save.position.tape.rules) return false;
    return e.pack === pack.id + '@' + pack.version && e.content === hash(pack);
  } catch {
    return false;
  }
}
export const label = (e: Entry) =>
  'drill' in e.data ? 'Practice' : e.data.save.position.tape.parent ? 'Branch' : 'Skirmish';
export function privateHand(e: Entry) {
  if ('drill' in e.data) return false;
  const { modes } = e.data.save;
  if (modes['A'] !== 'human' || modes['B'] !== 'human') return false;
  if (!compatible(e)) return true;
  try {
    return !restore(resolveSave(e.data.save), e.data.save).game.result;
  } catch {
    return true;
  }
}
export function locked(row: Row) {
  if (row.slot) return privateHand(row.slot);
  try {
    const modes = (JSON.parse(row.raw) as { data?: { save?: { modes?: Modes } } } | null)?.data
      ?.save?.modes;
    return modes?.['A'] === 'human' && modes?.['B'] === 'human';
  } catch {
    return false;
  }
}
function validName(input: string) {
  const s = input.trim();
  if (!s || s.length > 48) throw Error('Use a name with 1–48 characters.');
  return s;
}
export function makeSlot(
  name: string,
  current: Session | Practice,
  cursor: number | null = null,
): Entry {
  const data: Data =
    current instanceof Practice
      ? { drill: { lesson: current.id, history: current.history } }
      : { save: capture(current), cursor };
  // A displaced match can use different rules from the one being promoted.
  const { rules, pack, content } = 'drill' in data ? practiceVersion : data.save.position.tape;
  return {
    format: 'command.slot/1',
    created: Date.now(),
    name: validName(name),
    rules,
    pack,
    content,
    data,
  };
}
export function parseEntry(raw: string): Entry {
  if (raw.length > maxSize + 2048) throw Error('Oversized slot');
  const e = JSON.parse(raw) as Entry;
  if (
    e?.format !== 'command.slot/1' ||
    typeof e.name !== 'string' ||
    !Number.isSafeInteger(e.created) ||
    !e.data ||
    typeof e.data !== 'object' ||
    !['rules', 'pack', 'content'].every((key) => typeof e[key as keyof Entry] === 'string')
  )
    throw Error('Unsupported save');
  validName(e.name);
  if ('drill' in e.data) {
    if (
      'save' in e.data ||
      typeof e.data.drill?.lesson !== 'string' ||
      !Array.isArray(e.data.drill.history)
    )
      throw Error('Damaged exercise');
  } else {
    const { position, modes } = e.data.save;
    const t = position.tape;
    if (
      e.rules !== t.rules ||
      e.pack !== t.pack ||
      e.content !== t.content ||
      !modes?.['A'] ||
      !modes?.['B'] ||
      !Array.isArray(t.steps) ||
      !Number.isInteger(position.revision)
    )
      throw Error('Damaged slot');
    if (
      e.data.cursor !== null &&
      (!Number.isSafeInteger(e.data.cursor) ||
        e.data.cursor < 0 ||
        e.data.cursor > position.revision)
    )
      throw Error('Invalid replay position');
  }
  return e;
}
export function openSlot(e: Entry) {
  if (!compatible(e)) throw Error('Open this save with its matching rules and content.');
  if ('drill' in e.data) return new Practice(e.data.drill.lesson, e.data.drill.history);
  const session = restore(resolveSave(e.data.save), e.data.save);
  const cursor = e.data.cursor;
  if (
    cursor !== null &&
    (!session.game.result ||
      !Number.isSafeInteger(cursor) ||
      cursor < 0 ||
      cursor > session.game.length)
  )
    throw Error('Invalid replay position');
  return { ...session, cursor };
}

// Independent keys avoid rewriting a whole shelf or replacing an unrelated slot.
// Compare the exact bytes displayed in this tab before acting on any existing row.
export class Shelf {
  constructor(private storage: () => Store = () => localStorage) {}
  rows(): Row[] {
    const s = this.storage(),
      rows: Row[] = [];
    for (let i = 0; i < s.length; i++) {
      const key = s.key(i);
      if (!key || !isSlot(key)) continue;
      const raw = s.getItem(key);
      if (raw === null) continue;
      const row: Row = { key, raw };
      try {
        row.slot = parseEntry(raw);
      } catch {
        /* Keep damaged bytes recoverable. */
      }
      rows.push(row);
    }
    return rows.sort((a, b) => (b.slot?.created ?? 0) - (a.slot?.created ?? 0));
  }
  check(row: Row) {
    if (!isSlot(row.key) || this.storage().getItem(row.key) !== row.raw)
      throw Error('This slot changed in another tab. Reopen the shelf before continuing.');
  }
  add(e: Entry) {
    const s = this.storage();
    const key =
      prefix +
      Array.from(crypto.getRandomValues(new Uint32Array(4)), (n) => n.toString(16)).join('-');
    const raw = JSON.stringify(e);
    parseEntry(raw);
    if (s.getItem(key) !== null) throw Error('Try saving again.');
    s.setItem(key, raw);
  }
  rename(row: Row, name: string) {
    const slot = parseEntry(row.raw);
    slot.name = validName(name);
    this.check(row);
    this.storage().setItem(row.key, JSON.stringify(slot));
  }
  remove(row: Row) {
    this.check(row);
    this.storage().removeItem(row.key);
  }
  // Preserve the current match before promoting a different slot into autosave.
  keep(current: Session, cursor: number | null) {
    const e = makeSlot(
      'Previous match · R' + current.game.view().round + ' · ' + current.game.length + ' orders',
      current,
      cursor,
    );
    const wanted = JSON.stringify(e.data);
    if (!this.rows().some((row) => row.slot && JSON.stringify(row.slot.data) === wanted))
      this.add(e);
  }
}
