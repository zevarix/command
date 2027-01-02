import { cardById } from './rules/cards';
import { required } from './required';
import { standardPack as pack } from './pack';
import { $, art, dialog, esc, icon } from './ui';
import {
  TeamMatch,
  coordinate,
  goal,
  localPilot,
  orderKey,
  pilots,
  rounds,
  sideOf,
  sides,
  signalMap,
  teamBot,
  type Pilot,
  type Side,
  type TeamCommand,
  type TeamMode,
  type TeamOrder,
  type TeamView,
} from './teams';
import './teams.css';

const slot = 'command.stargazer.team-ops';
const unitName = (v: TeamView, p: Pilot) => cardById(pack.cards, v.units[p].card).name;
const faction = (side: Side) => '<span class="sr-' + side + '">' + sides[side] + '</span>';
const pilot = (seat: Pilot) => '<b class="sr-' + sideOf[seat] + '">' + seat + '</b>';
const modeLabel = (mode: TeamMode) => (mode === 'coop' ? 'Co-op · 2 vs AI' : '2 vs 2 · Hotseat');
const runButton = (key: string, label: string, css = '') =>
  '<button data-signal="' + key + '" class="' + css + '">' + label + '</button>';
const directions =
  '<details><summary>Signal Run rules</summary><p>Response pilots A and C face Security pilots B and D. Each pilot gets one turn with 2 action points each round. Move and fire at most once each. A shot pauses for Cover if the target can reduce the damage. Their partner gets the next chance if the target declines or has no Cover. Only one reaction can resolve the shot.</p><p>Each pilot has two shuffled support cards and draws the next after using the first. Repair costs 1 AP. Cover uses no AP. A shield blocks 1 damage until hit or round end. Low cover blocks 1 too. Every hit deals at least 1. Walls block sight and movement.</p><p>Hold a gold signal at round end for 1 team point. First to ' +
  goal +
  ' or the higher score after ' +
  rounds +
  ' rounds wins. Ties draw. Defeat both enemies to win immediately. Initiative changes teams every round.</p></details>';

function scores(v: TeamView) {
  const score = (s: Side) =>
    '<strong class="sr-' +
    s +
    '">' +
    sides[s] +
    ' <b>' +
    v.score[s] +
    ' / ' +
    goal +
    '</b></strong>';
  return (
    '<div class="sr-score">' +
    score('blue') +
    '<small>Round ' +
    v.round +
    ' / ' +
    rounds +
    '</small>' +
    score('orange') +
    '</div>'
  );
}

function timeline(v: TeamView) {
  if (v.result) return '<div class="sr-queue"><small>Operation complete</small></div>';
  if (v.pending)
    return (
      '<div class="sr-queue"><small>Shot paused</small>' +
      pilot(v.active) +
      icon('aim') +
      pilot(v.pending.target) +
      '<small>· Reaction</small>' +
      pilot(v.decision) +
      '</div>'
    );
  const next = v.queue
    .map(
      (p, i) => '<span class="sr-' + sideOf[p] + (i === 0 ? ' sr-now' : '') + '">' + p + '</span>',
    )
    .join(icon('right'));
  return '<div class="sr-queue"><small>Turn order</small>' + next + '</div>';
}

