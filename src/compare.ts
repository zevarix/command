import { cardById } from './rules/cards';
import { required } from './required';
import type { Pack } from './types';
import { objectives } from './geometry';
import { crew, describeMission, missions, report } from './campaign';
import { coordinate, debrief, type DebriefRound } from './debrief';
import { pack } from './pack';
import { Match, type Transcript } from './replay';
import { mobile } from './rules/choices';
import { $, close, dialog, esc } from './ui';
import cover from '../tests/fixtures/relay-07.json' with { type: 'json' };
import decline from '../tests/fixtures/relay-07-decline.json' with { type: 'json' };

export function examplePair(): [Match, Match] {
  return [Match.load(pack, cover as Transcript), Match.load(pack, decline as Transcript)];
}

function locations(pack: Pack) {
  const sites = objectives(pack.map);
  const relay = sites.find((cell) => pack.map.tiles[cell] === 'relay') ?? sites[0];
  const pos = (n: number) => coordinate(pack.map, n);
  return { sites, relay, pos };
}

// Keep just the visible board, public totals and decision boundary. Never pass
// either recording's hand, deck order or hidden draws to the dialog.
function frame(game: Match, revision: number, pack: Pack) {
  const { sites, pos } = locations(pack);
  const v = game.at(revision, 'spectator');
  const totals = (id: string) => {
    const p = required(v.players[id], 'duel seat');
    return {
      cp: p.cp,
      vp: p.vp,
      hp: v.pieces.reduce((sum, u) => sum + (u.owner === p.id ? u.hp : 0), 0),
    };
  };
  const seats = { A: totals('A'), B: totals('B') };
  const control = Object.fromEntries(
    sites.map((cell) => {
      const piece = v.pieces.find((p) => p.cell === cell);
      return [pos(cell), piece && mobile(cardById(pack.cards, piece.card)) ? piece.owner : null];
    }),
  );
  return { revision, round: v.round, seats, control, pieces: v.pieces, outcome: v.outcome };
}
type Frame = ReturnType<typeof frame>;

function campaignResult(game: Match) {
  if (!game.result || !describeMission(game)) return;
  const result = report(game);
  return {
    next: result.next ? missions[result.next].title : undefined,
    lost: crew.filter((member) => result.fallen.includes(member.id)).map((member) => member.name),
  };
}

function line(game: Match, tape: Transcript, common: number, pack: Pack) {
  const { relay } = locations(pack);
  const rounds = debrief(game).rounds.filter((r) => r.end > common);
  const relayScores = { A: 0, B: 0 };
  for (const round of rounds) {
    const site = round.sites.find((s) => s.cell === relay);
    if (site?.owner === 'A' || site?.owner === 'B') relayScores[site.owner] += site.vp;
  }
  return {
    action: tape.steps[common]?.events[0]?.text,
    after: frame(game, Math.min(common + 1, game.length), pack),
    latest: frame(game, game.length, pack),
    relayScores,
    rounds,
    mission: campaignResult(game),
  };
}

// Compare like-for-like scoring windows. A longer branch may include extra
// rounds, and a partially played line can still be waiting for its first score.
function roundDifference(left: DebriefRound[], right: DebriefRound[], elimination: boolean) {
  for (let i = 0; i < Math.min(left.length, right.length); i++) {
    const a = required(left[i], 'original round'),
      b = required(right[i], 'branch round');
    if (a.round !== b.round) throw Error('Incompatible scoring rounds.');
    const rows: { label: string; original: string; branch: string }[] = [];
    if (elimination) {
      const force = (r: DebriefRound, id: 'A' | 'B') => {
        const { count, hp } = r.forces[id];
        return count + ' in play · ' + hp + ' HP';
      };
      for (const seat of ['A', 'B'] as const) {
        const original = force(a, seat),
          branch = force(b, seat);
        if (original !== branch) rows.push({ label: seat, original, branch });
      }
    } else {
      const scored = (site: DebriefRound['sites'][number]) =>
        site.vp ? site.owner + ' +' + site.vp + ' VP' : 'Open';
      for (const [j, site] of a.sites.entries()) {
        const original = scored(site),
          branch = scored(required(b.sites[j], 'corresponding scoring site'));
        if (original !== branch) rows.push({ label: site.label, original, branch });
      }
    }
    if (rows.length) return { round: a.round, rows };
  }
  return undefined;
}

