import { cardById } from './rules/cards';
import { required } from './required';
import '@fontsource/barlow/latin-500.css';
import '@fontsource/barlow/latin-700.css';
import '@fontsource/barlow-condensed/latin-600.css';
import '@fontsource/barlow-condensed/latin-700.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import './style.css';
import './duel.css';
import { OrderPlan, undoTarget, undoOrder } from './planning';
import { planTools, reviewPlan } from './planning-view';
import { mountAdvisor } from './advisor-view';
import { playerOptions, aiLabel, bindOpponents } from './opponents-view';
import { openLab } from './lab-view';
import {
  intelLabel,
  showIntel,
  forecastPrompt,
  threatsOn,
  toggleThreats,
  resetThreats,
} from './intel-view';
import './tactics.css';
import { orderButton } from './order-buttons';
import { turnFlow } from './turn-flow';
import { directionalPack } from './facing';
import { defenseButton, orderTips } from './defense';
import { installControls } from './controls';
import { showShelf, shelf } from './shelf-view';
import './compare.css';
import { showComparison, examplePair } from './compare';
import { Practice } from './practice';
import { trainingUI, chooseLesson, rememberDrill, lastDrill } from './training';
import {
  $,
  icon,
  tool,
  cardFace,
  showManual,
  inspect,
  dialog,
  close,
  pos,
  mark,
  esc,
  pad,
  faceArt,
} from './ui';
import { standardPack, setup, foundations } from './pack';
import { present, names, sceneTitle, factionClass } from './presentation';
import { openWorkshop, readDraft } from './workshop';
import { loadManifest } from './manifest';
import { openTeams } from './teams-view';
import { showDebrief } from './debrief-view';
import { openCampaign } from './campaign-view';
import { recordMission, missionName } from './campaign';
import { Match } from './replay';
import { skirmishPack, skirmishMission, turnNames } from './victory';
import { secondSeat } from './trial-copy';
import { pairTrial } from './trial-pair';
import {
  bindVictory,
  readTrial,
  readTurns,
  readVictory,
  victorySettings,
  eliminationStatus,
  forces,
  showVictory,
} from './victory-settings';
import {
  Autosave,
  cloudbreak,
  embedded,
  openRecording,
  portableRecording,
  saveKey,
  type Mode,
  type Modes,
} from './autosave';
import { Mixer } from './audio';
import { cuesFor } from './cues';
import { choose } from './bot';
import { table } from './table';
import type { Action, Observation, Pack } from './types';

const hideOrderTip = orderTips();
let pack = standardPack;
const autosave = new Autosave();
const panel = $('panel') as HTMLDialogElement;
let viewPack: Pack | undefined, map: ReturnType<typeof table>;
function shuffleSeed(previous?: number) {
  const n = required(crypto.getRandomValues(new Uint32Array(1))[0], 'random seed');
  return n === previous ? (n + 1) >>> 0 : n;
}
const requestedSeed = new URLSearchParams(location.search).get('seed');
const openingSeed =
  requestedSeed && /^\d{1,10}$/.test(requestedSeed) && Number(requestedSeed) <= 0xffffffff
    ? Number(requestedSeed)
    : shuffleSeed();
let game = new Match(pack, setup(openingSeed, undefined, 'A')),
  modes: Modes = { A: 'human', B: 'standard' };
let plan: OrderPlan | undefined;
let undoFloor = 0;
let perspective = 'A',
  hidden = false,
  cardIndex: number | null = 0,
  tile: number | null = null;
let selected: number | null = null;
let replay: number | null = null,
  running = false,
  speed = 1,
  original: Match | undefined;
let timer: number | undefined;
const mixer = new Mixer(soundUI);
let v: Observation,
  options: Action[] = [],
  ready: Action[] = [],
  preview: Observation | undefined,
  start: Action | undefined;
let practice: Practice | undefined,
  review: number | null = null;
const live = () => !practice && replay === null && !game.result;
const canPlay = () => live() && !hidden && modes[game.decision] === 'human';
const hotseat = () => Object.values(modes).every((m) => m === 'human');
const piece = (id?: string) => v.pieces.find((p) => p.id === id);
const here = (n: number | null) => v.pieces.find((p) => p.cell === n);
const title = (seat: string) => esc(names[required(v.players[seat], 'player').deck]);
const roundName = () =>
  game.branch
    ? 'Unranked branch'
    : missionName(pack)
      ? 'Broken Orbit'
      : skirmishMission(pack)
        ? 'Unranked skirmish'
        : pack.id.startsWith('custom.')
          ? 'Workshop · Unranked'
          : hotseat()
            ? 'Local hotseat'
            : Object.values(modes).every((m) => m !== 'human')
              ? 'AI exhibition'
              : 'Skirmish';
const actionBtn = (a: Action, label = a.label, style = '', key = '') =>
  orderButton(
    a,
    v.pieces,
    label,
    style,
    key,
    false,
    a.kind === 'pass' && v.passes > 0 && pack.rules.turns !== 'full',
    !!v.pieces.find((p) => p.id === v.activation?.piece)?.facing,
  );
const button = (key: string, label: string, style = '') =>
  `<button class="${style}" data-do="${key}">${label}</button>`;
const bindings = {
  left: ['left', 'Rotate left'],
  right: ['right', 'Rotate right'],
  in: ['zoom', 'Zoom in'],
  out: ['minus', 'Zoom out'],
  top: ['top', 'Overhead view'],
  reset: ['reset', 'Reset view'],
} as const;
function useBoard(content: Pack) {
  if (viewPack === content) return;
  const mission = missionName(content) ?? skirmishMission(content);
  present(content, mission);
  if (
    !viewPack ||
    !!content.rules.elimination !== !!viewPack.rules.elimination ||
    JSON.stringify([content.map, content.cards, !!content.presentation]) !==
      JSON.stringify([viewPack.map, viewPack.cards, !!viewPack.presentation])
  ) {
    map?.destroy();
    map = table(pick, content);
    $('camera').innerHTML = map.has3d
      ? Object.entries(bindings)
          .map(([k, [s, l]]) => tool('cam-' + k, s, l))
          .join('')
      : '<small>2D overhead</small>';
  }
  viewPack = content;
  $('game').dataset['pack'] = content.id;
  const name = content.presentation?.title ?? foundations.title;
  document.querySelector('.identity small')!.textContent = name;
  document.title = name + ' · Command';
}
function soundUI() {
  const on = mixer.prefs.on;
  for (const b of document.querySelectorAll<HTMLButtonElement>(
    '[data-do=sound],[data-do=quick-sound]',
  )) {
    const label = on ? 'Sound on' : 'Sound off';
    b.title = (on ? 'Mute' : 'Enable sound') + ' · Music and effects in Game menu';
    b.setAttribute('aria-pressed', String(on));
    b.setAttribute('aria-label', label);
    b.innerHTML =
      icon(on ? 'sound' : 'mute') +
      (b.dataset['do'] === 'sound' ? '<span>' + label + '</span>' : '');
  }
  const name = document.getElementById('track-title');
  if (name && name.textContent !== mixer.status) name.textContent = mixer.status;
  for (const output of document.querySelectorAll<HTMLOutputElement>('[data-volume]'))
    output.value = mixer.prefs[output.dataset['volume'] as 'music' | 'effects'] + '%';
}
function mixerPanel() {
  const sliders = (['music', 'effects'] as const)
    .map(
      (key) =>
        `<label>${key === 'music' ? 'Music' : 'Effects'}<input type="range" min="0" max="100" value="${mixer.prefs[key]}" data-audio="${key}" aria-label="${key === 'music' ? 'Music volume' : 'Effects volume'}"><output data-volume="${key}"></output></label>`,
    )
    .join('');
  return `<section class="mixer" aria-label="Audio">
  <div><div><small>${esc(sceneTitle)} · Audio</small><strong id="track-title" aria-live="polite"></strong></div>${tool('sound', 'mute', 'Sound off', true)}</div>
  <div>${sliders}</div></section>`;
}
function sky() {
  const c = $('stars') as HTMLCanvasElement;
  c.width = innerWidth;
  c.height = innerHeight;
  const ctx = c.getContext('2d')!;
  for (let i = 0; i < (c.width * c.height) / 1300; i++) {
    const x = Math.random() * c.width,
      y = Math.random() * c.height,
      r = Math.random();
    ctx.fillStyle = 'rgba(182,218,255,' + r * 0.55 + ')';
    ctx.fillRect(x, y, r * 1.5, r * 1.5);
    if (r > 0.985) {
      ctx.fillRect(x - 1.5, y + 0.7, 4.5, 0.4);
      ctx.fillRect(x + 0.7, y - 1.5, 0.4, 4.5);
    }
  }
}
sky();
window.addEventListener('resize', sky);