function board(v: TeamView, target?: number) {
  const occupied = Object.values(v.units).filter((u) => u.hp);
  const cells = signalMap.tiles
    .map((_, i) => {
      const x = i % signalMap.width,
        y = signalMap.height - 1 - Math.floor(i / signalMap.width);
      const n = y * signalMap.width + x,
        t = signalMap.tiles[n],
        name = coordinate(n);
      const unit = occupied.find((u) => u.cell === n),
        opts = v.legal.filter((o) => o.cell === n);
      const mark = t === 'objective' || t === 'relay';
      const terrain =
        t === 'cover' ? 'Low cover' : t === 'wall' ? 'Wall' : mark ? 'Signal' : 'Open';
      const action = opts.some((o) => o.kind === 'attack')
        ? 'attack'
        : opts.some((o) => o.kind === 'move')
          ? 'move'
          : opts.length
            ? 'aid'
            : '';
      const who = unit
        ? unit.seat +
          ' · ' +
          unitName(v, unit.seat) +
          ' · ' +
          unit.hp +
          ' HP' +
          (unit.guard ? ' · Guard' : '')
        : '';
      const targetable = opts.length || (v.self && unit && !v.pending);
      const label = [
        name,
        terrain,
        who,
        ...opts.map((o) =>
          o.kind === 'move'
            ? 'Move · 1 AP'
            : o.kind === 'attack'
              ? 'Select to attack · ' + o.damage + ' damage'
              : 'Select for ' + o.kind,
        ),
      ]
        .filter(Boolean)
        .join(' · ');
      const portrait = unit
        ? '<img src="' +
          art(cardById(pack.cards, unit.card).art) +
          '" alt=""><b>' +
          unit.seat +
          '</b><strong>' +
          unit.hp +
          '<i> HP</i></strong>' +
          (unit.guard ? '<span class="sr-ward">' + icon('shield') + '</span>' : '')
        : '';
      const sign = mark
        ? '<span class="sr-site">' + icon('flag') + '</span>'
        : t === 'cover'
          ? '<i class="sr-cover"></i>'
          : '';
      const glyph = action
        ? '<span class="sr-glyph">' +
          icon(action === 'attack' ? 'aim' : action === 'aid' ? 'protect' : 'move') +
          '</span>'
        : '';
      const css =
        'sr-cell sr-' +
        t +
        (unit ? ' sr-' + unit.side : '') +
        (!v.result && unit?.seat === v.active ? ' acting' : '') +
        (n === target || (unit && unit.seat === v.pending?.target) ? ' targeted' : '');
      return (
        '<button data-run-cell="' +
        n +
        '" data-zone="' +
        action +
        '" class="' +
        css +
        '" title="' +
        esc(label) +
        '" aria-label="' +
        esc(label) +
        '"' +
        (targetable ? '' : ' disabled') +
        '>' +
        portrait +
        sign +
        glyph +
        '<small>' +
        name +
        '</small></button>'
      );
    })
    .join('');
  return (
    '<div class="sr-field"><div class="sr-map" aria-label="Signal Run battlefield">' +
    cells +
    '</div>' +
    '<div class="sr-key"><span>' +
    icon('flag') +
    'Signal +1</span><span><i class="sr-cover"></i> Cover</span><span>' +
    icon('shield') +
    'Guard</span></div></div>'
  );
}

function orderButton(v: TeamView, o: TeamOrder) {
  const unit = Object.values(v.units).find((u) => u.cell === o.cell && u.hp);
  const amount =
    o.kind === 'repair' && unit ? Math.min(2, cardById(pack.cards, unit.card).hp - unit.hp) : 0;
  const choices: Record<TeamOrder['kind'], [string, string, string]> = {
    move: ['move', 'Move', 'Move once this turn.'],
    attack: [
      'aim',
      'Fire · ' + o.damage + ' damage',
      'Fire once this turn. The enemy may use Cover Protocol.',
    ],
    protect: [
      'protect',
      'Protect ' + unit?.seat,
      'Give your partner Guard until hit or round end.',
    ],
    repair: [
      'repair',
      'Repair ' + unit?.seat + ' · +' + amount + ' HP',
      'Discard Field Repair to restore up to 2 HP.',
    ],
    brace: ['shield', 'Brace · Guard +1 range', 'Gain Guard and fire one tile farther this turn.'],
    guard: ['shield', 'Guard · −1 next hit', 'Reduce the next hit this round by 1, minimum 1.'],
    finish: ['finish', 'Finish', 'Give up any unused AP and hand over control.'],
    cover: [
      'shield',
      'Cover · ' + o.damage + ' damage',
      'Spend Cover Protocol and resolve the shot.',
    ],
    decline: [
      'decline',
      'Decline · ' + o.damage + ' damage',
      'Keep your card. A teammate with Cover may still react.',
    ],
  };
  const [symbol, title, description] = choices[o.kind];
  const price = v.pending ? '0 AP' : o.kind === 'finish' ? 'Ends turn' : '1 AP';
  const primary = ['attack', 'cover', 'repair'].includes(o.kind);
  return (
    '<button data-order-key="' +
    orderKey(o) +
    '" data-tip-name="' +
    esc(title + ' · ' + price) +
    '" data-tip="' +
    esc(description) +
    '" class="' +
    (primary ? 'primary' : '') +
    '">' +
    icon(symbol) +
    esc(title) +
    '</button>'
  );
}

