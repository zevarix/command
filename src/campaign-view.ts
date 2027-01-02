import { cardById } from './rules/cards';
import { $, art, close, dialog, esc, icon, pad } from './ui';
import { standardPack } from './pack';
import type { Match } from './replay';
import {
  beginMission,
  describeMission,
  missions,
  readArchive,
  recordMission,
  report,
  type ArchiveEntry,
  type Mission,
  type Report,
} from './campaign';
import { isSource, showComparison } from './compare';
import { skirmishMission, turnNames } from './victory';
import './campaign.css';

interface Options {
  game: Match;
  original?: Match | undefined;
  back: () => void;
  launch: (game: Match, source?: Match, cursor?: number) => void;
  debrief?: (current: Match, returnToReport: () => void, verifiedParent?: Match) => void;
}

const missionArt = (key: Mission) => esc(art(cardById(standardPack.cards, missions[key].art).art));
const ranks: Record<string, string> = { '0': 'Ready', '1': 'Veteran', '2': 'Elite', x: 'Lost' };

function route(stage: number, final: Mission | undefined) {
  const last = final ? missions[final].title : 'Two exits';
  return (
    '<ol class="route" aria-label="Mission route">' +
    ['Last Light', 'Switchyard', last]
      .map(
        (title, i) =>
          '<li ' +
          (i + 1 === stage ? 'aria-current="step"' : '') +
          '><small>' +
          pad(i + 1) +
          '</small> ' +
          title +
          '</li>',
      )
      .join('') +
    '</ol>'
  );
}
function roster(game: Match, result?: Report) {
  const status = describeMission(game)!;
  const members = status.crew
    .map((c, i) => {
      const rank = result?.ranks[i] ?? c.status;
      const change = rank !== c.status;
      return `<li data-rank="${rank}">
      <img alt="" src="${esc(art(cardById(standardPack.cards, c.template).art))}">
      <span><b>${c.name}</b> · ${c.role}<small>${c.id} · ${change && rank !== 'x' ? '↑ ' : ''}${ranks[rank]}</small></span>
    </li>`;
    })
    .join('');
  const remaining = status.crew.filter((c, i) => (result?.ranks[i] ?? c.status) !== 'x').length;
  return `<details class="orbit-crew"><summary>Squad roster · ${remaining} of 12 active</summary>
    <p>A deployed survivor earns +1 HP after one mission and +1 ATK after two. A lost squad member stays out. A reserve keeps its rank. Relief escorts fill a shortage below two.</p>
    <ul>${members}</ul></details>`;
}

function summary(r: Report, game: Match) {
  const { crew } = describeMission(game)!;
  const names = (list: string[]) =>
    crew
      .filter((c) => list.includes(c.id))
      .map((c) => c.name)
      .join(', ') || 'None';
  const promoted = crew
    .filter((c, i) => c.status !== r.ranks[i] && r.ranks[i] !== 'x')
    .map((c) => c.id);
  return `<section class="orbit-result">
    <b>${r.outcome} · ${r.vp[0]}–${r.vp[1]}</b><span>Round ${r.round} · ${r.heldCenter ? 'D4 held' : 'D4 unsecured'}</span>
    <p><span>Promoted</span> ${names(promoted)}</p><p><span>Lost</span> ${names(r.fallen)}</p></section>`;
}
function branchPicker(game: Match) {
  const options: string[] = [];
  for (let i = 0; i < game.length; i++) {
    const v = game.at(i, 'spectator');
    if (v.decision !== 'A') continue;
    const action = game.events(i + 1, i)[0];
    if (action?.kind === 'activate') continue;
    const text = action?.text.replace(/^A /, '') ?? 'Order';
    options.push(`<option value="${i}">R${v.round} · #${i} · ${esc(text)}</option>`);
  }
  return `<details class="orbit-replay">
    <summary>Replay or change an order</summary>
    <p>Pick a decision to see the original order. Branch to play a new line. The old mission and its follow-ups stay in the archive.</p>
    <select id="orbit-cursor" aria-label="Decision to revisit">${options.join('')}</select>
    <div class="orbit-actions"><button data-orbit="watch">${icon('eye')} Watch from here</button>
      <button data-orbit="fork">${icon('next')} Branch here</button></div>
  </details>`;
}
function history(entries: ArchiveEntry[], current: Match | undefined) {
  const cards = entries
    .map(({ game, id, report: r }, i) => {
      const stamp = game.branch ? 'Branch at #' + game.branch.revision : 'Original mission';
      const from = r.previous === 'root' ? '' : ` · after ${r.previous.slice(0, 5)}`;
      return `<button data-orbit="record" data-index="${i}"${id === current?.id ? ' aria-current="true"' : ''}>
      <img alt="" src="${missionArt(r.mission)}">
      <span><small>${stamp} · ${id.slice(0, 5)}${from}</small>
      <b>${missions[r.mission].title}</b> · ${r.outcome} ${r.vp[0]}–${r.vp[1]}</span>${icon('right')}</button>`;
    })
    .join('');
  return entries.length
    ? `<details class="orbit-log"><summary>Mission archive · ${entries.length}</summary>
    <p>Campaign missions use alternating turns. Choose a report to resume its path or branch from an order. Modified rematches stay outside this archive.</p>${cards}</details>`
    : '';
}

function finale(r: Report) {
  if (r.outcome === 'Victory')
    return r.mission === 'lift'
      ? 'The tug slips into clear orbit with its crew aboard.'
      : 'The backup shuttle carries the last survivors out.';
  if (r.outcome === 'Draw') return 'The crew reaches shelter, but the station is still contested.';
  return 'The shuttle window closes before launch. Revisit an earlier order to try another escape.';
}

