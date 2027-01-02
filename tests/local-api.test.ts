import { fields, observation } from '../src/connected/wire';
import { fixtureAt } from './fixtures';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { startLocalMatch, type SeatResponse, type Submission } from '../src/local-api';
import { choose, decide } from '../src/bot';
import { pack, setup } from '../src/pack';
import { hash, Match } from '../src/replay';

type Host = Awaited<ReturnType<typeof startLocalMatch>>;

function isSeatResponse(data: unknown): data is SeatResponse {
  return (
    fields(data) &&
    data['format'] === 'command.seat/1' &&
    typeof data['match'] === 'string' &&
    typeof data['content'] === 'string' &&
    typeof data['pack'] === 'string' &&
    fields(data['map']) &&
    fields(data['rules']) &&
    Array.isArray(data['history']) &&
    observation(data['view'])
  );
}

function client(origin: string, token: string) {
  const headers = { Authorization: 'Bearer ' + token };
  return {
    async read(): Promise<SeatResponse> {
      const res = await fetch(origin + '/v1/seat', { headers });
      assert.equal(res.status, 200);
      assert.equal(res.headers.get('cache-control'), 'no-store');
      const response: unknown = await res.json();
      assert.ok(isSeatResponse(response));
      return response;
    },
    post(body: unknown, type = 'application/json') {
      return fetch(origin + '/v1/decision', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': type },
        body: typeof body === 'string' ? body : JSON.stringify(body),
      });
    },
  };
}

function connect(host: Host, seat: string) {
  return client(host.origin, host.tokenFor(seat));
}

void test('two HTTP controllers finish a match identical to offline play, including public history', async (t) => {
  const initial = setup(25);
  const host = await startLocalMatch(pack, initial);
  t.after(() => host.close());
  const offline = new Match(pack, initial);
  const clients = new Map(initial.seats.map(({ id }) => [id, connect(host, id)]));
  const identity = (await clients.get(initial.first)!.read()).match;
  let seat = initial.first;
  let reactions = 0;
  while (offline.length < 500) {
    const controller = clients.get(seat)!;
    const { view, history, match, content } = await controller.read();
    assert.equal(match, identity);
    assert.equal(content, hash(pack));
    assert.deepEqual(view, offline.view(seat));
    assert.deepEqual(history, offline.events());
    if (view.outcome) break;
    if (view.pending) {
      reactions++;
      assert.equal(view.decision, seat);
      assert.notEqual(view.active, seat);
      const attacker = clients.get(view.active)!;
      const waiting = await attacker.read();
      assert.deepEqual(waiting.view.legal, []);
      const rejected = await attacker.post({
        match,
        content,
        seat: view.active,
        revision: view.revision,
        action: 'pass',
      });
      assert.equal(rejected.status, 403);
    }
    const { decision, fallback } = await decide(view, (v) => ({
      seat: v.self,
      revision: v.revision,
      action: choose(pack, v).id,
    }));
    assert.equal(fallback, undefined);
    const res = await controller.post({ match, content, ...decision });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { revision: decision.revision + 1 });
    offline.play(decision);
    const next = await controller.read();
    assert.deepEqual(next.view, offline.view(seat));
    seat = next.view.decision;
  }
  assert.ok(offline.result);
  assert.ok(reactions > 0);
  for (const controller of clients.values()) {
    const { match, content, view } = await controller.read();
    assert.deepEqual(view.outcome, offline.result);
    assert.deepEqual(view.legal, []);
    assert.equal(
      (
        await controller.post({
          match,
          content,
          seat: view.self,
          revision: view.revision,
          action: '0.0',
        })
      ).status,
      409,
    );
  }
});

