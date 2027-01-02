import { cardById } from './rules/cards';
import { required } from './required';
import { debrief, coordinate, type DebriefRound } from './debrief';
import { afterAction, type AfterAction } from './after-action';
import { moments } from './moments';
import { turnNames } from './victory';
import { foundations } from './pack';
import type { Match } from './replay';
import { $, dialog, esc, icon, pad } from './ui';
import './debrief.css';

type Side = 'A' | 'B';
const sides = ['A', 'B'] as const;
interface Review {
  seat: Side;
  cursor: number | null;
  select: (side: Side, at: number) => void;
  back?: (() => void) | undefined;
  watch: (at: number) => void;
  fork: (at: number) => void;
  compare?: (() => void) | undefined;
  customize?: (() => void) | undefined;
}
const tone = (s: string | undefined | null) => (s === 'A' ? 'A' : s === 'B' ? 'B' : 'neutral');

function snapshot(game: Match, r: DebriefRound, vp: boolean) {
  const { map, cards } = game.contentPack();
  const v = game.at(r.end - 1, 'spectator');
  const cells = Array.from({ length: map.tiles.length }, (_, i) => {
    const cell = (map.height - 1 - Math.floor(i / map.width)) * map.width + (i % map.width);
    const tile = map.tiles[cell],
      unit = v.pieces.find((p) => p.cell === cell);
    const locked = v.blocked.includes(cell);
    const label = [
      coordinate(map, cell),
      tile,
      locked ? 'blocked' : '',
      unit ? unit.owner + ' · ' + cardById(cards, unit.card).name + ' · ' + unit.hp + ' HP' : '',
    ]
      .filter(Boolean)
      .join(' · ');
    return `<span class="${tile}${locked ? ' blocked' : ''}" title="${esc(label)}">${unit ? `<b class="${tone(unit.owner)}">${esc(unit.owner)}</b>` : tile === 'relay' ? '✦' : tile === 'objective' ? '◇' : ''}</span>`;
  }).join('');
  const sites = r.sites
    .map(
      (s) =>
        `<span class="${tone(s.owner)}"><i aria-hidden="true">${s.relay ? '✦' : '◇'}</i> ${esc(s.label)} <b>${esc(s.owner ?? 'Open')}</b></span>`,
    )
    .join('');
  const row = (s: Side) => {
    const f = r.forces[s];
    return `<tr class="${s}"><th scope="row">${s}</th>${vp ? `<td>${r.after[s]} <b>+${r.gained[s]}</b></td>` : ''}<td>${f.count}</td><td>${f.hp}</td><td>${f.lost}</td><td>+${f.relay}</td></tr>`;
  };
  return `<div class="db-position">
    <div class="db-grid" role="img" style="--cols:${map.width};--rows:${map.height}" aria-label="Board at the close of round ${r.round}. ${esc(v.pieces.map((p) => p.owner + ' ' + cardById(cards, p.card).name + ' on ' + coordinate(map, p.cell)).join('. '))}">${cells}</div>
    <div><small>Round ${pad(r.round)} · ${esc(r.first)} opened</small>
    <div class="db-sites">${sites || 'No sites'}</div>
    <table aria-label="Round ${r.round} totals"><thead><tr><th>Side</th>${vp ? '<th>VP</th>' : ''}<th>Alive</th><th>HP</th><th>Lost</th><th>CP</th></tr></thead>
    <tbody>${sides.map(row).join('')}</tbody></table>
    <p>Lost this round · CP from relays ${r.end === game.length ? '(no next round)' : 'for next round'}</p>
    </div></div>
    <div class="db-actions"><button data-watch="${r.start}">${icon('play')} Watch round ${r.round}</button><button data-watch="${r.end - 1}">${icon('eye')} View round end</button></div>`;
}

