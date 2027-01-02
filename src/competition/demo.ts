import { choose } from '../bot';
import { pack } from '../pack';
import { Competition, lock } from './index';

// Local AI season. Only the organizer sees both handles and the private audit.
const event = new Competition([
  { id: 'tactical', pool: 'ai' },
  { id: 'cadet', pool: 'ai' },
]);
const seats = ['tactical', 'cadet'].map((id) => event.seat(id));
for (const seat of seats) seat.join(lock);

for (;;) {
  const views = seats.map((s) => s.read());
  if (views.every((s) => s.status === 'idle')) break;
  const index = views.findIndex((s) => s.status === 'playing' && s.view.self === s.view.decision);
  const turn = views[index];
  const seat = seats[index];
  if (!seat || turn?.status !== 'playing') throw Error('Expected one decision owner');
  const { match, leg, view } = turn;
  const action = choose(pack, view, index ? 'easy' : 'standard').id;
  seat.order({ match, leg, revision: view.revision, action });
}

const [result] = event.results('ai');
if (!result) throw Error('Expected a completed AI series');
const { legs } = event.review(result.id);
console.log(
  JSON.stringify(
    {
      season: lock.season,
      pool: result.pool,
      verified: legs.map(({ result, tape, players }) => ({
        players,
        decisions: tape.steps.length,
        ...result,
      })),
      standings: event.standings('ai'),
    },
    null,
    2,
  ),
);