void test('credentials isolate matches and seats, exposing only the public log and own view', async (t) => {
  const host = await startLocalMatch(pack, setup(1));
  t.after(() => host.close());
  const other = await startLocalMatch(pack, setup(1));
  t.after(() => other.close());
  assert.match(host.origin, /^http:\/\/127\.0\.0\.1:\d+$/);
  assert.ok(host.tokenFor('A') !== host.tokenFor('B'));
  assert.throws(() => host.tokenFor('spectator'));
  assert.equal((await fetch(host.origin + '/v1/seat')).status, 401);
  const headers = { Authorization: 'Bearer ' + host.tokenFor('B') };
  assert.equal((await fetch(other.origin + '/v1/seat', { headers })).status, 401);
  assert.equal(
    (await fetch(host.origin + '/v1/seat', { headers: { ...headers, Origin: 'null' } })).status,
    403,
  );
  for (const path of ['/v1/seat?seat=A', '/v1/replay', '/v1/snapshot', '/v1/decision']) {
    assert.equal((await fetch(host.origin + path, { headers })).status, 404);
  }
  const b = await connect(host, 'B').read();
  assert.deepEqual(b, {
    format: 'command.seat/1',
    match: b.match,
    content: hash(pack),
    pack: pack.id + '@' + pack.version,
    map: pack.map,
    rules: pack.rules,
    history: [],
    view: new Match(pack, setup(1)).view('B'),
  });
  assert.notEqual(b.match, (await connect(other, 'B').read()).match);
  assert.deepEqual(b.view.legal, []);
  assert.doesNotMatch(JSON.stringify(b), /"(seed|setup|pile|decks|steps|hash|snapshot|token)":/);
  assert.ok(!('hand' in fixtureAt(b.view.players, 'A')));
});

void test('only one move commits per revision, even across races, retries and reconnects', async (t) => {
  const host = await startLocalMatch(pack, setup(1));
  t.after(() => host.close());
  const a = connect(host, 'A'),
    b = connect(host, 'B');
  const initial = await a.read();
  const { match, content, view } = initial;
  const move: Submission = {
    match,
    content,
    seat: 'A',
    revision: 0,
    action: fixtureAt(view.legal, 0).id,
  };
  for (const body of [
    '{',
    null,
    [],
    { ...move, revision: '0' },
    { ...move, revision: 0.5 },
    { ...move, action: null },
    { ...move, outcome: { winner: 'A' } },
    { ...move, content: undefined },
  ]) {
    assert.equal((await a.post(body)).status, 400);
  }
  assert.equal((await a.post(move, 'text/plain')).status, 415);
  assert.equal((await a.post('x'.repeat(1025))).status, 413);
  assert.equal((await b.post(move)).status, 403);
  assert.equal((await b.post({ ...move, seat: 'B' })).status, 403);
  for (const change of [{ revision: 1 }, { match: 'different' }, { content: 'old' }]) {
    assert.equal((await a.post({ ...move, ...change })).status, 409);
  }
  const illegal = await a.post({ ...move, action: 'untrusted detail' });
  assert.equal(illegal.status, 422);
  assert.deepEqual(await illegal.json(), { error: 'Illegal action' });
  assert.deepEqual(await a.read(), initial);

  const race = await Promise.all([a.post(move), a.post(move)]);
  for (const res of race) assert.deepEqual(await res.json(), { revision: 1 });
  assert.equal((await a.post({ ...move, action: view.legal.at(-1)!.id })).status, 409);
  assert.equal((await b.post(move)).status, 403);
  const next = await b.read();
  assert.equal(next.view.revision, 1);
  assert.equal(next.view.decision, 'B');
  const competing = await Promise.all(
    [fixtureAt(next.view.legal, 0), next.view.legal.at(-1)!].map((option) =>
      b.post({ ...move, seat: 'B', revision: 1, action: option.id }),
    ),
  );
  assert.deepEqual(competing.map((res) => res.status).sort(), [200, 409]);
  const reconnected = connect(host, 'A');
  const before = await reconnected.read();
  assert.equal(before.view.revision, 2);
  assert.deepEqual(await (await reconnected.post(move)).json(), { revision: 1 });
  assert.deepEqual(await reconnected.read(), before);
  assert.deepEqual((await b.read()).history, before.history);
});