function reportMarkup(summary: AfterAction, side: Side) {
  const { alternatives, spending } = summary;
  const over = spending.filter((row) => !row.final && row.excess);
  const peak = [...over].sort((a, b) => b.excess - a.excess)[0];
  const total = over.reduce((sum, row) => sum + row.excess, 0);
  const final = spending.find((r) => r.final);
  const controls = (at: number) => `<div class="aar-actions">
    <button data-aar-watch="${at}" aria-label="Watch original at decision ${at}">${icon('play')} Watch</button>
    <button data-aar-try="${at}" aria-label="Try an alternative at decision ${at}">Try again ${icon('right')}</button>
  </div>`;
  const examples = alternatives
    .map(
      (row) => `<article data-aar="${row.kind}">
    <small>${icon(row.kind === 'attack' ? 'aim' : row.kind === 'support' ? 'deploy' : 'flag')} R${pad(row.round)} · Decision ${row.revision}</small>
    <h3>${row.kind === 'attack' ? 'Another shot' : row.kind === 'support' ? 'Reinforce' : 'Take a site'}</h3>
    <p>${esc(row.recorded)}</p>
    <p><b>${esc(row.proposed)}</b></p>
    <p>${esc(row.effect)}</p>
    ${controls(row.revision)}</article>`,
    )
    .join('');
  const spendingReview = peak ?? final;
  return `<div class="aar-header"><h2>After Action Report</h2><small>Seat ${side} · Public board</small></div>
    <p>Review choices from this seat’s perspective. Try a legal line on a branch to see how the response changes.</p>
    <div class="aar-grid ${side}">
      ${
        spendingReview
          ? `<article data-aar="budget">
        <small>${icon('bolt')} R${pad(spendingReview.round)} · Decision ${spendingReview.revision}</small>
        <h3>${peak ? total + ' CP above bank limits' : 'Final budget'}</h3>
        ${
          peak
            ? `<p>At the end of round ${peak.round}, ${peak.cp} CP remained. ${peak.kept} carried over and ${peak.excess} expired.</p>
          <div class="aar-gauge" aria-hidden="true">${Array.from({ length: peak.cp }, (_, i) => (i < peak.kept ? '<i></i>' : '<i class="expired"></i>')).join('')}</div>`
            : ''
        }
        ${final ? `<p>${final.cp} CP remained when the match ended.</p>` : ''}
        <p>Check for a playable card before passing. Only your private hand can show what you could afford.</p>
        ${controls(spendingReview.revision)}</article>`
          : ''
      }
      ${examples}
    </div>${examples || spendingReview ? '' : '<p>No alternate lines found for this seat. Revisit a round to explore your own.</p>'}`;
}