function consoleView(v: TeamView, target?: number) {
  const p = v.decision,
    unit = v.units[p],
    def = cardById(pack.cards, unit.card);
  const dest = Object.values(v.units).find((u) => u.hp && u.cell === target);
  const abilities = v.legal.filter(
    (o) => o.kind !== 'move' && (o.cell === undefined || target === o.cell),
  );
  const buttons = abilities.map((o) => orderButton(v, o)).join('');
  const turn = v.pending
    ? 'Reaction · ' + p + ' for ' + v.pending.target
    : 'Pilot ' + p + ' · ' + v.ap + ' AP left';
  const self = v.hand[0],
    support = self ? cardById(pack.cards, self) : undefined;
  const ally = pilots.find((a) => a !== p && sideOf[p] === sideOf[a])!;
  const stock = v.units[ally].hp
    ? 'Ally ' +
      ally +
      ' · ' +
      v.alliedStock[ally] +
      (v.alliedStock[ally] === 1 ? ' card' : ' cards') +
      ' left'
    : 'Ally ' + ally + ' · Out';
  const card = support
    ? '<div class="sr-private"><img src="' +
      art(support.art) +
      '" alt=""><div><small>Private support</small><b>' +
      esc(support.name) +
      '</b><p>' +
      (self === 'N01'
        ? 'Select a damaged friendly pilot. Restore up to 2 HP for 1 AP.'
        : 'React to a hit on either ally. Reduce damage by 2, minimum 1.') +
      '</p></div></div>'
    : '<p>Both support cards spent.</p>';
  const aim =
    dest && target !== undefined
      ? '<p class="sr-target">' +
        pilot(dest.seat) +
        ' · ' +
        esc(unitName(v, dest.seat)) +
        ' · ' +
        dest.hp +
        ' HP' +
        (dest.guard ? ' · Guard' : '') +
        (!abilities.some((o) => o.cell === target) ? ' · No target orders' : '') +
        '</p>'
      : '';
  const hint = v.pending
    ? pilot(v.active) +
      ' fires on ' +
      pilot(v.pending.target) +
      ' for ' +
      v.pending.damage +
      '. Choose Cover or Decline.'
    : dest && abilities.some((o) => o.cell === target)
      ? 'Choose an order below or select another tile.'
      : [
          v.legal.some((o) => o.kind === 'move') ? 'Tap » to move.' : '',
          v.legal.some((o) => o.kind === 'attack') ? 'Select a crosshair to fire.' : '',
          v.legal.some((o) => o.kind === 'repair' || o.kind === 'protect')
            ? 'Select + to help.'
            : '',
        ]
          .filter(Boolean)
          .join(' ') || 'Choose an order or Finish to hand over.';
  return (
    '<div class="sr-console"><small>' +
    faction(sideOf[p]) +
    ' &nbsp; ' +
    esc(def.name) +
    '</small>' +
    '<h2 role="status" tabindex="-1">' +
    turn +
    '</h2><p>' +
    hint +
    '</p>' +
    aim +
    '<div class="sr-orders">' +
    buttons +
    '</div>' +
    '<div class="sr-spec"><span>HP ' +
    unit.hp +
    '/' +
    def.hp +
    '</span><span>ATK ' +
    def.atk +
    '</span><span>MOV ' +
    def.mov +
    '</span><span>RNG ' +
    (def.rng + Number(v.braced && !v.pending)) +
    '</span></div>' +
    card +
    '<small>' +
    stock +
    '</small></div>'
  );
}

