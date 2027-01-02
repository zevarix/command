import { required } from './required';
import { create, apply, legal, observe } from './engine';
import type { Action, Kind, Observation, Pack, Setup, State, Decision, Event, Seat } from './types';

interface Parent {
  recording: string;
  revision: number;
  stateHash: string;
}
interface Step {
  command: Decision;
  events: Event[];
  hash: string;
}
interface Staged {
  command: Decision;
  state: State;
  events: Event[];
}
export interface Transcript {
  format: 'command.local/1';
  pack: string;
  rules: string;
  map: string;
  content: string;
  setup: Setup;
  initial: string;
  parent?: Parent;
  steps: Step[];
}
export interface Snapshot {
  format: 'command.snapshot/1';
  tape: Transcript;
  revision: number;
  hash: string;
}
const stable = (input: unknown): string =>
  JSON.stringify(input, (_, v: unknown) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) return v;
    const fields = v as Record<string, unknown>;
    return Object.fromEntries(
      Object.keys(fields)
        .sort()
        .map((k) => [k, fields[k]]),
    );
  });
// A deterministic drift check, never an authenticity or authorization test.
export function hash(value: unknown) {
  const s = stable(value);
  let a = 2166136261,
    b = 5381;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 16777619);
    b = Math.imul(b, 33) ^ s.charCodeAt(i);
  }
  return [a, b].map((n) => (n >>> 0).toString(16).padStart(8, '0')).join('');
}
const check = (ok: unknown, reason: string) => {
  if (!ok) throw Error(reason);
};
function header(pack: Pack) {
  return {
    pack: pack.id + '@' + pack.version,
    map: pack.map.id + '@' + pack.map.version,
    rules: pack.rules.id + '@' + pack.rules.version,
    content: hash(pack),
  };
}
const copy = <T>(v: T): T => structuredClone(v);
// An order ID is local to a decision. Different hypothetical activations can
// offer the same ID, so also match the actor, destination and any path/targets.
function sameAction(expected: Action, received: Action) {
  if (!received || typeof received !== 'object' || Array.isArray(received)) return false;
  const keys = Object.keys(expected) as (keyof Action)[];
  return (
    Object.keys(received).length === keys.length &&
    keys.every((key) => {
      if (!Object.hasOwn(received, key)) return false;
      if (key !== 'path') return received[key] === expected[key];
      const path = received.path;
      return (
        Array.isArray(path) &&
        path.length === expected.path!.length &&
        expected.path!.every((cell, i) => path[i] === cell)
      );
    })
  );
}
const recordId = /^[a-f0-9]{16}$/;
function checkSetup(pack: Pack, setup: Setup) {
  check(
    Number.isSafeInteger(setup.seed) && setup.seed >= 0 && setup.seed <= 0xffffffff,
    'Invalid seed',
  );
  check(
    Array.isArray(setup.seats) &&
      setup.seats.length === 2 &&
      setup.seats.every(
        (s, i) =>
          s.id === ['A', 'B'][i] &&
          s.team === s.id &&
          typeof s.deck === 'string' &&
          Object.hasOwn(pack.decks, s.deck),
      ) &&
      ['A', 'B'].includes(setup.first),
    'Unknown duel seats or decks',
  );
  check(
    stable(setup) ===
      stable({
        first: setup.first,
        seed: setup.seed,
        seats: setup.seats.map(({ id, team, deck }) => ({ id, team, deck })),
      }),
    'Unknown setup data',
  );
}
// A trusted local owner may retain a complete run. Only observations cross a seat boundary.
export class Match {
  readonly #pack: Pack;
  readonly #record: Transcript;
  readonly #frames: State[];
  constructor(pack: Pack, setup: Setup) {
    checkSetup(pack, setup);
    const state = create(pack, copy(setup));
    this.#pack = pack;
    this.#frames = [state];
    this.#record = {
      format: 'command.local/1',
      ...header(pack),
      setup: copy(setup),
      initial: hash(state),
      steps: [],
    };
  }
  get length() {
    return this.#record.steps.length;
  }
  get #current() {
    return required(this.#frames[this.length], 'current position');
  }
  get decision() {
    return this.#current.decision;
  }
  get result() {
    return this.#current.outcome;
  }
  get unranked() {
    return this.#record.format === 'command.local/1';
  }
  get branch() {
    return this.#record.parent && copy(this.#record.parent);
  }
  // Give the client a detached copy for rendering and portable custom saves.
  contentPack(): Pack {
    return copy(this.#pack);
  }
  get seed() {
    return this.#record.setup.seed;
  }
  get id() {
    return hash(this.#record);
  }
  at(revision: number, seat?: Seat) {
    const frame = this.#frames[revision];
    if (!frame) throw Error('Unknown decision boundary');
    return observe(this.#pack, frame, seat ?? frame.decision);
  }
  view(seat?: Seat) {
    return this.at(this.length, seat);
  }
  events(end = this.length, start = 0) {
    return copy(this.#record.steps.slice(start, end).flatMap((s) => s.events));
  }
  #commit(...staged: Staged[]) {
    check(this.length + staged.length <= 2048, 'Local recording limit exceeded');
    const steps = staged.map(({ command: { revision, seat, action }, events, state }) => ({
      command: { revision, seat, action },
      events,
      hash: hash(state),
    }));
    this.#record.steps.push(...steps);
    this.#frames.push(...staged.map((entry) => entry.state));
    return copy(steps);
  }
  play(command: Decision) {
    return required(
      this.#commit({ command, ...apply(this.#pack, this.#current, command) })[0],
      'committed decision',
    );
  }
  #unitStep(frame: State, request: Action, kinds: Kind[]): Staged {
    const option = legal(this.#pack, frame).find((a) => a.id === request?.id);
    if (!option || !kinds.includes(option.kind) || !sameAction(option, request))
      throw Error('Stale or invalid unit order');
    const actor = frame.pieces.find((p) => p.id === option.piece);
    if (actor?.owner !== frame.decision || actor.owner !== frame.active)
      throw Error('Wrong unit owner');
    const command = { revision: frame.revision, seat: actor.owner, action: option.id };
    return { command, ...apply(this.#pack, frame, command) };
  }
  previewUnit(start: Action): Observation {
    const activation = this.#unitStep(this.#current, start, ['activate']);
    return observe(this.#pack, activation.state, activation.command.seat);
  }
  playUnit(start: Action, order: Action) {
    // Validate the pair on detached frames before appending either replay step.
    const activation = this.#unitStep(this.#current, start, ['activate']);
    const issued = this.#unitStep(activation.state, order, ['move', 'attack', 'guard', 'ability']);
    return this.#commit(activation, issued);
  }
  exportPrivate(): Transcript {
    return copy(this.#record);
  }
  publicLog() {
    return {
      format: 'command.public/1',
      pack: this.#record.pack,
      rules: this.#record.rules,
      map: this.#record.map,
      result: copy(this.result),
      events: this.events().map(({ text, kind, cell }) => ({
        text,
        kind,
        ...(cell === undefined ? {} : { cell }),
      })),
    };
  }
  snapshot(revision = this.length): Snapshot {
    check(
      Number.isInteger(revision) && revision >= 0 && revision <= this.length,
      'Bad snapshot cursor',
    );
    const tape = this.exportPrivate();
    tape.steps.length = revision;
    if (tape.parent && tape.parent.revision > revision) delete tape.parent;
    return { format: 'command.snapshot/1', tape, revision, hash: hash(this.#frames[revision]) };
  }
  fork(revision: number) {
    const snap = this.snapshot(revision);
    check(
      !required(this.#frames[revision], 'revision').outcome,
      'Finished positions have no further decisions',
    );
    snap.tape.parent = { recording: this.id, revision, stateHash: snap.hash };
    return Match.restore(this.#pack, snap);
  }
  static restore(pack: Pack, snap: Snapshot) {
    check(
      snap?.format === 'command.snapshot/1' && snap.revision === snap.tape?.steps?.length,
      'Unsupported snapshot or cursor',
    );
    const game = Match.load(pack, snap.tape);
    check(hash(game.#frames[game.length]) === snap.hash, 'Snapshot mismatch');
    return game;
  }
  static load(pack: Pack, tape: Transcript) {
    check(
      tape?.format === 'command.local/1' && Array.isArray(tape.steps) && tape.steps.length <= 2048,
      'Expected a private Command v1 recording',
    );
    const h = header(pack);
    check(
      tape.pack === h.pack &&
        tape.rules === h.rules &&
        tape.map === h.map &&
        tape.content === h.content,
      'Incompatible recording. Open with the matching game and content version.',
    );
    const game = new Match(pack, tape.setup);
    check(tape.initial === game.#record.initial, 'Initial position mismatch');
    for (const step of tape.steps) {
      const actual = game.play(step.command);
      check(stable(actual) === stable(step), 'Recording diverged at decision ' + game.length);
    }
    const p = tape.parent;
    if (p) {
      check(
        typeof p.recording === 'string' &&
          recordId.test(p.recording) &&
          Number.isInteger(p.revision) &&
          p.revision >= 0 &&
          p.revision <= game.length &&
          hash(game.#frames[p.revision]) === p.stateHash &&
          !required(game.#frames[p.revision], 'branch frame').outcome,
        'Bad branch origin',
      );
      game.#record.parent = {
        recording: p.recording,
        revision: p.revision,
        stateHash: p.stateHash,
      };
    }
    check(stable(game.#record) === stable(tape), 'Unexpected recording data');
    return game;
  }
}
