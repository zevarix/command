import { fixtureAt } from './fixtures';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { runControllers, type Controller } from '../src/controllers/run';
import { hash, Match } from '../src/replay';
import { pack, setup } from '../src/pack';

void test('paired Tactical and Rush HTTP games replay offline decision by decision, including reactions', async () => {
  const report = await runControllers({ seeds: [25] });
  assert.equal(report.protocol, 'command.seat/1');
  assert.equal(report.ranked, false);
  assert.equal(report.private, true);
  assert.equal(report.paidRequests, 0);
  assert.equal(report.stopped, null);
  assert.equal(report.scoredGames, 4);
  assert.deepEqual(report.excludedSeeds, []);
  assert.equal(report.content, hash(pack));
  assert.deepEqual(
    report.games.map((g) => [g.first, g.seats['A'], g.seats['B']]),
    [
      ['A', 'left', 'right'],
      ['A', 'right', 'left'],
      ['B', 'left', 'right'],
      ['B', 'right', 'left'],
    ],
  );
  assert.equal(report.left.kind, 'tactical');
  assert.equal(report.right.kind, 'rush');
  assert.equal(report.left.wins, report.right.losses);
  assert.equal(report.left.wins + report.right.wins + report.left.draws, report.scoredGames);
  const counts = { left: 0, right: 0 };
  let reactions = 0;
  for (const game of report.games) {
    const replay = new Match(pack, setup(game.seed, report.decks, game.first));
    for (const row of game.decisions) {
      const { seat, revision, action } = row;
      const view = replay.view();
      if (view.pending) reactions++;
      assert.equal(seat, view.self);
      assert.equal(revision, replay.length);
      assert.equal(row.controller, game.seats[seat]);
      assert.equal(row.round, view.round);
      assert.equal(row.legalCount, view.legal.length);
      assert.equal(row.kind, view.legal.find((a) => a.id === action)?.kind);
      assert.ok(Number.isFinite(row.elapsedMs) && row.elapsedMs >= 0);
      assert.equal(row.failure, null);
      assert.equal(row.usage, null);
      const step = replay.play({ seat, revision, action });
      assert.equal(row.acceptedRevision, replay.length);
      assert.deepEqual(
        row.events,
        step.events.map((e) => e.kind),
      );
      counts[row.controller]++;
    }
    assert.equal(
      game.trace,
      hash({
        content: report.content,
        decks: report.decks,
        first: game.first,
        seed: game.seed,
        commands: replay.exportPrivate().steps.map((step) => step.command),
      }),
    );
    assert.ok(replay.result);
    assert.deepEqual(replay.result, game.result);
    assert.deepEqual(game.vp, {
      A: fixtureAt(replay.view().players, 'A').vp,
      B: fixtureAt(replay.view().players, 'B').vp,
    });
  }
  assert.ok(reactions > 0);
  assert.equal(counts.left, report.left.decisions);
  assert.equal(counts.right, report.right.decisions);
  assert.doesNotMatch(JSON.stringify(report), /"(match|hand|history|pile|token|authorization)":/i);
});

void test('reject bad seeds, deadlines and unconsented or unbounded paid runs before any request', async () => {
  let calls = 0;
  const paid = {
    kind: 'paid',
    request() {
      calls++;
    },
  } as const;
  for (const seeds of [
    [],
    [2, 2],
    [0x100000000],
    [-1],
    [2.5],
    Array.from({ length: 33 }, (_, i) => i),
  ])
    await assert.rejects(runControllers({ seeds }), /seeds/);
  await assert.rejects(runControllers({ seeds: [0], timeoutMs: 0 }), /deadline/);
  const options = { seeds: [0], controllers: ['tactical', paid] } as const;
  await assert.rejects(runControllers(options), /consent/);
  // @ts-expect-error Reject untyped callers that try to supply only a limit.
  await assert.rejects(runControllers({ ...options, paid: { maxRequests: 1 } }), /consent/);
  for (const maxRequests of [NaN, Infinity, -1, 0, 3.5, 4097])
    await assert.rejects(
      runControllers({ ...options, paid: { allow: true, maxRequests } }),
      /limit/,
    );
  assert.equal(calls, 0);
});