export function openCampaign({ game, original, back, launch, debrief }: Options) {
  let entries: ArchiveEntry[] = [],
    warning = '';
  const active = describeMission(game);
  const content = game.contentPack();
  const rematch = skirmishMission(content);
  if (active && game.result) {
    try {
      recordMission(game);
    } catch {
      warning =
        'This report could not be saved. Export your recording in Game menu before leaving this match.';
    }
  }
  try {
    const archive = readArchive();
    entries = archive.entries;
    if (archive.unavailable)
      warning += ' Some saved reports need a compatible build. They remain untouched.';
  } catch {
    warning = 'Campaign storage is unavailable. Enable browser storage to save between missions.';
  }

  function show(selected?: Match) {
    const current = selected ?? beginMission(undefined, 0);
    const state = describeMission(current)!;
    const { stage, mission, details } = state;
    const res = current.result ? report(current) : undefined;
    const parentId = current.branch?.recording;
    const candidate =
      parentId &&
      (original?.id === parentId ? original : entries.find((e) => e.id === parentId)?.game);
    const source = candidate && isSource(candidate, current) ? candidate : undefined;
    const next = res?.next;
    const choice = next ? missions[next] : undefined;
    const stamp = selected
      ? (current.branch ? 'Branch at #' + current.branch.revision : 'Original') +
        ' · ' +
        (res ? 'Mission report' : 'In progress')
      : 'Solo campaign';
    const final = stage === 3 ? mission : stage === 2 ? next : undefined;
    const primary = selected
      ? res
        ? next
          ? 'Continue to ' + choice!.title
          : 'Start another run'
        : 'Resume mission'
      : 'Start Last Light';
    const action = selected ? (res ? (next ? 'continue' : 'start') : 'resume') : 'start';
    const transition = next
      ? `<section class="orbit-next"><small>Next · ${missions[next].title}</small>
        <p>${choice!.story} ${choice!.objective}</p></section>`
      : res
        ? `<section class="orbit-next"><small>Campaign complete</small><p>${finale(res)}</p></section>`
        : '';
    const soloHint = selected
      ? ''
      : 'Survivors gain permanent upgrades. Defeated squad members are lost for this run.';
    const markup = `<section id="orbit">
      ${rematch ? `<p class="orbit-hint">Your ${esc(rematch)} rematch is separate from this campaign. It uses ${esc(turnNames[content.rules.turns ?? 'classic'])} turns and won’t change your squad or route.</p>` : ''}
      ${route(stage, final)}
      <div class="orbit-cover"><img alt="" src="${missionArt(mission)}">
        <div><small>${stamp} · ${pad(stage)} / 03</small><h3>${details.title}</h3>
          <span>${details.goal} VP · ${details.rounds} rounds · ${details.first === 'A' ? 'You move first' : 'Security moves first'}</span></div></div>
      ${res ? summary(res, current) : `<p>${details.story} ${details.objective}</p>`}
      ${transition}
      ${soloHint ? `<p class="orbit-hint">${soloHint}</p>` : ''}
      <p role="alert" id="orbit-alert">${esc(warning)}</p>
      <div class="orbit-actions">
        <button class="primary" data-orbit="${action}">${icon('play')}${primary}</button>
        ${res && debrief ? '<button data-orbit="debrief">Round debrief</button>' : ''}
        ${res && source ? '<button data-orbit="compare">Compare branches</button><button data-orbit="origin">Original report</button>' : ''}
        ${selected && action !== 'start' ? '<button data-orbit="start">New run</button>' : ''}
      </div>
      ${res && current.branch && !source ? '<p class="orbit-hint">The original recording is unavailable. You can still replay or branch from this report.</p>' : ''}
      ${res ? branchPicker(current) : ''}
      ${roster(current, res)}
      ${history(entries, selected)}
      <footer><button data-orbit="back">${icon('left')} Game menu</button>
      <small>${warning ? 'Check storage' : 'Saved on this device'}</small></footer>
    </section>`;
    dialog('Broken Orbit', markup);
    const root = $('orbit');
    root.addEventListener('click', (e) => {
      const target = (e.target as Element).closest<HTMLButtonElement>('button[data-orbit]');
      if (!target) return;
      e.stopPropagation();
      try {
        const action = target.dataset['orbit'];
        if (action === 'back') return back();
        if (action === 'resume') return close();
        if (action === 'start') return launch(beginMission());
        if (action === 'continue') return launch(beginMission(current));
        if (action === 'record') {
          const entry = entries[Number(target.dataset['index'])];
          if (entry) show(entry.game);
          return;
        }
        if (action === 'debrief' && res) return debrief?.(current, () => show(current), source);
        if (action === 'compare' && res && source)
          return showComparison(
            source,
            current,
            undefined,
            undefined,
            () => show(current),
            'Back to report',
          );
        if (action === 'origin' && source) return show(source);
        const cursor = Number(($('orbit-cursor') as HTMLSelectElement).value);
        if (action === 'watch') return launch(current, source, cursor);
        if (action === 'fork') return launch(current.fork(cursor), current);
      } catch {
        $('orbit-alert').textContent =
          'Could not change missions. Your current game is still open. Check browser storage and try again.';
      }
    });
    root.querySelector<HTMLButtonElement>('.primary')?.focus({ preventScroll: true });
  }
  show(active ? game : entries[0]?.game);
}
