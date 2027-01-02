import { required } from '../src/required';
import assert from 'node:assert/strict';
import { choose } from '../src/bot';
import { pack } from '../src/pack';
import { second } from '../src/second-pack';
import { loadManifest } from '../src/manifest';
import { startHost } from '../src/connected/host';
import { roomState, type RoomState, type Command } from '../src/connected/wire';
import { ceiling } from '../src/connected/rooms';

const seeds = [25, 275, 2, 19];
const sky = loadManifest(second);
const packs = [pack, pack, sky, sky];
let next = 0;
const host = await startHost({ deal: () => required(seeds[next++], 'room seed') });
const { origin } = host;

/** Use standard browser sessions and the same routes as two interactive clients.
 * No player data, hidden deck order or credentials leave the harness. */
async function session() {
  const shell = await fetch(origin + '/room/start');
  assert.equal(shell.status, 200);
  const cookie = required(shell.headers.get('set-cookie')?.split(';')[0], 'session cookie');
  await shell.arrayBuffer();
  async function request(command?: Command, stamp?: string) {
    return fetch(origin + '/room' + (stamp ? '?since=' + stamp : ''), {
      headers: { cookie, origin, 'Content-Type': 'application/json' },
      ...(command ? { method: 'POST', body: JSON.stringify(command) } : {}),
    });
  }
  async function read(command?: Command, stamp?: string): Promise<RoomState> {
    const r = await request(command, stamp);
    assert.equal(r.status, 200);
    const value: unknown = await r.json();
    assert.ok(roomState(value), 'invalid room response');
    return value;
  }
  return { read, request };
}
async function prepare(i: number) {
  const content = required(packs[i], 'room pack');
  const a = await session(),
    b = await session();
  const invite = await a.read({ type: 'create', pack: content.id });
  assert.ok(invite.invite);
  const B = await b.read({ type: 'join', pack: content.id, invite: invite.invite });
  const A = await a.read();
  async function play() {
    const players = [a, b] as const,
      states: [RoomState, RoomState] = [A, B];
    let reactions = 0;
    let commands = 0;
    while (!states[0].view?.outcome) {
      assert.ok(states[0].view);
      const i = states[0].view.decision === 'A' ? 0 : 1;
      const own = states[i],
        view = own.view;
      assert.ok(view && own.room && own.previews);
      const previews = own.previews;
      const other = i === 0 ? 1 : 0;
      assert.equal(view.revision, states[other].view?.revision);
      assert.equal(own.phase, 'playing');
      if (view.pending) reactions++;
      const options = view.legal.filter(
        (a) => a.kind !== 'activate' || (a.piece && previews[a.piece]?.length),
      );
      const move = choose(content, { ...view, legal: options });
      const piece = move.kind === 'activate' ? move.piece : undefined;
      const action = piece
        ? choose(content, {
            ...view,
            revision: view.revision + 1,
            activation: { piece, ap: 2 },
            legal: required(previews[piece], 'activation preview'),
          }).id
        : move.id;
      const watch = players[other].read(undefined, states[other].stamp);
      if (!commands) {
        const deadline = Date.now() + 5000;
        while (host.metrics().peakPolls < packs.length) {
          if (Date.now() > deadline) throw Error('Concurrent listeners failed to open');
          await new Promise((resolve) => setTimeout(resolve, 2));
        }
      }
      states[i] = await players[i].read({
        type: 'play',
        room: own.room,
        revision: view.revision,
        action,
        ...(piece === undefined ? {} : { piece }),
      });
      states[other] = await watch;
      commands++;
    }
    const final = states[0].view;
    assert.deepEqual(final.outcome, states[1].view?.outcome);
    return {
      pack: content.id,
      commands,
      reactions,
      decisions: final.revision,
      outcome: final.outcome,
    };
  }
  return play;
}

try {
  const prepared = [];
  for (let i = 0; i < packs.length; i++) prepared.push(await prepare(i));
  const extra = await session();
  const closed = () => extra.request({ type: 'create', pack: pack.id });
  assert.equal((await closed()).status, 503);
  // Simulate an external quota update leaving less than one room of spare egress.
  host.rooms.restrict({ egress: 1, storage: 400_000_000, requests: 400_000 });
  const full = host.metrics();
  assert.equal((await closed()).status, 503);
  const results = await Promise.all(prepared.map((run) => run()));
  assert.equal((await closed()).status, 503);
  const finished = host.metrics();
  assert.equal(finished.peak, ceiling.simultaneous);
  assert.equal(finished.occupied, packs.length * 2);
  assert.equal(finished.requests, finished.responses);
  assert.equal(finished.peakPolls, packs.length);
  assert.equal(finished.remaining, 0);
  assert.ok(finished.wireBytes > finished.bodyBytes);
  console.log(JSON.stringify({ full, results, finished }, null, 2));
} finally {
  await host.close();
}