function intermission(v: TeamView) {
  if (v.result) {
    const { winner, reason } = v.result;
    return (
      '<div class="sr-handoff"><small>' +
      reason +
      '</small><h2>' +
      (winner ? faction(winner) + ' win' : 'Draw') +
      '</h2>' +
      '<p>' +
      v.score.blue +
      ' – ' +
      v.score.orange +
      ' team points</p>' +
      runButton('briefing', 'New operation', 'primary') +
      '</div>'
    );
  }
  const p = v.decision,
    ai = localPilot(v.mode, p);
  const after = v.pending
    ? p === v.pending.target
      ? 'Your pilot is under fire.'
      : 'Your teammate is under fire.'
    : 'Take 2 actions, then pass control.';
  return (
    '<div class="sr-handoff"><small>' +
    faction(sideOf[p]) +
    ' · ' +
    (v.pending ? 'Reaction' : 'Next turn') +
    '</small>' +
    '<h2 role="status" tabindex="-1">' +
    (ai ? 'Local AI · ' + p : 'Pass to pilot ' + p) +
    '</h2>' +
    '<p>' +
    (ai ? 'Choosing an order…' : after + ' Reveal only when ready.') +
    '</p>' +
    (ai ? '' : runButton('reveal', icon('eye') + ' Reveal ' + p + '’s hand', 'primary')) +
    '</div>'
  );
}