// A child can repeat the original's choices long after its declared fork.
// Rebuild both tapes before comparing orders. A parent tag alone proves neither
// an identical position nor when play actually diverged.
export function compare(original: Match, branch: Match) {
  const a = original.exportPrivate(),
    b = branch.exportPrivate();
  const rules = original.contentPack();
  const left = Match.load(rules, a),
    right = Match.load(rules, b);
  if (
    a.initial !== b.initial ||
    a.setup.seed !== b.setup.seed ||
    a.setup.first !== b.setup.first ||
    a.setup.seats.some((s, i) => s.deck !== b.setup.seats[i]?.deck)
  ) {
    throw Error('Choose two recordings with the same opening.');
  }
  let common = 0;
  while (common < Math.min(left.length, right.length)) {
    const x = required(a.steps[common], 'original decision'),
      y = required(b.steps[common], 'branch decision');
    if (
      x.command.seat !== y.command.seat ||
      x.command.action !== y.command.action ||
      x.hash !== y.hash
    )
      break;
    common++;
  }
  const originalLine = line(left, a, common, rules);
  const branchLine = line(right, b, common, rules);
  return {
    common,
    before: frame(left, common, rules),
    last: a.steps[common - 1]?.events.at(-1)?.text,
    original: originalLine,
    branch: branchLine,
    difference: roundDifference(originalLine.rounds, branchLine.rounds, !!rules.rules.elimination),
  };
}
type Comparison = ReturnType<typeof compare>;

// A supplied branch can claim a real recording ID and still have played
// different orders before its alleged fork. Never attach it without checking.
export function isSource(parent: Match, child: Match) {
  const fork = child.branch;
  if (!fork || !parent.result || parent.id !== fork.recording || parent.length <= fork.revision)
    return false;
  try {
    return (
      parent.snapshot(fork.revision).hash === fork.stateHash &&
      compare(parent, child).common >= fork.revision
    );
  } catch {
    return false;
  }
}

function remaining(f: Frame, seat: string) {
  return f.pieces.filter((p) => p.owner === seat).length;
}

function resultCard(label: string, line: Comparison['original'], pack: Pack) {
  const { after, latest, action } = line;
  const { outcome, seats, round } = latest;
  const score = pack.rules.elimination
    ? remaining(latest, 'A') + '–' + remaining(latest, 'B') + ' in play'
    : seats.A.vp + '–' + seats.B.vp;
  const verdict = !outcome
    ? 'In progress'
    : outcome.winner
      ? outcome.winner + ' wins' + (outcome.reason === 'More HP' ? ' on HP' : '')
      : 'Draw';
  const mission = line.mission;
  const notes = [
    pack.rules.elimination ? seats.A.hp + '–' + seats.B.hp + ' HP' : undefined,
    mission?.next ? 'Next · ' + mission.next : undefined,
    mission ? 'Lost · ' + (mission.lost.join(', ') || 'None') : undefined,
  ].filter(Boolean);
  return `<section><small>${label}</small><h3>${esc(action ?? 'No next order')}</h3>
    <div><strong>${score}</strong><span>${esc(verdict)} · R${round}</span></div>
    ${notes.map((note) => `<span>${esc(note)}</span>`).join('')}
    <small>Decision ${after.revision} → ${latest.revision}</small></section>`;
}
function impact(data: Comparison, pack: Pack) {
  const { original: a, branch: b, difference } = data;
  if (!a.action && !b.action) return 'Both recordings contain exactly the same orders.';
  if (!a.action || !b.action)
    return 'One recording stops here. No different order has been played yet.';
  if (!difference) {
    if (!a.rounds.length || !b.rounds.length)
      return 'Compare the first orders below. Both sides must pass to finish the round.';
    const last = Math.min(a.rounds.at(-1)!.round, b.rounds.at(-1)!.round);
    return (
      (pack.rules.elimination ? 'Piece and HP totals' : 'Scoring sites') +
      ' matched through round ' +
      last +
      '.'
    );
  }
  if (pack.rules.elimination)
    return 'At the round cap, count surviving pieces first. Total HP breaks a tie.';
  // Pick the changed site with the largest difference across the two lines.
  const scores = (rounds: DebriefRound[], label: string, seat: string) =>
    rounds.reduce(
      (n, r) => n + (r.sites.find((site) => site.label === label && site.owner === seat)?.vp ?? 0),
      0,
    );
  const totals = difference.rows.flatMap(({ label }) =>
    ['A', 'B'].map((seat) => {
      const original = scores(a.rounds, label, seat),
        branch = scores(b.rounds, label, seat);
      return { label, seat, original, branch, gap: Math.abs(original - branch) };
    }),
  );
  const best = totals.sort((x, y) => y.gap - x.gap)[0];
  if (!best?.gap)
    return 'Site totals matched after the split, but the points came in different rounds.';
  return (
    'After the split, ' +
    best.seat +
    ' earned ' +
    best.original +
    ' VP at ' +
    best.label +
    ' in the original and ' +
    best.branch +
    ' VP in the branch.'
  );
}