export function showDebrief(game: Match, options: Review) {
  const report = debrief(game);
  const last = report.rounds.at(-1);
  if (!report.outcome || !last) return;
  const pack = game.contentPack(),
    info = pack.presentation ?? foundations;
  const v = game.at(game.length, 'spectator');
  const vp = report.mode === 'vp',
    winner = report.outcome.winner;
  const name = (s: Side) => {
    const { deck } = required(v.players[s], 'seat');
    return esc(info.factions[deck] ?? deck);
  };
  const stat = (r: DebriefRound, s: Side) => (vp ? r.after[s] : r.forces[s].count);
  const score = (r: DebriefRound) =>
    `<b class="A">${stat(r, 'A')}</b> – <b class="B">${stat(r, 'B')}</b>`;
  const rules = vp ? report.goal + ' VP' : 'Elimination';
  const location = report.mission ?? info.mapName;
  let side = options.seat;
  let selected =
    report.rounds.find(
      (r) => options.cursor !== null && r.start <= options.cursor && options.cursor < r.end,
    ) ?? last;
  const cache = new Map<Side, ReturnType<typeof moments>>();
  const notes = new Map<Side, AfterAction>();
  dialog(
    'Match debrief',
    `<section id="debrief" class="debrief">
    <div class="db-summary ${tone(winner)}">
      <div><small>${esc(location)} · ${esc(turnNames[pack.rules.turns ?? 'classic'])}${pack.rules.balance ? ' · Balance trial' : ''} · ${rules} · ${report.cap} ${report.cap === 1 ? 'round' : 'rounds'}${report.branch !== undefined ? ' · Branch at ' + report.branch : ''}${report.modified ? ' · Custom rules' : ''}</small>
      <h2>${winner ? `Seat ${esc(winner)} wins` : 'Draw'}</h2>
      <p>${esc(report.reason)}</p></div>
      <div class="db-score">${score(last)}<small>${vp ? 'Final VP' : 'Survivors'}</small></div>
    </div>
    <div class="db-factions">${sides.map((s) => `<span class="${s}"><b>${s}</b> ${name(s)}</span>`).join('')}</div>
    <div class="db-columns">
      <section><h2>Round by round</h2><p>Select a round to see ${vp ? 'the score' : 'surviving forces'} and final positions.</p>
        <div class="db-rounds" role="group" aria-label="Completed rounds">${report.rounds.map((r) => `<button data-round-select="${r.round}" aria-label="Round ${r.round}, A ${stat(r, 'A')}, B ${stat(r, 'B')}"><small>R${pad(r.round)}</small><span>${score(r)}</span></button>`).join('')}</div>
        <div id="db-snapshot" aria-live="polite"></div>
      </section>
      <section><div class="db-heading"><h2>Revisit a decision</h2><div role="group" aria-label="Decisions for seat">${sides.map((s) => `<button data-side="${s}" class="${s}" aria-label="Seat ${s}">${s}</button>`).join('')}</div></div>
        <p>Watch the original or try a new move on a separate branch.</p>
        <div id="db-choices" aria-live="polite"></div>
      </section>
    </div>
    <section id="after-action" aria-label="After Action Report"></section>
    <footer>${options.back ? '<button data-review="back">' + icon('left') + ' Back to report</button>' : ''}
    ${options.compare ? '<button data-review="compare">' + icon('history') + ' Compare with original</button>' : ''}
    ${options.customize ? '<button data-review="customize">' + icon('reset') + ' Customize rematch</button>' : ''}</footer>
    <p role="alert"></p>
  </section>`,
  );
  const root = $('debrief');
  function updateRound() {
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-round-select]'))
      b.setAttribute('aria-pressed', String(Number(b.dataset['roundSelect']) === selected.round));
    $('db-snapshot').innerHTML = snapshot(game, selected, vp);
  }
  function choices() {
    for (const b of root.querySelectorAll<HTMLButtonElement>('[data-side]'))
      b.setAttribute('aria-pressed', String(b.dataset['side'] === side));
    if (!cache.has(side)) cache.set(side, moments(game, side, report));
    if (!notes.has(side)) notes.set(side, afterAction(game, side));
    $('after-action').innerHTML = reportMarkup(notes.get(side)!, side);
    $('db-choices').innerHTML =
      cache
        .get(side)!
        .map(
          (m) => `
      <article class="${side}"><div><small>R${pad(m.round)} · Decision ${m.revision}</small>
      <h3>${esc(m.title)}</h3><p>${esc(m.detail)}</p></div>
      <div><button data-watch="${m.revision}" aria-label="Watch decision ${m.revision}">Watch</button>
      <button data-try="${m.revision}" aria-label="Try decision ${m.revision}">Try ${icon('right')}</button></div></article>`,
        )
        .join('') ||
      `<p>No suggested alternatives for seat ${side}. Watch a round and use Take Command to choose your own turning point.</p>`;
  }
  updateRound();
  choices();
  root.onclick = (e) => {
    const btn = (e.target as Element).closest('button');
    if (!btn) return;
    e.stopPropagation();
    const d = btn.dataset;
    try {
      if (d['roundSelect']) {
        selected = report.rounds.find((r) => r.round === Number(d['roundSelect']))!;
        updateRound();
      }
      if (d['side']) {
        side = d['side'] as Side;
        choices();
      }
      const reviewAt = d['aarWatch'] ?? d['aarTry'];
      if (reviewAt !== undefined)
        selected =
          report.rounds.find((r) => r.start <= Number(reviewAt) && Number(reviewAt) < r.end) ??
          selected;
      options.select(side, selected.start);
      if (d['aarWatch'] !== undefined) options.watch(Number(d['aarWatch']));
      if (d['aarTry'] !== undefined) options.fork(Number(d['aarTry']));
      if (d['watch']) options.watch(Number(d['watch']));
      if (d['try']) options.fork(Number(d['try']));
      if (d['review'] === 'back') options.back?.();
      if (d['review'] === 'compare') options.compare?.();
      if (d['review'] === 'customize') options.customize?.();
    } catch (err) {
      const alert = root.querySelector<HTMLElement>('[role=alert]')!;
      alert.textContent = (err as Error).message;
      alert.scrollIntoView({ block: 'nearest' });
    }
  };
  root.querySelector<HTMLButtonElement>('[aria-pressed=true]')!.focus({ preventScroll: true });
}