export function openTeams(back: () => void) {
  let previous: string | null = null,
    match: TeamMatch | undefined,
    notice = '',
    locked = false;
  try {
    previous = localStorage.getItem(slot);
    if (previous) {
      if (previous.length > 32000) throw Error('Oversized team save');
      match = TeamMatch.load(pack, JSON.parse(previous));
    }
  } catch {
    notice =
      previous !== null
        ? 'This team save needs another version. Starting over replaces it.'
        : 'Browser storage unavailable. This operation stays in memory.';
  }
  dialog('Team operations', '<section id="signal-run"></section>');
  const panel = $('panel') as HTMLDialogElement,
    root = $('signal-run');
  const events = new AbortController();
  let timer: number | undefined;
  function leave() {
    clearTimeout(timer);
    events.abort();
  }
  function active() {
    return panel.open && root.isConnected;
  }
  panel.addEventListener('close', leave, { once: true, signal: events.signal });
  function save() {
    try {
      if (previous !== localStorage.getItem(slot)) {
        locked = true;
        notice = 'Another tab changed the operation. Reopen Team operations to resume.';
        return;
      }
      const raw = JSON.stringify(match!.save());
      localStorage.setItem(slot, raw);
      previous = raw;
      notice = '';
    } catch {
      notice = 'Storage unavailable. Your latest orders are in memory only.';
    }
  }
  const warning = () => (notice ? '<p role="alert" class="sr-warning">' + notice + '</p>' : '');
  function briefing(confirm = false) {
    clearTimeout(timer);
    root.removeAttribute('data-live');
    delete root.dataset['seat'];
    const v = match?.view();
    const resume =
      v && !v.result
        ? runButton(
            'resume',
            icon('play') + ' Resume · Round ' + v.round + ' · ' + modeLabel(v.mode),
            'primary',
          )
        : '';
    root.innerHTML =
      '<div class="sr-hero"><img alt="" src="' +
      art(cardById(pack.cards, 'R01').art) +
      '"><div><small>Relay defense &nbsp; / &nbsp; Local</small><h1>Signal Run</h1>' +
      '<p>Four pilots. Three signals. Hold gold sites together to score ' +
      goal +
      ' points or eliminate the enemy team.</p></div></div>' +
      warning() +
      '<div class="sr-start">' +
      (confirm
        ? '<p>Replace the team operation? Your skirmish will stay untouched.</p>' +
          runButton('cancel', 'Keep operation') +
          runButton('replace', 'Replace', 'primary')
        : resume +
          '<label>First team <select id="signal-first"><option value="blue">Response · A + C</option><option value="orange">Security · B + D</option></select></label>' +
          '<div class="sr-modes">' +
          runButton('coop', icon('play') + ' Co-op · 2 vs AI', resume ? '' : 'primary') +
          runButton('versus', '2 vs 2 · Hotseat') +
          '</div>') +
      '</div><p>Each pilot gets two actions. Pass the device between players. Team progress saves separately from your duel.</p>' +
      directions +
      runButton('back', icon('left') + ' Game menu', 'sr-back');
    panel.scrollTop = 0;
  }
  let mode: TeamMode = 'coop',
    first: Side = 'blue';
  function begin() {
    match = new TeamMatch(pack, {
      mode,
      first,
      seed: required(crypto.getRandomValues(new Uint32Array(1))[0], 'seed'),
    });
    save();
    draw();
  }
  function commit(c: TeamCommand) {
    match!.play(c);
    save();
    draw(!locked && match!.view().decision === c.seat && !localPilot(match!.view().mode, c.seat));
  }
  function draw(revealed = false, target?: number) {
    clearTimeout(timer);
    if (!active() || !match) return;
    if (locked) {
      root.innerHTML = warning() + runButton('back', 'Game menu');
      return;
    }
    const state = match.view();
    const own = revealed && !state.result && !localPilot(state.mode, state.decision);
    const v = own ? match.view(state.decision) : state;
    root.dataset['live'] = String(v.revision);
    root.dataset['seat'] = v.decision;
    root.innerHTML =
      scores(v) +
      timeline(v) +
      warning() +
      '<div class="sr-layout">' +
      board(v, target) +
      (own ? consoleView(v, target) : intermission(v)) +
      '</div>' +
      '<div class="sr-foot"><div class="sr-history">' +
      v.log
        .slice(-3)
        .map((l) => '<p>' + esc(l) + '</p>')
        .join('') +
      '</div>' +
      runButton('briefing', icon('left') + ' Briefing', 'sr-back') +
      '</div>' +
      directions;
    panel.scrollTop = 0;
    root.querySelector<HTMLElement>('[role=status]')?.focus({ preventScroll: true });
    if (!v.result && !document.hidden && localPilot(v.mode, v.decision)) {
      timer = window.setTimeout(() => {
        if (!active() || document.hidden) return;
        commit(teamBot(pack, match!.view(v.decision)));
      }, 700);
    }
  }
  function hideHand() {
    if (active() && root.hasAttribute('data-live') && match && !match.view().result) draw();
  }
  window.addEventListener('pagehide', hideHand, { signal: events.signal });
  window.addEventListener('pageshow', hideHand, { signal: events.signal });
  document.addEventListener('visibilitychange', hideHand, { signal: events.signal });
  root.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('button');
    if (!button || !root.contains(button)) return;
    const { signal, runCell, orderKey: key } = button.dataset;
    if (signal === 'back') {
      leave();
      back();
      return;
    }
    if (locked) return;
    if (signal === 'cancel') {
      briefing();
      return;
    }
    if (signal === 'briefing') {
      briefing();
      return;
    }
    if (signal === 'coop' || signal === 'versus') {
      mode = signal;
      first = ($('signal-first') as HTMLSelectElement).value as Side;
      if ((match && !match.view().result) || (!match && previous !== null)) briefing(true);
      else begin();
      return;
    }
    if (signal === 'replace') {
      begin();
      return;
    }
    if (signal === 'reveal') {
      draw(true);
      return;
    }
    if (signal === 'resume') {
      draw();
      return;
    }
    if (!match || !root.querySelector('.sr-console')) return;
    const v = match.view();
    if (runCell !== undefined && button.dataset['zone'] !== 'move') {
      draw(true, Number(runCell));
      return;
    }
    const order = runCell !== undefined ? 'move-' + runCell : key;
    if (order) commit({ seat: v.decision, revision: v.revision, order });
  });
  briefing();
}