function changes({ difference }: Comparison, pack: Pack) {
  if (!difference) return '';
  const label = pack.rules.elimination ? 'First force difference' : 'First scoring difference';
  return `<section class="compare-change">
    <small>Round ${difference.round} · ${label}</small>
    ${difference.rows.map((row) => `<div><b>${row.label}</b><span><small>Original</small> ${esc(row.original)}</span><span><small>Branch</small> ${esc(row.branch)}</span></div>`).join('')}
  </section>`;
}

function table(data: Comparison, stage: 'after' | 'latest', pack: Pack) {
  const { sites, pos, relay } = locations(pack);
  const { before, original, branch } = data;
  const frames = [before, original[stage], branch[stage]];
  const row = (title: string, read: (f: Frame) => string) =>
    `<tr><th scope="row">${esc(title)}</th>${frames.map((f) => '<td>' + esc(read(f)) + '</td>').join('')}</tr>`;
  const rows: string[] = [];
  // Only shared pieces have a stable identity in both lines. Newly deployed
  // pieces on opposite branches can share an ID while being different cards.
  for (const unit of before.pieces) {
    const hp = (f: Frame) => f.pieces.find((u) => u.id === unit.id)?.hp ?? 0;
    if (hp(original.after) !== unit.hp || hp(branch.after) !== unit.hp) {
      rows.push(
        row(cardById(pack.cards, unit.card).name + ' HP · ' + pos(unit.cell), (f) => String(hp(f))),
      );
    }
  }
  for (const key of ['hp', 'cp', 'vp'] as const) {
    if (key === 'vp' && pack.rules.elimination) {
      rows.push(row('In play · A / B', (f) => remaining(f, 'A') + ' / ' + remaining(f, 'B')));
      continue;
    }
    rows.push(
      row(
        (key === 'hp' ? 'Total HP' : key.toUpperCase()) + ' · A / B',
        (f) => f.seats.A[key] + ' / ' + f.seats.B[key],
      ),
    );
  }
  for (const cell of [relay, ...sites.filter((n) => n !== relay)]) {
    if (cell === undefined || (pack.rules.elimination && pack.map.tiles[cell] !== 'relay'))
      continue;
    rows.push(row(pos(cell) + ' control', (f) => f.control[pos(cell)] ?? 'Open'));
  }
  return `<table aria-label="${stage === 'after' ? 'After next order' : 'Latest positions'} compared to the shared position">
    <thead><tr><th scope="col">Decision</th>${['Shared', 'Original', 'Branch'].map((heading, i) => '<th scope="col">' + heading + '<br>' + required(frames[i], 'comparison frame').revision + '</th>').join('')}</tr></thead>
    <tbody>${rows.join('')}</tbody></table>`;
}

export function showComparison(
  original: Match,
  branch: Match,
  retry?: (common: number) => void,
  returnToOriginal?: (common: number) => void,
  back?: () => void,
  backLabel = 'Back to debrief',
) {
  const data = compare(original, branch),
    content = original.contentPack();
  const { before, common } = data;
  dialog(
    'Compare branches',
    `<div class="comparison">
    <small>Last shared decision ${common} · Round ${before.round}</small>
    <p>${esc(data.last ?? 'Same opening position')}</p>
    <div class="compare-results">${resultCard('Original', data.original, content)}${resultCard('Branch', data.branch, content)}</div>
    ${changes(data, content)}
    <p>${esc(impact(data, content))}</p>
    <div class="compare-switch" role="group" aria-label="Positions to compare">
      <button data-compare="after" aria-pressed="true">After next order</button>
      <button data-compare="latest" aria-pressed="false">Latest positions</button>
    </div>
    <div data-compare-grid aria-live="polite">${table(data, 'after', content)}</div>
    <footer>${back ? `<button data-compare="back">${esc(backLabel)}</button>` : ''}
    ${retry && !before.outcome ? `<button data-compare="retry" class="primary">Branch again at ${common}</button>` : ''}
    ${returnToOriginal ? '<button data-compare="original">View original</button>' : ''}</footer>
  </div>`,
  );
  const panel = $('panel');
  const button = (name: string) =>
    panel.querySelector<HTMLButtonElement>('[data-compare="' + name + '"]');
  for (const stage of ['after', 'latest'] as const) {
    button(stage)!.onclick = () => {
      button('after')!.setAttribute('aria-pressed', String(stage === 'after'));
      button('latest')!.setAttribute('aria-pressed', String(stage === 'latest'));
      panel.querySelector('[data-compare-grid]')!.innerHTML = table(data, stage, content);
    };
  }
  function wire(name: string, action?: (common: number) => void) {
    const btn = button(name);
    if (btn && action)
      btn.onclick = () => {
        close();
        action(common);
      };
  }
  if (back) button('back')!.onclick = back;
  wire('retry', retry);
  wire('original', returnToOriginal);
  panel.querySelector<HTMLButtonElement>('header button')?.focus({ preventScroll: true });
}
