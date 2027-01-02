import { pack } from './pack';
import { Match, type Transcript } from './replay';
import type { Action, Event } from './types';
import recording from '../tests/fixtures/relay-07.json' with { type: 'json' };

export const lessons = [
  {
    id: 'hold',
    title: 'Hold D4',
    goal: 'Keep Recon on D4. Heavy Brute hits for 3 damage. Recon has 3 HP.',
    hint: 'Cover Protocol costs 1 CP and blocks 2 damage. Declining costs nothing.',
  },
  {
    id: 'deploy',
    title: 'First deployment',
    goal: 'Deploy Recon Specialist on your home row.',
    hint: 'Choose a + tile on the near edge. D1 gives you a straight path to the center.',
  },
  {
    id: 'initiative',
    title: 'Who goes first?',
    goal: 'Security passed. With 0 CP and no ready units, end the round.',
    hint: 'Pass straight after your opponent to score. The first player switches each round.',
  },
  {
    id: 'score',
    title: 'Take the relay',
    goal: 'Move Recon to earn a point. Both sides will then pass.',
    hint: 'D4 is three steps ahead. Hold it for 1 VP and 1 extra CP next round.',
  },
] as const;
export type Lesson = (typeof lessons)[number];
export type LessonId = Lesson['id'];

function follow(game: Match, kind: 'deploy' | 'finish' | 'pass') {
  const order = game
    .view()
    .legal.find(
      (a) => a.kind === kind && (kind !== 'deploy' || (a.card === 'R01' && a.cell === 4)),
    );
  if (!order) throw Error('Missing setup order for practice');
  game.play({ seat: game.decision, revision: game.length, action: order.id });
}
function coordinate(cell: number) {
  const width = pack.map.width;
  return String.fromCharCode(65 + (cell % width)) + (1 + Math.floor(cell / width));
}

// Practice owns a detached fork. Only the lesson ID and learner's chosen order
// are needed on resume. Never apply a supplied state or touch the live match.
export class Practice {
  readonly lesson: Lesson;
  readonly original: Match;
  #match: Match;
  #choice: string | undefined;
  #feedback = '';
  #success = false;

  constructor(id: string, history: readonly string[] = []) {
    const lesson = lessons.find((l) => l.id === id);
    if (!lesson) throw Error('Unknown lesson');
    if (!Array.isArray(history) || history.length > 1) throw Error('Invalid practice history');
    this.lesson = lesson;
    this.original = Match.load(pack, recording as Transcript);
    this.#match = this.#start();
    if (history.length) {
      const action: unknown = history[0];
      if (typeof action !== 'string') throw Error('Invalid practice history');
      this.play(action);
    }
  }

  get id() {
    return this.lesson.id;
  }
  get match() {
    return this.#match;
  }
  get done() {
    return this.#choice !== undefined;
  }
  get history() {
    return this.#choice === undefined ? [] : [this.#choice];
  }
  get feedback() {
    return this.#feedback;
  }
  get success() {
    return this.#success;
  }
  get orders(): Action[] {
    if (this.done) return [];
    const { legal } = this.#match.view('A');
    switch (this.id) {
      case 'hold':
        return legal.filter((a) => a.kind === 'react' || a.kind === 'decline');
      case 'deploy':
        return legal.filter((a) => a.kind === 'deploy' && a.card === 'R02');
      case 'initiative':
        return legal.filter((a) => a.kind === 'pass');
      case 'score':
        return legal.filter((a) => a.kind === 'move');
    }
  }

  #start() {
    switch (this.id) {
      case 'hold':
        return this.original.fork(15);
      case 'deploy':
        return this.original.fork(0);
      case 'initiative': {
        const game = this.original.fork(2);
        // Spend the last 3 CP on an Operative at E1. Security passes.
        follow(game, 'deploy');
        follow(game, 'pass');
        return game;
      }
      case 'score':
        return this.original.fork(8);
    }
  }
  retry() {
    this.#match = this.#start();
    this.#choice = undefined;
    this.#feedback = '';
    this.#success = false;
  }

  play(actionId: string): Event[] {
    const order = this.orders.find((a) => a.id === actionId);
    if (!order) throw Error('Order is outside this lesson');
    const game = this.#match;
    const before = game.view('A');
    game.play({ seat: 'A', revision: before.revision, action: order.id });
    if (this.id === 'score') {
      follow(game, 'finish');
      follow(game, 'pass');
      follow(game, 'pass');
    }
    const after = game.view('A');
    const player = after.players['A'],
      previous = before.players['A'];
    if (!player || !previous) throw Error('Missing practice seat');
    switch (this.id) {
      case 'hold': {
        const target = before.pieces.find((p) => p.id === before.pending!.target)!;
        const survivor = after.pieces.find((p) => p.id === target.id);
        const damage = target.hp - (survivor?.hp ?? 0);
        const cost = previous.cp - player.cp;
        this.#success = !!survivor;
        this.#feedback =
          cost +
          ' CP spent · ' +
          damage +
          ' damage. ' +
          (survivor
            ? 'Recon holds D4 with ' + survivor.hp + ' HP but is slowed.'
            : 'Recon falls to 0 HP. D4 is open. Retake it before scoring.');
        break;
      }
      case 'deploy':
        this.#success = true;
        this.#feedback =
          'Recon landed at ' +
          coordinate(order.cell!) +
          ' for ' +
          (previous.cp - player.cp) +
          ' CP. New units wait until next round. Security acts now.';
        break;
      case 'initiative':
        this.#success = true;
        this.#feedback =
          'Two passes scored the round. Security goes first in round ' +
          after.round +
          '. Your units are ready. You have ' +
          player.cp +
          ' CP.';
        break;
      case 'score': {
        const points = player.vp - previous.vp;
        this.#success = points > 0;
        this.#feedback = this.#success
          ? 'D4 earned ' +
            points +
            ' VP and 1 extra CP. You start the round with ' +
            player.cp +
            ' CP.'
          : coordinate(order.cell!) +
            ' earned 0 VP. You have ' +
            player.cp +
            ' CP. Try D4 for 1 VP and 1 extra CP.';
        break;
      }
    }
    this.#choice = order.id;
    return game.events(game.length, before.revision);
  }
}