void test('meter both seats across games, redact injected details, abort on timeout and stop on the limit', async (t) => {
  // Both adapters are in-process simulations. Even the metering test has no paid traffic.
  const canary = randomUUID();
  const wire: string[] = [];
  const transport = globalThis.fetch;
  t.mock.method(globalThis, 'fetch', (url: string, init: RequestInit) => {
    assert.ok(init.body == null || typeof init.body === 'string');
    wire.push(url, String(init.body));
    return transport(url, init);
  });
  const budget = { allow: true, maxRequests: 19 } as const;
  let calls = 0,
    aborted = false;
  const inputs: string[] = [];
  const mock: Controller = {
    kind: 'paid',
    request(view, signal, history) {
      calls++;
      inputs.push(JSON.stringify({ view, history }));
      if (calls === 1) throw Error(canary);
      if (calls === 2) return { action: canary, seat: view.self, revision: view.revision };
      if (calls === 3) return { action: fixtureAt(view.legal, 0).id, seat: view.self, revision: 0 };
      if (calls === 4)
        return new Promise((resolve) =>
          signal.addEventListener('abort', () => {
            aborted = true;
            resolve(canary);
          }),
        );
      return {
        seat: view.self,
        revision: view.revision,
        action: view.legal.find((a) => a.kind === 'pass')!.id,
        usage: { inputTokens: 4, costUsd: 0.01, outputTokens: canary, raw: canary },
      };
    },
  };
  const report = await runControllers({
    seeds: [0, 1],
    controllers: [mock, mock],
    paid: budget,
    timeoutMs: 100,
  });
  assert.equal(aborted, true);
  assert.equal(calls, budget.maxRequests);
  assert.equal(report.paidRequests, calls);
  assert.equal(report.stopped, 'budget');
  assert.equal(report.scoredGames, 0);
  assert.deepEqual(report.excludedSeeds, [0]);
  assert.equal(report.games.length, 2);
  assert.ok(fixtureAt(report.games, 0).result);
  assert.equal(fixtureAt(report.games, 1).result, null);
  const rows = report.games.flatMap((game) => game.decisions);
  assert.equal(rows.length, calls);
  assert.deepEqual(
    rows.slice(0, 4).map((row) => row.failure),
    ['error', 'invalid', 'stale', 'timeout'],
  );
  assert.deepEqual(fixtureAt(rows, 4).usage, { inputTokens: 4, costUsd: 0.01 });
  assert.ok(rows.every((row) => row.kind === 'pass'));
  assert.doesNotMatch(inputs.join(''), /"(seed|match|pile|setup|token|authorization)":/i);
  assert.ok(wire.some((message) => message.endsWith('/v1/decision')));
  for (const data of [...inputs, ...wire, JSON.stringify(report)])
    assert.ok(!data.includes(canary));
});

void test('when a later seed runs out of requests, keep only complete fault-free pairs in the standings', async () => {
  const budget = { allow: true as const, maxRequests: 65 };
  const pass: Controller = {
    kind: 'paid',
    request(view) {
      budget.maxRequests++;
      return {
        seat: view.self,
        revision: view.revision,
        action: view.legal.find((a) => a.kind === 'pass')!.id,
      };
    },
  };
  const report = await runControllers({ seeds: [0, 1], controllers: [pass, pass], paid: budget });
  assert.equal(report.paidRequests, 65);
  assert.equal(report.maxRequests, 65);
  assert.equal(report.stopped, 'budget');
  assert.deepEqual(report.excludedSeeds, [1]);
  assert.equal(report.scoredGames, 4);
  assert.equal(report.left.draws, 4);
  assert.equal(report.right.draws, 4);
  assert.equal(fixtureAt(report.games, 4).decisions.length, 1);
  assert.equal(fixtureAt(report.games, 4).result, null);
});