const notice = document.createElement('div');
notice.id = 'save-notice';
notice.setAttribute('role', 'status');
$('table').append(notice);
let dismiss: number | undefined;
function notify(message: string) {
  clearTimeout(dismiss);
  notice.classList.toggle('warning', !!autosave.problem);
  notice.textContent = message;
  dismiss = window.setTimeout(() => (notice.textContent = ''), autosave.problem ? 5500 : 2200);
}
function saveWarning() {
  if (!autosave.problem) return '';
  return {
    incompatible:
      'The earlier save needs another build or is damaged. It’s preserved until you clear it.',
    changed:
      'Your save changed in another tab. Refresh to load that match. This tab won’t overwrite it.',
    unavailable: 'Browser storage is unavailable. This match will be lost on refresh.',
    write: 'Couldn’t save this turn. Free up browser storage before playing your next order.',
  }[autosave.problem];
}
function checkpoint() {
  if (practice) return;
  const problem = autosave.problem;
  autosave.write({ game, modes, original });
  if (game.result && missionName(pack) && !autosave.problem) {
    try {
      recordMission(game);
    } catch {
      notify('Mission archive unavailable · Save a private replay');
    }
  }
  if (autosave.problem !== problem)
    notify(autosave.problem ? 'Autosave off · Check Game menu' : 'Autosave restored');
  if (!problem && !autosave.problem && game.length === 1) notify('Saved in this browser');
}
function checkTab() {
  if (!autosave.problem && !autosave.check()) {
    notify(
      autosave.problem === 'changed'
        ? 'Save changed in another tab · Refresh to resume'
        : 'Autosave off · Check Game menu',
    );
    draw();
  }
}
window.addEventListener('storage', (e) => {
  if (!e.key || e.key === saveKey) checkTab();
});
// Back/forward navigation can restore a whole page without running resume().
function shieldHand() {
  if (hotseat()) {
    plan = undefined;
    undoFloor = game.length;
  }
  if (!hotseat() || !live() || hidden) return;
  hidden = true;
  close();
  draw();
}
window.addEventListener('pagehide', shieldHand);
window.addEventListener('pageshow', (e) => {
  if (e.persisted) {
    shieldHand();
    checkTab();
    schedule();
  }
});

function schedule() {
  clearTimeout(timer);
  if (practice || hidden || panel.open || document.hidden) return;
  if (replay !== null && running) {
    if (replay >= game.length) {
      running = false;
      return;
    }
    timer = window.setTimeout(() => {
      if (replay === null || !running || panel.open || document.hidden) return;
      selected = null;
      const events = game.events(replay + 1, replay);
      replay++;
      if (replay === game.length) running = false;
      draw();
      mixer.cue(cuesFor(events, hotseat() ? 'spectator' : perspective));
    }, 850 / speed);
  } else if (live() && !canPlay()) {
    timer = window.setTimeout(
      () => {
        if (panel.open || hidden || !live()) return;
        const bot = game.view(),
          mode = modes[bot.self];
        if (mode !== 'human') play(choose(pack, bot, mode));
      },
      modes['A'] !== 'human' && modes['B'] !== 'human' ? 520 : 670,
    );
  }
}
document.addEventListener('visibilitychange', schedule);
panel.addEventListener('close', () => {
  if (!panel.open) panel.replaceChildren();
  schedule();
});
function nextView() {
  const humans = Object.keys(modes).filter((id) => modes[id] === 'human');
  if (!humans.includes(perspective)) perspective = humans[0] ?? 'spectator';
  if (hotseat() && !game.result && game.decision !== perspective) hidden = true;
  if (canPlay()) perspective = game.decision;
}
function resetSelection() {
  tile = null;
  selected = null;
  cardIndex = null;
}
function restoreBoard() {
  resetSelection();
  close();
  draw();
}
function undoLast() {
  if (!canPlay()) return;
  if (plan) {
    if (!plan.size) {
      notify('Add an order before using Undo');
      return;
    }
    plan.trim(plan.size - 1);
    restoreBoard();
    return;
  }
  try {
    const restored = undoOrder(pack, game, perspective, undoFloor);
    saveReplacement(restored);
    restoreBoard();
    notify('Last order undone');
  } catch (error) {
    notify((error as Error).message);
  }
}
// Publish an edited prefix only when storage still holds our source game.
// With storage disabled, ordinary in-memory local play remains available.
function saveReplacement(next: Match) {
  if (autosave.problem !== 'unavailable') {
    if (!autosave.check() || (autosave.problem && autosave.problem !== 'write'))
      throw Error(saveWarning());
    autosave.write({ game: next, modes, original });
    if (autosave.problem) throw Error(saveWarning());
  }
  game = next;
}
function commitPlan() {
  if (!plan || !canPlay()) return;
  try {
    const { next, count, remaining } = plan.commit(game);
    const events = next.events(next.length, game.length);
    saveReplacement(next);
    plan = undefined;
    mixer.cue(cuesFor(events, hotseat() ? 'spectator' : perspective));
    nextView();
    restoreBoard();
    if (!hidden)
      notify(
        remaining
          ? 'Stopped at shot · Later orders discarded'
          : count + ' order' + (count === 1 ? '' : 's') + ' committed',
      );
  } catch (error) {
    const alert = panel.querySelector('[role=alert]');
    if (alert) alert.textContent = (error as Error).message;
  }
}
function play(a: Action) {
  if (!live()) return;
  const implicit = !!(start && preview?.legal.includes(a));
  if (plan) {
    if (a.kind === 'pass') {
      reviewPlan(plan);
      return;
    }
    try {
      plan.queue(a, implicit ? start : undefined);
      resetSelection();
      draw(implicit);
    } catch (error) {
      notify((error as Error).message);
    }
    return;
  }
  const events = implicit
    ? game.playUnit(start!, a).flatMap((step) => step.events)
    : game.play({ seat: game.decision, revision: game.length, action: a.id }).events;
  mixer.cue(cuesFor(events, hotseat() ? 'spectator' : perspective));
  checkpoint();
  tile = null;
  cardIndex = null;
  selected = null;
  nextView();
  draw(implicit);
}
// Selection is local. Until an order is issued the recording, seat and resources stay untouched.
function returnToUnit() {
  selected = null;
  cardIndex = null;
  draw();
}
function cycle(direction: number) {
  if (selected !== null || cardIndex !== null) {
    returnToUnit();
    return;
  }
  if (!ready.length || !canPlay()) return;
  mixer.cue(['select']);
  const i = ready.findIndex((a) => a.cell === tile);
  tile = required(ready[(i + direction + ready.length) % ready.length], 'next unit').cell ?? null;
  draw();
}
function pick(cell: number) {
  if (practice) {
    const a = options.find((o) => o.cell === cell);
    if (a) practiceOrder(a.id);
    else if (!practice.done && review === null) notify(practice.lesson.goal);
    return;
  }
  if (hidden || (game.result && replay === null)) return;
  const matches = options.filter((a) => a.cell === cell);
  // A miniature is always a selection. Only empty destinations and explicit
  // orders can commit a play. Preserve the acting piece while examining a target.
  if (here(cell)) {
    if (canPlay()) mixer.cue(['select']);
    if (replay !== null) running = false;
    if (cardIndex !== null && matches.some((a) => a.kind === 'tactic')) {
      selected = cell;
    } else {
      cardIndex = null;
      const actor = piece(v.pending?.target ?? v.activation?.piece);
      if (ready.some((a) => a.cell === cell)) {
        tile = cell;
        selected = null;
      } else selected = actor?.cell === cell ? null : cell;
    }
    draw();
    return;
  }
  if (matches.length && canPlay()) {
    if (matches.length === 1) {
      play(required(matches[0], 'matching action'));
      return;
    }
    dialog(
      'Orders for ' + pos(cell),
      `<section class="choices">${matches.map((a) => actionBtn(a)).join('')}</section>`,
    );
    return;
  }
  if (selected !== null || cardIndex !== null) returnToUnit();
}
function selectCard(i: number) {
  if (practice || !v.hand[i] || hidden || (game.result && replay === null) || replay !== null)
    return;
  mixer.cue(['select']);
  selected = null;
  cardIndex = i;
  draw();
}
function targetOrder(a: Action) {
  const victim = piece(a.secondary);
  const label = a.kind === 'attack' ? 'Attack · ' + a.damage + ' damage' : a.label;
  return actionBtn(
    a,
    label +
      (victim ? ' + 1 to ' + cardById(pack.cards, victim.card).name + ' ' + pos(victim.cell) : ''),
    'primary',
  );
}
function targetChoices(actions: Action[]) {
  dialog(
    'Choose a target',
    `<section class="choices">${actions.map((a) => (a.secondary ? targetOrder(a) : actionBtn(a, a.label + ' ' + pos(a.cell!)))).join('')}</section>`,
  );
}
function seatHUD(id: string) {
  const p = required(v.players[id], 'player'),
    mode = required(modes[id], 'player mode'),
    idx = practice
      ? id === 'A'
        ? 'You'
        : 'Drill'
      : mode === 'human'
        ? hotseat()
          ? 'Player ' + id
          : 'You'
        : aiLabel(mode, pack, v, id);
  return `<div class="commander ${id} ${v.decision === id ? 'turn' : ''}">
  <div class="crest">${mark(p.deck)}</div>
  <div class="identityLine"><b>${title(id)}</b><small>${idx} · ${p.cp} CP · ${p.handCount} cards</small></div>
  <div class="score">${!practice && pack.rules.elimination ? forces(v, id).count + '<small> in play</small>' : p.vp + '<small> VP</small>'}</div></div>`;
}
function beginPractice(p: Practice) {
  plan = undefined;
  practice = p;
  review = null;
  running = false;
  mixer.stopEffects();
  close();
  draw();
}
function exitPractice() {
  practice = undefined;
  review = null;
  rememberDrill();
  mixer.stopEffects();
  close();
  if (hotseat() && !game.result) hidden = true;
  draw();
}
function practiceOrder(id: string) {
  if (!practice || review !== null || !practice.orders.some((o) => o.id === id)) return;
  const events = practice.play(id);
  close();
  draw();
  mixer.cue(cuesFor(events, 'A'));
}
function drillView(p: Practice) {
  clearTimeout(timer);
  rememberDrill(p, review);
  v = review === null ? p.match.view('A') : p.original.at(review, 'A');
  const moves = review === null ? p.orders : [];
  options = moves.filter((a) => a.kind === 'deploy' || a.kind === 'move');
  const focus = v.pieces.find((a) => a.card === 'R02' && a.owner === 'A')?.cell ?? null;
  trainingUI(p, review);
  map.render(v, focus, options, [], false);
}
function draw(implicit = false) {
  const shown = practice ? standardPack : pack;
  if (hidden || practice || game.result || replay !== null) resetThreats();
  $('tactics').replaceChildren();
  useBoard(shown);
  hideOrderTip();
  if (practice) drillView(practice);
  else {
    delete $('game').dataset['lesson'];
    v =
      plan?.view() ??
      game.at(replay ?? game.length, hidden || game.result ? 'spectator' : perspective);
  }
  const viewing = replay !== null;
  $('game').dataset['planning'] = String(!!plan);
  $('game').dataset['revision'] = String(plan ? game.length : v.revision);
  $('game').dataset['round'] = String(v.round);
  $('game').dataset['balance'] = String(!!shown.rules.balance);
  const badge = !shown.rules.balance
    ? 'Round'
    : !shown.rules.elimination
      ? 'Trial'
      : (v.autoGuardUsed ? 'Spent ' : 'Guard ') + secondSeat(v.first);
  $('game').dataset['seat'] = v.decision;
  const winLabel = shown.rules.elimination ? 'Elimination' : shown.rules.goal + ' VP';
  $('hud').innerHTML =
    seatHUD('A') +
    `<button class="round" data-do="victory" title="Victory rules · ${winLabel}${shown.rules.balance ? ' · Balance trial' : ''}" aria-label="${shown.rules.balance ? 'Balance trial · ' + (shown.rules.elimination ? badge + ' · ' : '') : ''}Round ${v.round} of ${shown.rules.rounds} · ${winLabel} · Victory rules">
  <small>${badge}</small><b>${pad(v.round)}<span> / ${pad(shown.rules.rounds)}</span></b><small class="victory-label">${winLabel}</small></button>` +
    seatHUD('B');
  $('navbuttons').innerHTML =
    tool('manual', 'book', 'Field manual', true) +
    tool('log', 'history', 'Match log') +
    tool('quick-sound', 'mute', 'Sound off') +
    tool('menu', 'menu', 'Game menu');
  mixer.follow(v.round, hidden, (shown.presentation ?? foundations).audio === 'relay');
  soundUI();
  const facingUnit = !!v.pieces.find((p) => p.id === v.activation?.piece)?.facing;
  if (practice) {
    turnFlow(v, { modes, hidden, practice: true, replay: viewing });
    return;
  }
  const my = required(
      viewing ? v.players[v.decision] : (v.players[v.self] ?? v.players[v.decision]),
      'decision seat',
    ),
    active = canPlay();
  const legal = active ? v.legal : [];
  ready = legal.filter((a) => a.kind === 'activate');
  if (ready[0] && !ready.some((a) => a.cell === tile)) tile = ready[0].cell ?? null;
  const handId = cardIndex !== null ? v.hand[cardIndex] : undefined;
  const chosen = handId && !legal.some((a) => a.kind === 'face') ? pack.cards[handId] : undefined;
  start = chosen ? undefined : ready.find((a) => a.cell === tile);
  preview = start ? (plan ? plan.preview(start) : game.previewUnit(start)) : undefined;
  const actor = piece(v.pending?.target ?? v.activation?.piece) ?? piece(start?.piece);
  if (legal.some((a) => a.kind === 'face')) {
    selected = null;
    cardIndex = null;
  }
  const other = here(selected);
  const subject = other ?? (chosen ? undefined : actor);
  const card = subject ? pack.cards[subject.card] : chosen;
  const full = pack.rules.turns === 'full';
  const passLabel = full ? 'End turn' : v.followUp ? 'Skip order' : v.passes ? 'End round' : 'Pass';
  const pass = plan ? undefined : legal.find((a) => a.kind === 'pass');
  const playable = new Set(
    legal.filter((a) => a.kind === 'deploy' || a.kind === 'tactic').map((a) => a.card),
  );
  const unit = preview?.activation ?? v.activation;
  turnFlow(v, {
    modes,
    hidden,
    turns: pack.rules.turns,
    practice: false,
    replay: viewing,
    previewAP: preview?.activation?.ap,
    elimination: pack.rules.elimination,
    facing: facingUnit,
    card: !!chosen,
    deploy: !!chosen && chosen.type !== 'tactic',
    playable: !!chosen && playable.has(chosen.id),
    last: !plan && v.revision ? game.events(v.revision, v.revision - 1) : [],
    game,
    planned: plan?.size,
  });
  const orders = preview?.legal ?? legal;
  const allTargets = orders.filter(
    (a) =>
      a.cell !== undefined &&
      ((!!chosen && (a.kind === 'deploy' || a.kind === 'tactic') && a.card === chosen.id) ||
        (unit &&
          !v.pending &&
          !chosen &&
          ['attack', 'move', 'ability'].includes(a.kind) &&
          a.cell !== actor?.cell)),
  );
  // Hide movement from a different piece while a target is selected.
  const targets = other ? allTargets.filter((a) => here(a.cell!) !== undefined) : allTargets;
  const aimed = targets.filter((a) => a.cell === selected);
  options = targets;
  const focus = subject?.cell ?? null;
  const log = game.events(replay ?? game.length);
  const msg = log.at(-1)?.text;
  let caption = viewing
    ? 'Replay'
    : game.result
      ? 'Match complete'
      : active
        ? v.pending
          ? 'React now'
          : 'Your turn'
        : hidden
          ? 'Handoff'
          : 'AI turn';
  $('game').dataset['turns'] = pack.rules.turns ?? 'classic';
  $('game').dataset['phase'] = viewing
    ? 'replay'
    : game.result
      ? 'finished'
      : hidden
        ? 'hidden'
        : !active
          ? 'bot'
          : v.pending
            ? 'reaction'
            : v.activation
              ? 'activation'
              : 'turn';
  $('navbuttons').classList.toggle('save-warning', !!autosave.problem);
  $('left').innerHTML =
    `<div class="kicker"><i></i>${pack.rules.turns ? esc(turnNames[pack.rules.turns]) : roundName()}${pack.rules.balance ? ' · Trial' : ''}</div><h1>${sceneTitle === 'Relay Station 07' ? 'Relay Station <span>07</span>' : esc(sceneTitle)}</h1>
  ${
    card
      ? `<button class="inspect" aria-label="Inspect ${esc(card.name)}" data-card="${card.id}" data-piece="${subject?.id ?? ''}">${cardFace(card, subject, !!subject && v.activation?.piece === subject.id)}</button>`
      : pack.rules.elimination
        ? `<div class="mission"><small>Skirmish</small><h2>Elimination</h2><p>${eliminationStatus(pack, v)}</p>
    <p>At round ${pack.rules.rounds}, most pieces wins. Total HP breaks a tie.</p></div>`
        : `<div class="mission"><small>Mission</small><h2>Control the sites</h2><p>Hold a gold tile at round end for <b>1 VP</b>.${pack.map.tiles.includes('relay') ? ' The relay also grants <b>+1 CP</b> next round.' : ''}</p><p>Reach ${pack.rules.goal} VP or lead after round ${pack.rules.rounds}.</p></div>`
  }
  ${tool('lessons', 'flag', 'Practice', true)}`;
  $('right').innerHTML =
    `<div class="objective"><small>${icon('aim')} Victory target</small><h2>${pack.rules.elimination ? 'Elimination' : 'First to ' + pack.rules.goal + ' VP'}</h2>
  <div class="sites">${pack.map.tiles.map((t, n) => (t === 'relay' || (t === 'objective' && !pack.rules.elimination) ? `<div class="${here(n)?.owner ?? ''}"><i>${t === 'relay' ? '✦' : '◇'}</i><strong>${pos(n)}</strong><small>${here(n) ? 'Seat ' + here(n)!.owner : t === 'relay' ? '+1 CP' : 'Open'}</small></div>` : '')).join('')}</div>
  <p>${pack.rules.elimination ? 'Relay grants +1 CP. At round ' + pack.rules.rounds + ', most pieces wins, then most HP.' : 'Each held site scores 1 VP at round end.'}</p></div>
  ${
    plan
      ? `<div class="recent draft-list"><button data-do="plan">${icon('plan')} Order plan · ${plan.size}</button>
  ${
    plan.size
      ? plan.lines
          .slice(-3)
          .map((l) => `<p>${esc(l.text)}</p>`)
          .join('')
      : '<p>Use your cards and units on the board. Review to commit.</p>'
  }</div>`
      : `<div class="recent"><button data-do="log">${icon('log')} Battle log</button>
  ${
    log.length
      ? log
          .slice(-3)
          .map((e) => `<p>${esc(e.text)}</p>`)
          .join('')
      : '<p>Simulation ready.</p><p>Seat ' + v.first + ' has initiative.</p>'
  }</div>`
  }`;
  $('power').innerHTML =
    `<small>${icon('bolt')} ${viewing ? 'Seat ' + v.decision + ' · CP' : 'Command points'}</small><div><strong>${my.cp}</strong><div class="battery">${Array.from({ length: 8 }, (_, i) => `<i class="${i < my.cp ? 'lit' : ''}"></i>`).join('')}</div></div>
 <small>${icon('deck')} ${my.pileCount} in deck &nbsp; · &nbsp; ${my.discard.length} spent</small>`;
  const hand = $('hand'),
    scroll = hand.scrollLeft;
  hand.innerHTML =
    v.hand
      .map((id, i) => {
        const c = cardById(pack.cards, id);
        const status = v.followUp
          ? 'In hand'
          : active && v.activation && !v.pending
            ? 'In hand'
            : c.effect === 'cover'
              ? 'Reaction'
              : c.cost > my.cp
                ? 'Need CP'
                : !legal.some((a) => a.card === id) && active && !v.activation
                  ? 'No target'
                  : c.type;
        return `<button data-hand="${i}" data-playable="${playable.has(id)}" aria-label="${esc(c.name)} · ${c.cost} CP · ${status}" aria-pressed="${cardIndex === i}" class="handcard ${factionClass(c.faction)} ${c.cost > my.cp ? 'costly' : ''}" style="--offset:${i - (v.hand.length - 1) / 2}">
   <img src="${faceArt(c)}" alt=""><em class="price">${c.cost}</em><div class="cardtitle"><small>${mark(c.faction)}${status}</small><b>${esc(c.name)}</b></div></button>`;
      })
      .join('') || `<small>${hidden ? '' : 'No cards in view'}</small>`;
  hand.scrollLeft = scroll;
  let prompt = msg ?? 'Waiting for orders',
    buttons = '',
    unitLabel = '',
    cycleButton = '';
  let heading = viewing
    ? 'Playback'
    : v.pending
      ? 'Response'
      : v.activation
        ? 'Unit orders'
        : v.passes
          ? full
            ? 'Last turn'
            : 'Opponent passed'
          : 'Orders';
  if (viewing) {
    const at = replay!;
    buttons =
      tool('back', 'left', 'Previous decision') +
      tool('toggle', running ? 'pause' : 'play', running ? 'Pause' : 'Play') +
      tool('step', 'right', 'Next decision') +
      button('speed', speed + '×');
    prompt = msg ?? 'Deployment begins';
    hand.innerHTML = `<div class="timeline"><small>Decision ${at} / ${game.length} · Seat ${v.decision}</small>${game.result ? button('debrief', 'Debrief', 'db-link') : ''}
    <input aria-label="Decision" type="range" id="scrub" min="0" max="${game.length}" value="${at}">
    <div>${button('prevRound', 'Previous round')}${button('nextRound', 'Next round')}${!v.outcome ? button('fork', 'Take Command', 'primary') : ''}${button('return', 'Exit replay')}</div></div>`;
    $('scrub').onpointerdown = () => {
      running = false;
      clearTimeout(timer);
    };
    $('scrub').onchange = (e) => seek(+(e.target as HTMLInputElement).value);
    $('scrub').onpointerup = () => {
      if (replay !== null) seek(+($('scrub') as HTMLInputElement).value);
    };
  } else if (active && (other || (chosen && unit))) {
    if (other) {
      const enemy = other.owner !== v.self;
      if (aimed.length) {
        const splash = aimed.filter((a) => a.secondary);
        buttons = aimed
          .filter((a) => !a.secondary)
          .map(targetOrder)
          .join('');
        if (splash[0])
          buttons +=
            splash.length === 1
              ? targetOrder(splash[0])
              : actionBtn(splash[0], 'Choose splash', 'primary', 'splash');
        prompt = chosen
          ? 'Play ' + chosen.name + ' · ' + chosen.cost + ' CP'
          : 'From ' + pos(actor!.cell) + ' · ' + unit!.ap + ' AP left';
        const attack = aimed.find((a) => a.kind === 'attack');
        if (attack) prompt = forecastPrompt(pack, v, attack);
        heading = attack ? 'Before reactions' : 'Target orders';
        caption = enemy ? 'Enemy' : 'Ally';
      } else {
        const next = v.pending
          ? 'Return to defense'
          : v.activation
            ? 'Finish ' + pos(actor!.cell) + ' first'
            : ready.length
              ? 'Back to ' + pos(tile!)
              : playable.size
                ? 'Play a card'
                : full
                  ? 'End your turn'
                  : 'Pass to continue';
        const state = enemy
          ? actor
            ? 'Out of reach'
            : 'Enemy unit'
          : other.ready
            ? 'Ready'
            : 'Ready next round';
        prompt = state + ' · ' + next;
        if (pass) buttons = actionBtn(pass, passLabel, legal.length === 1 ? 'primary' : '');
        caption = enemy ? 'Enemy' : 'Ally';
        heading = 'No unit orders';
      }
    } else {
      prompt = v.pending ? 'Return to defense' : 'Finish ' + pos(actor!.cell) + ' first';
      heading = 'Card in hand';
    }
  } else if (active && v.pending) {
    prompt =
      cardById(pack.cards, required(piece(v.pending.attacker), 'attacker').card).name +
      ' → ' +
      card!.name +
      ' · ' +
      v.pending.damage +
      ' damage';
    // Two adjacent passive protectors consume the same seat reaction and carry
    // no per-source cost. Present one equivalent choice, keeping the recorded ID.
    const choices = legal.filter(
      (a, i, all) =>
        a.kind !== 'react' ||
        !!a.card ||
        all.findIndex(
          (b) => b.kind === 'react' && !b.card && b.label === a.label && b.damage === a.damage,
        ) === i,
    );
    // Minimum damage can make a legal defense cost a reaction for no benefit.
    // Keep the original orders, positions and IDs available to replay and players.
    const incoming = v.pending.damage;
    const canReduce = choices.some(
      (a) => a.kind === 'react' && a.damage !== undefined && a.damage < incoming,
    );
    if (!canReduce) prompt = incoming + ' damage either way · Decline to save your reaction';
    if (v.pending.autoGuard) prompt = 'Auto Guard −1 · ' + prompt;
    buttons = choices
      .map((a) => {
        const useful = canReduce
          ? a.kind === 'react' && a.damage !== undefined && a.damage < incoming
          : a.kind === 'decline';
        const cost = a.card ? ' · ' + cardById(pack.cards, a.card).cost + ' CP' : '';
        return actionBtn(a, a.label + cost + ' · ' + a.damage + ' DMG', useful ? 'primary' : '');
      })
      .join('');
  } else if (active) {
    if (unit) {
      unitLabel = card!.name + ' · ' + pos(focus!);
      const move = targets.some((a) => a.kind === 'move');
      const attack = targets.some((a) => a.kind === 'attack');
      const ability = targets.find((a) => a.kind === 'ability');
      const support = targets.filter(
        (a) => a.kind === 'ability' && here(a.cell!)?.owner === v.self,
      );
      const aid = support[0]
        ? support[0].label + (support.length === 1 ? ' ' + pos(support[0].cell!) : '')
        : '';
      const assist = aid
        ? 'Use ' + aid
        : ability?.label.startsWith('Create ')
          ? 'Build on ★ · 1 CP'
          : 'Mark ★ targets';
      const mark = attack && ability?.label === 'Mark';
      const choices = [
        move && 'Move to › tiles',
        attack && (mark ? 'Attack or mark' : 'Attack ◎ targets'),
        ability && !mark && assist,
      ];
      prompt = choices.filter(Boolean).join(' · ');
      const specialist = card!.effect === 'brace';
      const range = card!.rng + Number(actor!.module === 'homing');
      // With no AP left to shoot, Brace duplicates Guard or does nothing.
      // Keep v1 legal orders intact for old recordings and external controllers.
      const canBrace = specialist && unit.ap >= 2 && !unit.attacked;
      const actions = orders.filter(
        (a) =>
          a.kind === 'guard' ||
          (a.kind === 'finish' && !start) ||
          (a.kind === 'ability' && a.cell === focus && (!specialist || canBrace)),
      );
      if (aid && support[0])
        buttons =
          support.length === 1
            ? actionBtn(support[0], aid)
            : actionBtn(support[0], aid + '…', '', 'support');
      if (!targets.length) {
        prompt = actions
          .map((a) =>
            a.kind === 'guard'
              ? 'Guard to block 1 damage'
              : a.kind === 'finish'
                ? actions.length > 1
                  ? 'finish early'
                  : 'Finish this unit’s turn'
                : a.label,
          )
          .join(' or ');
        if (!prompt)
          prompt =
            'No orders here · Switch units or ' + (plan ? 'review plan' : passLabel.toLowerCase());
      }
      const brace = canBrace && actions.some((a) => a.kind === 'ability');
      if (brace)
        prompt = actor!.guard
          ? 'Guard active · Brace adds +1 range'
          : '1 AP each · Brace adds +1 range to Guard';
      else if (unit.braced)
        prompt = 'Guard active · Range ' + (range + 1) + (attack ? ' · Attack ◎' : ' · No shot');
      else if (specialist && actor!.guard) prompt = 'Guard active · ' + prompt;
      buttons += actions
        .map((a) => {
          if (specialist && (a.kind === 'guard' || a.kind === 'ability'))
            return defenseButton(
              a,
              range,
              !!actor!.guard,
              a.kind === 'ability' || (!targets.length && !brace),
            );
          return actionBtn(
            a,
            a.kind === 'finish' ? 'Finish' : a.label,
            !targets.length && (a.kind === 'guard' || actions.length === 1) ? 'primary' : '',
          );
        })
        .join('');
    } else {
      const nextCard = ready.length
        ? 'return to your unit'
        : playable.size
          ? 'choose a playable card'
          : plan
            ? 'review your plan'
            : full
              ? 'end your turn'
              : 'pass to continue';
      prompt = chosen
        ? targets.length
          ? chosen.type === 'tactic'
            ? 'Choose a ★ target'
            : (pack.rules.balance && !pack.rules.elimination && pack.id === cloudbreak.id
                ? 'Deploy B C E F'
                : 'Deploy on +') + ' · Ready next round'
          : chosen.cost > my.cp
            ? 'Need ' + (chosen.cost - my.cp) + ' more CP · ' + nextCard
            : chosen.effect === 'cover'
              ? 'Reaction only · ' + nextCard
              : 'No target · ' + nextCard
        : ready.length
          ? playable.size
            ? 'Choose a unit or a card'
            : 'Choose a ready unit'
          : playable.size
            ? 'Choose a card to play'
            : plan
              ? 'No orders left · Review your plan'
              : 'No playable cards';
    }
    if (pass) {
      const only = legal.length === 1;
      const end = v.passes > 0;
      if (v.followUp && chosen) prompt = 'Choose a ready unit or skip this order';
      if (only)
        prompt = end
          ? pack.rules.elimination
            ? 'No orders left · End round to check for elimination'
            : 'No orders left · End round to score held sites'
          : 'No orders left · Pass to your opponent';
      if (full && only)
        prompt = 'No orders left · End turn ' + (end ? 'to close the round' : 'to hand over');
      if (
        pack.rules.elimination &&
        !v.pieces.some((p) => p.owner === v.self) &&
        legal.some((a) => a.kind === 'deploy') &&
        v.passes
      )
        prompt = eliminationStatus(pack, v);
      if (!end && !only)
        heading = ready.length
          ? ready.length + ' ready · ' + (playable.size ? 'Cards available' : 'No card plays')
          : 'Play a card';
      if (only && !end)
        heading = pack.rules.elimination ? 'Two passes end round' : 'Two passes score';
      if (full)
        heading = only
          ? end
            ? 'Round ends next'
            : 'Opponent next'
          : ready.length + ' ready · ' + my.cp + ' CP';
      if (v.followUp) heading = 'Order one unit';
      buttons += actionBtn(pass, passLabel, only ? 'primary' : '');
    }
  } else if (!viewing && !game.result) {
    buttons = '<span class="thinking">•••</span>';
  }
  if (plan) {
    caption = 'Preview';
    if (!buttons) {
      heading = plan.size + ' queued';
      buttons = plan.size
        ? button('plan-review', 'Review plan', 'primary')
        : button('discard-plan', 'Exit plan');
    }
  }
  const faces = legal.filter((a) => a.kind === 'face');
  if (faces.length) {
    heading = 'Face · Free';
    caption = 'Turn unit';
    unitLabel = cardById(pack.cards, required(actor, 'unit').card).name;
    prompt = 'Front −1 · Sides +1 · Rear +2';
    buttons = faces
      .map((a) => actionBtn(a, a.facing, a.facing === actor?.facing ? 'primary' : ''))
      .join('');
  }
  const back = !!(other ?? chosen) && (!!unit || !!ready.length || !!v.pending);
  if (active && (back || ready.length > 1)) {
    const label = back ? (v.pending ? 'Back to defense' : 'Back to unit') : 'Next unit';
    cycleButton = `<button data-do="next-unit" title="${label} (N) · Previous (Q)" aria-label="${label}" aria-keyshortcuts="N E"><b>${label}</b>${icon(back ? 'left' : 'next')}</button>`;
  }
  const ap = unitLabel && !faces.length ? '<strong>' + unit!.ap + ' AP</strong>' : '';
  if (other || (chosen && unit)) unitLabel = card!.name + (other ? ' · ' + pos(other.cell) : '');
  const details =
    card && !hidden && (!game.result || viewing) ? tool('inspect', 'info', 'Details', true) : '';
  const ticker = $('ticker');
  ticker.classList.toggle('steering', !!(unitLabel || cycleButton || details));
  ticker.innerHTML = `<small class="${v.decision}">${caption}${ap}</small><div>${unitLabel ? '<b>' + esc(unitLabel) + '</b>' : ''}<span>${esc(prompt)}</span></div>${details}${cycleButton}`;
  const orderMarkup = `<small>${heading}</small><div>${buttons}</div>`;
  if (!viewing || $('orders').dataset['markup'] !== orderMarkup)
    $('orders').innerHTML = orderMarkup;
  $('orders').dataset['markup'] = orderMarkup;
  if (active && !plan) mountAdvisor(pack, v);
  if (active) {
    const label = intelLabel(v, aimed);
    const tip = 'Red stripes this round, violet dots after refresh. Open Intel for details.';
    $('tactics').innerHTML =
      `<button data-do="threats" aria-label="Threats" aria-pressed="${threatsOn()}" title="Threats · ${tip}" data-tip-name="Enemy threats" data-tip="${tip}">${icon('eye')}<span>Threats</span>${threatsOn() ? '<em><i>Now</i> · Next</em>' : ''}</button>
   <button data-do="intel" aria-label="${label}" title="${label}" data-tip-name="${label}" data-tip="Inspect damage, scoring and enemy attack routes.">${icon('aim')}<span>${label}</span></button>
   ${!v.pending ? planTools(full, plan, plan ? undefined : undoTarget(game, perspective, undoFloor)?.text) : ''}`;
  }
  $('veil').innerHTML = hidden
    ? `<div><small>Private hand · Hotseat</small><h1>Pass to player ${game.decision}</h1><p>${title(game.decision)}</p>${button('reveal', 'Reveal hand', 'primary')}</div>`
    : game.result && !viewing
      ? `<div class="finish"><small>${esc(game.result.reason)} · Round ${v.round}</small><h1>${game.result.winner ? title(game.result.winner) + ' wins' : 'Draw'}</h1>${
          pack.rules.elimination
            ? `<p class="result-forces">Elimination · ${['A', 'B']
                .map((id) => {
                  const army = forces(v, id);
                  return id + ' · ' + army.count + ' in play · ' + army.hp + ' HP';
                })
                .join(' / ')}</p>`
            : `<h2>${required(v.players['A'], 'seat A').vp} – ${required(v.players['B'], 'seat B').vp}</h2><p>Target ${pack.rules.goal} VP · Round cap ${pack.rules.rounds}</p>`
        }
 ${skirmishMission(pack) ? '<p>Unranked skirmish · Campaign unchanged</p>' : ''}
 ${button('debrief', icon('history') + ' Match debrief', 'primary')}
 ${pack.rules.balance ? button('pair', icon('reset') + ' Swap sides') : ''}
 ${missionName(pack) ? button('campaign', 'Mission report') : ''}${!pack.id.startsWith('custom.') ? button('customize', 'Customize rematch') : ''}${button('replay', 'Watch replay')}${button('rematch', 'Rematch')}${button('menu', 'Game menu')}${button('export', 'Save private replay')}</div>`
      : '';
  $('game').classList.toggle('covered', hidden);
  for (const id of ['table', 'console', 'navbuttons', 'hud'])
    $(id).inert = hidden || (!!game.result && !viewing);
  if (!hidden && !plan) autosave.remember({ tile, selected, cardIndex, replay });
  map.render(v, focus, targets, ready, implicit);
  schedule();
}
function seek(n: number) {
  mixer.stopEffects();
  running = false;
  replay = Math.max(0, Math.min(game.length, n));
  tile = null;
  cardIndex = null;
  selected = null;
  draw();
}
function restart(m: Match, controllers: Modes, parent?: Match, persist = true, shield = false) {
  mixer.stopEffects();
  resetThreats();
  plan = undefined;
  undoFloor = m.length;
  original = parent;
  pack = m.contentPack();
  game = m;
  modes = controllers;
  hidden = shield && hotseat() && !game.result;
  perspective = 'A';
  replay = null;
  running = false;
  tile = null;
  cardIndex = null;
  selected = null;
  nextView();
  if (canPlay() && !game.length) cardIndex = 0;
  if (persist) checkpoint();
  close();
  draw();
}
function resume() {
  const saved = autosave.read();
  if (saved) {
    pack = saved.game.contentPack();
    game = saved.game;
    modes = saved.modes;
    original = saved.original;
    undoFloor = game.length;
    hidden = hotseat() && !game.result;
    nextView();
    cardIndex = !game.length && modes[game.decision] === 'human' ? 0 : null;
    const focus = autosave.focus();
    if (focus) {
      const valid = (n: number | null, max: number) =>
        n !== null && Number.isInteger(n) && n >= 0 && n < max;
      if (game.result && valid(focus.replay, game.length + 1)) replay = focus.replay;
      if (live() && modes[game.decision] === 'human') {
        const view = game.view();
        cardIndex = valid(focus.cardIndex, view.hand.length) ? focus.cardIndex : null;
        tile = view.legal.some((a) => a.kind === 'activate' && a.cell === focus.tile)
          ? focus.tile
          : null;
        selected = view.pieces.some((p) => p.cell === focus.selected) ? focus.selected : null;
      }
    }
  }
  if (!saved && !autosave.problem) autosave.write({ game, modes });
  const pending = lastDrill();
  if (pending && !hidden) {
    practice = pending.p;
    review = pending.review;
  } else if (hidden) rememberDrill();
  draw();
  if (practice) return;
  if (autosave.problem) notify('Autosave off · Check Game menu');
  else if (saved && !hidden && !game.result) notify('Match restored · Round ' + pad(v.round));
}
function confirmChange(label: string, action: () => void, clear = false) {
  if (!clear && (!live() || (!game.length && !game.branch))) {
    action();
    return;
  }
  const message = clear
    ? 'This removes the saved game from this browser and resets the board.'
    : 'This replaces your round ' +
      v.round +
      ' match' +
      (autosave.problem ? '.' : ' and its local save.');
  const backup =
    clear && autosave.problem === 'incompatible'
      ? autosave.recovery()
        ? button('recover', 'Save earlier recording')
        : ''
      : hotseat() && live()
        ? ''
        : button('export', 'Save private recording');
  dialog(
    clear ? 'Clear local save?' : 'Replace current match?',
    `<section class="choices"><p>${message} ${backup ? 'Save a recording first if you want to keep a copy.' : ''}</p>
 ${button('close', 'Cancel', 'primary')}${backup}${button('confirm', label)}</section>`,
  );
  panel.querySelector<HTMLButtonElement>('[data-do=confirm]')!.onclick = action;
}
function download(recovery = false) {
  if (!recovery && hotseat() && live()) return;
  const tape = recovery
    ? autosave.recovery()
    : portableRecording(game.exportPrivate(), embedded(pack));
  if (!tape) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(tape)], { type: 'application/json' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = 'Command-' + (recovery ? 'earlier' : game.id) + '.private.json';
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
// Switching back to the parent must keep even a finished child recoverable.
function revisit(source: Match, n: number, again = false) {
  try {
    if (!autosave.check() || autosave.problem === 'incompatible') throw Error('Save conflict');
    shelf.keep({ game, modes, original }, replay);
    autosave.write({ game: source, modes });
    if (autosave.problem) throw Error('Could not save');
  } catch {
    dialog(
      'Branch kept open',
      `<p>Could not save both lines. Check the shelf for free space or refresh if another tab updated this game.</p>${button('shelf', 'Save shelf')}`,
    );
    return;
  }
  restart(source, modes, undefined, false);
  seek(n);
  if (again) forkDialog();
}
// Keep both lines before replacing a game. A direct fork already carries its
// parent in the autosave. A second fork would otherwise lose the grandparent.
function switchLine(match: Match, controllers: Modes, parent?: Match) {
  if (!autosave.check() || (autosave.problem && autosave.problem !== 'write'))
    throw Error(saveWarning());
  if ((parent !== game || original) && (game.length || game.branch || autosave.saved))
    shelf.keep({ game, modes, original }, replay);
  autosave.write({ game: match, modes: controllers, original: parent });
  if (autosave.problem) throw Error(saveWarning());
  restart(match, controllers, parent, false, true);
}
function reviewDuel(source: Match, back?: () => void, parent?: Match) {
  if (!source.result) return;
  running = false;
  if (replay !== null) draw();
  const here = source === game;
  const controllers: Modes = here ? modes : { A: 'human', B: 'standard' };
  let position: { seat: 'A' | 'B'; cursor: number | null } = {
    seat: controllers['A'] !== 'human' && controllers['B'] === 'human' ? 'B' : 'A',
    cursor: here ? replay : null,
  };
  const again = () =>
    showDebrief(source, {
      ...position,
      back,
      select(seat, cursor) {
        position = { seat, cursor };
      },
      watch(n) {
        if (!here) switchLine(source, controllers, parent);
        else close();
        seek(n);
        $('scrub').focus();
      },
      fork: (n) => forkDialog(source, n, again),
      compare: parent
        ? () => showComparison(parent, source, undefined, undefined, again)
        : undefined,
      customize: source.contentPack().id.startsWith('custom.')
        ? undefined
        : () => customizeRematch(source, again),
    });
  again();
}
function forkDialog(source = game, at = replay!, back?: () => void) {
  running = false;
  if (!back) draw();
  dialog(
    'Take Command',
    `<section class="choices" id="branch-roles"><p>Branch at decision ${at}. Seat ${esc(source.at(at, 'spectator').decision)} acts next. The original stays available in the game menu. Alternate outcomes are unranked.</p>
    ${button('as-A', 'Play seat A vs AI', 'primary')}${button('as-B', 'Play seat B vs AI', 'primary')}${button('as-both', 'Control both seats')}
    ${back ? '<button data-do="resume-review">Back to debrief</button>' : ''}<p role="alert"></p></section>`,
  );
  const roles = $('branch-roles');
  roles.onclick = (e) => {
    const key = (e.target as Element).closest('button')?.dataset['do'];
    if (!key) return;
    e.stopPropagation();
    if (key === 'resume-review') {
      back?.();
      return;
    }
    try {
      switchLine(
        source.fork(at),
        { A: key === 'as-B' ? 'standard' : 'human', B: key === 'as-A' ? 'standard' : 'human' },
        source,
      );
    } catch (err) {
      roles.querySelector('[role=alert]')!.textContent = (err as Error).message;
    }
  };
}
function saveShelf() {
  const active = { game, modes, original };
  showShelf({
    current: practice ?? active,
    cursor: replay,
    back: menu,
    restore(data) {
      if (data instanceof Practice) {
        beginPractice(data);
        return;
      }
      if (!autosave.check() || autosave.problem === 'incompatible')
        throw Error('Check the current autosave in Game menu before restoring a match.');
      if (game.length || game.branch || autosave.saved) shelf.keep(active, replay);
      // Write the validated copy before changing the visible board. A quota failure
      // leaves this tab in its original state, including a paused practice session.
      autosave.write(data);
      if (autosave.problem)
        throw Error('Could not replace autosave. The current game is still open.');
      practice = undefined;
      review = null;
      rememberDrill();
      restart(data.game, data.modes, data.original, false, true);
      if (data.cursor !== null) seek(data.cursor);
      notify('Restored from shelf');
    },
  });
}
function customizeRematch(source = game, back?: () => void) {
  const pack = source.contentPack();
  const mission = missionName(pack) ?? skirmishMission(pack);
  dialog(
    'Customize rematch',
    `<form id="rematch">
  <small>Local skirmish · Unranked</small>
  <h2>${esc(mission ?? (pack.presentation ?? foundations).mapName)}</h2>
  <p>Replay the same deal and opening positions with new turn or victory rules.${mission ? ' Campaign progress stays unchanged. Your original mission remains in the archive.' : ''}</p>
  ${victorySettings()}
  <button type="submit" class="primary">Start skirmish</button>
  ${back ? '<button type="button" id="rematch-back">Back to debrief</button>' : ''}
  <p role="alert"></p></form>`,
  );
  const form = $('rematch') as HTMLFormElement;
  if (back) $('rematch-back').onclick = back;
  bindVictory(form, pack, pack, source.exportPrivate().setup.first);
  form.onsubmit = (e) => {
    e.preventDefault();
    try {
      const match = new Match(
        skirmishPack(pack, readVictory(form), readTurns(form), readTrial(form)),
        source.exportPrivate().setup,
      );
      if (missionName(pack)) recordMission(source);
      switchLine(match, source === game ? modes : { A: 'human', B: 'standard' });
    } catch (err) {
      form.querySelector('[role=alert]')!.textContent = (err as Error).message;
    }
  };
}
function menu() {
  if (practice) {
    dialog(
      'Practice menu',
      `<section class="choices"><p>Your match is paused. Leave practice to resume it.</p>
  ${button('shelf', 'Save shelf')}${button('lessons', 'Choose exercise')}${button('retry', 'Retry')}${button('exit-lesson', 'Exit practice', 'primary')}</section>`,
    );
    return;
  }
  const revision = document.querySelector<HTMLMetaElement>(
    'meta[name="command-revision"]',
  )?.content;
  const web = revision ? `<small>Web build ${esc(revision.slice(0, 7))}</small>` : '';
  const status = autosave.problem
    ? 'Autosave off'
    : autosave.saved
      ? 'Saved in this browser · Round ' + pad(game.view().round)
      : 'Autosave on';
  const info =
    saveWarning() ||
    (autosave.saved
      ? 'Refresh to resume. Use the shelf to keep more than one match.'
      : 'Your first order starts a new save. Refreshing before then will shuffle again.');
  const requirements = autosave.requirements();
  const settings = game.exportPrivate().setup;
  const packs = new Map<string, Pack>([
    [standardPack.id, standardPack],
    [cloudbreak.id, cloudbreak],
  ]);
  const custom = embedded(pack);
  if (custom) packs.set('current', loadManifest(custom));
  const draft = readDraft();
  if (
    draft &&
    (!custom || JSON.stringify(loadManifest(draft)) !== JSON.stringify(packs.get('current')))
  )
    packs.set('draft', loadManifest(draft));
  const initial = custom ? 'current' : packs.has(pack.id) ? pack.id : standardPack.id;
  const labels = Object.fromEntries(
    Array.from(packs, ([k, p]) => [
      k,
      (p.presentation ?? foundations).title +
        (k === 'current' ? ' · Playing' : k === 'draft' ? ' · Draft' : ''),
    ]),
  );
  const select = (key: string, items: Record<string, string>, value: string) =>
    `<select name="${key}" aria-label="${key}">${Object.entries(items)
      .map(
        ([k, label]) =>
          `<option value="${k}" ${k === value ? 'selected' : ''}>${esc(label)}</option>`,
      )
      .join('')}</select>`;
  const players = playerOptions;
  dialog(
    'Game menu',
    `<section class="save-status ${autosave.problem ? 'warning' : ''}"><strong>${status}</strong><p>${esc(info)}</p>${requirements ? '<p>Saved with ' + esc(requirements) + '</p>' : ''}</section>
 <button id="trial-shortcut">${icon('shield')}<span>Balance trial<small>Full Command · Standard armor</small></span>${icon('right')}</button>
 <button id="launch-lab" type="button">${icon('lab')} Balance Laboratory ${icon('right')}</button>
 ${mixerPanel()}
 <div class="expeditions">
  <button data-do="campaign">${icon('flag')}<b>Broken Orbit</b><small>Squad campaign</small></button>
  <button data-do="teams">${icon('shield')}<b>Signal Run</b><small>2v2 &amp; Co-op</small></button>
  <button data-do="workshop">${icon('top')}<b>Workshop</b><small>Cards &amp; maps</small></button>
 </div>
 <form id="setup"><div class="menurow shortcuts"><b>Local skirmish</b>${button('lessons', icon('flag') + ' Practice')}${button('shelf', icon('save') + ' Save shelf')}</div>
 <div class="menurow pack-picker"><b>Content pack</b>${select('pack', labels, initial)}</div>
 <p id="pack-info"></p>
 ${settings.seats.map((s) => `<div class="menurow"><b class="${s.id}">Seat ${s.id}</b>${select('deck' + s.id, {}, s.deck)}${select('seat' + s.id, players, required(modes[s.id], 'controller'))}</div>`).join('')}
 <div class="menurow"><label>Seed <input id="seed" name="seed" type="number" min="0" max="4294967295" placeholder="Random" title="Leave blank for a fresh shuffle"></label>${button('random', 'Shuffle')}
 ${select('initiative', { A: 'A first', B: 'B first' }, settings.first)}</div>
 <p>Leave the seed blank to shuffle each game. ${hotseat() && live() ? '' : 'Current seed ' + settings.seed + '.'}</p>
 <div class="menurow"><b>Armor</b>${select('armor', { standard: 'Standard', facing: 'Directional · Test' }, pack.rules.facing ? 'facing' : 'standard')}</div>
 <p>Directional armor lets units turn for free after acting. Front −1 damage, sides +1, rear +2. Diagonals count as sides.</p>
 ${victorySettings()}
 <button type="submit" class="primary">Start new match</button>
 <p>For pass-and-play, choose two human seats. Reloading hides the hand.</p></form>
 <section class="files">${button('rooms', icon('shield') + ' Duel rooms')}${button('manual', 'Field manual')}${button('log', 'Battle log')}${game.result ? button('replay', 'Watch replay') : ''}
 ${hotseat() && live() ? '' : button('export', 'Save private recording')}${original ? button('compare', 'Compare branches') + button('original', 'Return to original') : ''}
 <label>Open recording<input type="file" id="open" accept=".json"></label>
 <p>Private recordings include future draws. Resume with the seats chosen above.</p>
 <p id="error" role="alert"></p></section>
 <footer class="save-tools">${web}${autosave.recovery() ? button('recover', 'Save earlier recording') : ''}${autosave.saved && autosave.problem !== 'changed' ? button('clear-save', 'Clear local save') : ''}</footer>`,
  );
  soundUI();
  for (const control of panel.querySelectorAll<HTMLInputElement>('[data-audio]')) {
    const channel = control.dataset['audio'] as 'music' | 'effects';
    control.oninput = () => mixer.volume(channel, control.valueAsNumber);
    control.onchange = () => {
      if (channel === 'effects') mixer.cue(['select']);
    };
  }
  $('launch-lab').onclick = () => openLab(menu, packs, initial);
  const f = $('setup') as HTMLFormElement;
  const picker = f.querySelector<HTMLSelectElement>('[name=pack]')!;
  const pickPack = () => {
    const content = packs.get(picker.value)!;
    const ids = Object.keys(content.decks),
      meta = content.presentation ?? foundations;
    bindVictory(
      f,
      content,
      picker.value === initial && !missionName(pack) && !skirmishMission(pack) ? pack : content,
    );
    $('pack-info').textContent =
      meta.mapName +
      ' · ' +
      content.map.width +
      ' × ' +
      content.map.height +
      ' · ' +
      (content.id.startsWith('custom.')
        ? 'Custom, unranked'
        : content.id === cloudbreak.id
          ? 'Experimental · Unranked'
          : 'Foundations');
    settings.seats.forEach((seat, i) => {
      const control = f.querySelector<HTMLSelectElement>('[name=deck' + seat.id + ']')!;
      control.replaceChildren(...ids.map((k) => new Option(meta.factions[k], k)));
      control.value =
        picker.value === initial && ids.includes(seat.deck) ? seat.deck : required(ids[i], 'deck');
    });
  };
  const selectTrial = () => {
    f.querySelector<HTMLSelectElement>('[name=armor]')!.value = 'standard';
    const turns = f.querySelector<HTMLSelectElement>('[name=turns]')!;
    turns.value = 'full';
    f.querySelector<HTMLInputElement>('[name=balance]')!.checked = true;
    turns.dispatchEvent(new Event('change'));
  };
  $('trial-shortcut').onclick = () => {
    if (packs.get(picker.value)!.id.startsWith('custom.')) {
      picker.value = standardPack.id;
      pickPack();
    }
    selectTrial();
    const trial = f.querySelector<HTMLInputElement>('[name=balance]')!;
    trial.focus({ preventScroll: true });
    trial.scrollIntoView({ block: 'center' });
  };
  picker.onchange = () => {
    const keepTrial = readTrial(f);
    const victory = f.querySelector<HTMLSelectElement>('[name=victory]')!;
    const mode = victory.value;
    pickPack();
    if (keepTrial && !packs.get(picker.value)!.id.startsWith('custom.')) {
      selectTrial();
      victory.value = mode;
      victory.dispatchEvent(new Event('change'));
    }
  };
  pickPack();
  bindOpponents(
    f,
    pack,
    game.view('spectator'),
    modes,
    !live() || game.branch || !canPlay()
      ? undefined
      : (seat, mode) => {
          if (modes[seat] === 'human' || !autosave.check() || autosave.problem)
            throw Error(saveWarning() || 'Only computer seats can switch opponents.');
          const updated = { ...modes, [seat]: mode };
          autosave.write({ game, modes: updated, original });
          if (autosave.problem) throw Error(saveWarning());
          modes = updated;
          draw();
        },
  );
  const settingsFor = (data: FormData) => ({
    A: data.get('seatA') as Mode,
    B: data.get('seatB') as Mode,
  });
  f.querySelectorAll('button[data-do]').forEach((b) => b.setAttribute('type', 'button'));
  f.onsubmit = (e) => {
    e.preventDefault();
    const d = new FormData(f);
    const base = packs.get(picker.value)!;
    const armored = d.get('armor') === 'facing' ? directionalPack(base) : base;
    const content = base.id.startsWith('custom.')
      ? armored
      : skirmishPack(armored, readVictory(f), readTurns(f), readTrial(f));
    const field = (name: string) => {
      const value = d.get(name);
      if (typeof value !== 'string') throw Error('Missing ' + name);
      return value;
    };
    const match = new Match(
      content,
      setup(
        d.get('seed') === '' ? shuffleSeed(game.seed) : Number(d.get('seed')),
        [field('deckA'), field('deckB')],
        field('initiative'),
      ),
    );
    confirmChange('Start new match', () => restart(match, settingsFor(d)));
  };
  $('open').onchange = async (e) => {
    const file = (e.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      if (file.size > 2_000_000) throw Error('Recording exceeds 2 MB');
      const tape = JSON.parse(await file.text()) as Parameters<typeof openRecording>[0];
      const m = openRecording(tape);
      if (!f.isConnected) return;
      const controllers = settingsFor(new FormData(f));
      confirmChange('Open recording', () => {
        restart(m, controllers);
        if (m.result) seek(0);
      });
    } catch (err) {
      if (f.isConnected) $('error').textContent = String(err);
    }
  };
}
document.addEventListener('click', (e) => {
  const el = (e.target as HTMLElement).closest('button');
  if (!el) return;
  const { do: key, hand, card, piece: id, action } = el.dataset;
  if (hidden && key !== 'reveal' && key !== 'close') return;
  if (plan && el.dataset['trim'] !== undefined) {
    plan.trim(Number(el.dataset['trim']));
    restoreBoard();
    return;
  }
  if (plan && ['menu', 'lessons', 'shelf', 'log', 'manual'].includes(key ?? '')) {
    reviewPlan(plan);
    return;
  }
  if (el.dataset['lessonId']) {
    beginPractice(new Practice(el.dataset['lessonId']));
    return;
  }
  if (el.dataset['drillAction']) {
    practiceOrder(el.dataset['drillAction']);
    return;
  }
  if (key === 'example') {
    const [source, alternate] = examplePair();
    showComparison(
      source,
      alternate,
      () => beginPractice(new Practice('hold')),
      (n) => {
        beginPractice(new Practice('hold'));
        review = n;
        draw();
      },
    );
    return;
  }
  if (key === 'shelf') {
    saveShelf();
    return;
  }
  if (key === 'lessons') {
    chooseLesson();
    return;
  }
  if (key === 'exit-lesson') {
    if (practice) exitPractice();
    else close();
    return;
  }
  if (practice) {
    const p = practice;
    switch (key) {
      case 'retry':
        p.retry();
        beginPractice(p);
        return;
      case 'hint':
        dialog(
          p.lesson.title,
          `<div class="choices"><p>${esc(p.lesson.hint)}</p>${button('close', 'Got it', 'primary')}</div>`,
        );
        return;
      case 'watch-source':
        review = 15;
        draw();
        return;
      case 'advance-source':
        review = review === p.original.length ? 15 : review! + 1;
        draw();
        return;
      case 'aim-lesson':
        dialog(
          'Choose a tile',
          `<section class="choices">${options.map((a) => orderButton(a, v.pieces, pos(a.cell!), '', '', true)).join('')}</section>`,
        );
        return;
      case 'log':
        dialog(
          'Practice log',
          `<section class="events">${(review === null
            ? p.match.events()
            : p.original.events(review)
          )
            .reverse()
            .map((e) => `<p>${esc(e.text)}</p>`)
            .join('')}</section>`,
        );
        return;
    }
  }
  if (hand !== undefined) {
    selectCard(+hand);
    return;
  }
  if (card) {
    inspect(card, piece(id), !!id && v.activation?.piece === id);
    return;
  }
  if (action && canPlay()) {
    const a = v.legal.find((x) => x.id === action) ?? preview?.legal.find((x) => x.id === action);
    if (a) {
      close();
      play(a);
    }
    return;
  }
  if (!key) return;
  if (key.startsWith('cam-')) {
    map.camera(key.slice(4) as keyof typeof bindings);
    return;
  }
  switch (key) {
    case 'plan':
      if (canPlay() && !v.pending && pack.rules.turns === 'full') {
        if (plan) reviewPlan(plan);
        else {
          plan = new OrderPlan(pack, game.view(perspective));
          draw();
          notify('Planning · Orders stay here until you commit');
        }
      }
      break;
    case 'plan-review':
      if (plan) reviewPlan(plan);
      break;
    case 'discard-plan':
      plan = undefined;
      restoreBoard();
      break;
    case 'commit-plan':
      commitPlan();
      break;
    case 'undo':
      undoLast();
      break;
    case 'intel':
      if (canPlay())
        showIntel(
          pack,
          v,
          options.filter((a) => a.cell === selected),
          draw,
        );
      break;
    case 'threats':
      if (canPlay()) {
        toggleThreats();
        draw();
      }
      break;
    case 'reveal':
      perspective = game.decision;
      hidden = false;
      draw();
      break;
    case 'manual':
      showManual();
      panel
        .querySelector('.learn')!
        .insertAdjacentHTML(
          'afterbegin',
          `<button class="practice-link" data-do="lessons">${icon('flag')} Practice · Four short exercises</button>`,
        );
      break;
    case 'next-unit': {
      const keyboard = el.matches(':focus-visible');
      cycle(1);
      if (keyboard)
        (
          $('ticker').querySelector<HTMLButtonElement>('[data-do=next-unit]') ??
          $('projection').querySelector<HTMLButtonElement>('.active')
        )?.focus();
      break;
    }
    case 'support':
      targetChoices(options.filter((a) => a.kind === 'ability' && here(a.cell!)?.owner === v.self));
      break;
    case 'splash':
      targetChoices(options.filter((a) => a.secondary && a.cell === selected));
      break;
    case 'menu':
      menu();
      break;
    case 'rooms': {
      const local = document.querySelector('meta[name="command-host"][content="local"]');
      const launch = local
        ? '<a href="/room/start" target="_blank" rel="noopener">Open room lobby ↗</a>'
        : '<a href="https://github.com/zevarix/command/releases/download/v0.1.0-preview.10/Command-Rooms.zip" download target="_blank" rel="noopener noreferrer">Download Command Rooms ↗</a>';
      dialog(
        'Duel rooms',
        `<section class="room-guide"><small>1v1 · Local host · Unranked</small>
    <h3>Two players, two private hands</h3>
    <p>Play on one computer using two browser profiles. Each profile sees its own cards. Public internet matchmaking is still closed.</p>
    ${local ? '' : '<p>Extract the room download and run <code>node rooms.mjs</code> in that folder with Node.js 22.13 or newer. Open the address it prints in both profiles.</p>'}
    <p>Choose the same pack. Use <strong>Create room</strong> and share the code, or both choose <strong>Find match</strong>. Use the same profile to reconnect, even after restarting the host. The five-minute decision clock keeps running.</p>
    ${launch}
    <p>Your current skirmish stays here. Each player can switch between 3D and an overhead board.</p>
    ${!local && document.querySelector('meta[name="command-revision"]') ? '<a href="./rooms/">Private online pilot ↗</a>' : ''}
    ${button('menu', icon('left') + ' Game menu')}</section>`,
      );
      break;
    }
    case 'teams': {
      // A separate group may take the device. Hide the current duel hand
      // immediately and require its owner to reveal it on return.
      if (hotseat() && live()) {
        hidden = true;
        draw();
      }
      openTeams(hidden ? close : menu);
      break;
    }
    case 'campaign':
      openCampaign({
        game,
        original,
        back: menu,
        debrief: reviewDuel,
        launch: (match, source, cursor) => {
          if (!autosave.check() || autosave.problem)
            throw Error('Restore browser saving in Game menu before starting a mission.');
          if (game.length || game.branch || autosave.saved)
            shelf.keep({ game, modes, original }, replay);
          const controllers: Modes = { A: 'human', B: 'standard' };
          autosave.write({ game: match, modes: controllers, original: source });
          if (autosave.problem)
            throw Error('Could not save the mission. Your current match is still open.');
          restart(match, controllers, source, false);
          if (cursor !== undefined) seek(cursor);
        },
      });
      break;
    case 'workshop':
      openWorkshop(menu, (content) => {
        const m = new Match(
          content,
          setup(shuffleSeed(game.seed), Object.keys(content.decks), 'A'),
        );
        confirmChange('Play custom pack', () => restart(m, { A: 'human', B: 'standard' }));
      });
      break;
    case 'sound':
    case 'quick-sound':
      mixer.toggle();
      break;
    case 'inspect': {
      const p =
        here(selected) ??
        (cardIndex === null
          ? piece(v.pending?.target ?? v.activation?.piece ?? start?.piece)
          : undefined);
      if (p) inspect(p.card, p, p.id === v.activation?.piece);
      else if (cardIndex !== null) {
        const id = v.hand[cardIndex];
        if (id) inspect(id);
      }
      break;
    }
    case 'close':
      close();
      break;
    case 'log':
      dialog(
        'Battle log',
        `<section class="events"><small>${roundName()} · Decision ${v.revision}</small>
   ${
     game
       .events(replay ?? game.length)
       .map((e) => `<p><small>${esc(e.kind)}</small> ${esc(e.text)}</p>`)
       .reverse()
       .join('') || '<p>Awaiting first deployment.</p>'
   }</section>`,
      );
      break;
    case 'random':
      ($('seed') as HTMLInputElement).value = String(shuffleSeed(game.seed));
      break;
    case 'victory':
      showVictory(practice ? standardPack : pack, v);
      break;
    case 'debrief':
      reviewDuel(game, undefined, original);
      break;
    case 'customize':
      customizeRematch();
      break;
    case 'pair':
      pairTrial(game, modes, (next) =>
        switchLine(new Match(pack, game.exportPrivate().setup), next),
      );
      break;
    case 'rematch':
      restart(
        new Match(pack, { ...game.exportPrivate().setup, seed: shuffleSeed(game.seed) }),
        modes,
      );
      break;
    case 'export':
      download();
      break;
    case 'recover':
      download(true);
      break;
    case 'clear-save':
      confirmChange(
        'Clear local save',
        () => {
          if (!autosave.clear()) {
            menu();
            return;
          }
          restart(
            new Match(standardPack, setup(shuffleSeed(game.seed), undefined, 'A')),
            { A: 'human', B: 'standard' },
            undefined,
            false,
          );
          notify('Local save cleared');
        },
        true,
      );
      break;
    case 'compare':
      if (original) {
        const source = original;
        showComparison(
          source,
          game,
          (n) => confirmChange('Branch again', () => revisit(source, n, true)),
          (n) => confirmChange('View original', () => revisit(source, n)),
        );
      }
      break;
    case 'original':
      if (original) confirmChange('Return to original', () => revisit(original!, 0));
      break;
    case 'replay':
      if (game.result) {
        close();
        seek(0);
      }
      break;
    case 'back':
      seek(replay! - 1);
      break;
    case 'step':
      seek(replay! + 1);
      break;
    case 'nextRound':
    case 'prevRound': {
      const frames = game
        .exportPrivate()
        .steps.flatMap((s, i) => (s.events.some((e) => e.kind === 'round') ? [i + 1] : []));
      seek(
        key === 'nextRound'
          ? (frames.find((i) => i > replay!) ?? game.length)
          : (frames.reverse().find((i) => i < replay!) ?? 0),
      );
      break;
    }
    case 'speed':
      speed = speed === 4 ? 1 : speed * 2;
      draw();
      break;
    case 'toggle':
      if (replay === game.length) replay = 0;
      running = !running;
      draw();
      break;
    case 'fork':
      forkDialog();
      break;
    case 'return':
      mixer.stopEffects();
      replay = null;
      running = false;
      draw();
      break;
  }
});
document.addEventListener('keydown', (e) => {
  if (practice || hidden || panel.open || (game.result && replay === null)) return;
  if (replay !== null) {
    if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
      e.preventDefault();
      running = !running;
      draw();
    }
    return;
  }
  if ((e.metaKey || e.ctrlKey) && !e.shiftKey && e.key.toLowerCase() === 'z' && canPlay()) {
    e.preventDefault();
    if (!e.repeat) undoLast();
    return;
  }
  if (e.key === 'Escape') returnToUnit();
  if (
    !e.metaKey &&
    !e.ctrlKey &&
    !e.altKey &&
    !e.repeat &&
    ['n', 'e', 'q'].includes(e.key.toLowerCase()) &&
    (ready.length || v.activation)
  ) {
    e.preventDefault();
    const onMap = (e.target as HTMLElement).classList.contains('tile');
    cycle(e.shiftKey || e.key.toLowerCase() === 'q' ? -1 : 1);
    if (onMap) $('projection').querySelector<HTMLButtonElement>('.active')?.focus();
  }
  if (/^[1-7]$/.test(e.key) && !e.metaKey && !e.ctrlKey && !e.altKey) selectCard(+e.key - 1);
});
installControls();
resume();
// A shared playtest link opens settings once. It cannot bypass the hotseat
// shield, start a game, replace a save or interrupt an active lesson.
const entry = new URL(location.href);
if (entry.searchParams.get('trial') === '1' && !hidden && !practice) {
  if (location.protocol === 'https:' || location.protocol === 'http:') {
    entry.searchParams.delete('trial');
    history.replaceState(history.state, '', entry);
  }
  menu();
  $('trial-shortcut').click();
}
