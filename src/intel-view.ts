import { cardById } from './rules/cards';
import type { Action, Observation, Pack } from './types';
import { $, dialog, close, esc, icon, pos } from './ui';
import { scoreProjection, shotForecast, threatLayers, type Threat } from './intel';
import './intel.css';

let overlay = false;
export function toggleThreats() {
  overlay = !overlay;
}
export function threatsOn() {
  return overlay;
}
export function resetThreats() {
  overlay = false;
}

type Shot = NonNullable<ReturnType<typeof shotForecast>>;
type Score = ReturnType<typeof scoreProjection>;
type Layers = ReturnType<typeof threatLayers>;
const rival = (v: Observation) => (v.self === 'A' ? 'B' : 'A');
const signed = (n: number) => (n > 0 ? '+' + n : '−' + Math.abs(n));
const verdict = (s: Shot) => (s.after > 0 ? '' : s.best > 0 ? 'Lethal if undefended' : 'Lethal');
const lethal = (hp: number) => (hp > 0 ? hp + ' HP' : '0 HP · defeated');

export function intelLabel(v: Observation, aimed: Action[]) {
  return v.pending || aimed.some((a) => a.kind === 'attack') ? 'Forecast' : 'Intel';
}

export function forecastPrompt(pack: Pack, v: Observation, action: Action) {
  const s = shotForecast(pack, v, action);
  if (!s) return 'Choose an attack';
  const mod = s.auto
    ? 'Auto Guard −1 · '
    : s.angle
      ? s.angle + ' ' + signed(s.modifier) + ' · '
      : '';
  const change = s.target.hp + ' → ' + s.after + ' HP';
  const warning = verdict(s) || (s.best > s.after ? 'Before defense' : '');
  return mod + change + (warning ? ' · ' + warning : '') + (s.secondary ? ' · Splash 1' : '');
}

function combat(pack: Pack, v: Observation, aimed: Action[]) {
  const attacks = aimed.filter((a) => a.kind === 'attack');
  const s = shotForecast(pack, v, attacks[0]);
  if (!s) return '';
  const { target, attacker } = s;
  const unit = (id: string) => esc(cardById(pack.cards, id).name);
  const factors = [
    s.atk + ' ATK',
    s.marked && 'Mark +1',
    s.angle && s.angle + ' ' + signed(s.modifier),
    s.armor && 'Armor −' + s.armor,
    s.cover && 'Cover −1',
    s.ignored && 'Cover ignored',
    s.guard && 'Guard −1',
    s.auto && 'Auto Guard −1',
  ].filter(Boolean);
  const splash = new Set(v.pending ? [v.pending.secondary] : attacks.map((a) => a.secondary));
  const other = v.pieces.filter((p) => splash.has(p.id));
  return `<section class="intel-shot">
    <small>${unit(attacker.card)} · ${pos(attacker.cell)} → ${pos(target.cell)}</small>
    <h2>${unit(target.card)}</h2>
    <div class="intel-readout"><strong>${target.hp} → ${s.after} HP</strong><b>${verdict(s) || '−' + s.damage + ' HP'}</b></div>
    <div class="intel-meter" aria-hidden="true" style="--health:${(100 * s.after) / target.hp}%"></div>
    <p>${factors.join(' · ')}<br><b>${s.damage} damage</b> before defense · Minimum 1</p>
    <small>${v.pending ? 'Your responses' : 'Defensive possibilities'}</small>
    ${
      s.options
        .map(
          (o) =>
            `<div class="intel-response"><span>${esc(o.name)}${o.possible ? ' if held' : ''} · ${o.cost} CP</span><b>${lethal(Math.max(0, target.hp - o.damage))}</b></div>`,
        )
        .join('') ||
      '<p>' +
        (s.reacted ? 'Reaction already spent.' : 'No eligible defense from this position.') +
        '</p>'
    }
    ${s.options.some((o) => o.possible) ? '<p>A card in the opposing deck could help. Their hand is hidden.</p>' : ''}
    ${v.pending ? '<div class="intel-response"><span>Decline · 0 CP</span><b>' + lethal(s.after) + '</b></div>' : ''}
    ${
      other.length
        ? `<small>Splash · 1 damage${other.length > 1 ? ' · Choose one' : ''}</small>
      ${other.map((p) => `<div class="intel-response"><span>${pos(p.cell)} · ${unit(p.card)}</span><b>${p.hp} → ${lethal(p.hp - 1)}</b></div>`).join('')}`
        : ''
    }
  </section>`;
}

function summary(s: Score, pack: Pack) {
  if (pack.rules.elimination) {
    if (s.empty && !s.cap)
      return (
        'Seat ' + s.empty + ' has no pieces. A wipe depends on reinforcement options at round end.'
      );
    if (!s.cap)
      return (
        'At round ' +
        pack.rules.rounds +
        ', most pieces wins. Total HP breaks a tie. Equal totals draw.'
      );
    return s.leading
      ? 'Seat ' +
          s.leading +
          ' would win on ' +
          (s.left.count !== s.right.count ? 'piece count.' : 'total HP.')
      : 'Equal pieces and HP would draw.';
  }
  if (s.ending) {
    const limit = s.cap ? 'at the round cap' : 'at the target';
    return s.leading
      ? 'Seat ' + s.leading + ' would win ' + limit + '.'
      : 'Equal scores would draw ' + limit + '.';
  }
  return (
    (s.leading ? 'Seat ' + s.leading + ' would lead.' : 'Scores would be tied.') +
    ' Target ' +
    pack.rules.goal +
    ' VP · ' +
    pack.rules.rounds +
    ' rounds.'
  );
}

function estimate(pack: Pack, v: Observation) {
  const s = scoreProjection(pack, v);
  const sides = [s.left, s.right];
  const change = (seat: Score['left']) =>
    pack.rules.elimination
      ? seat.count + (seat.count === 1 ? ' piece' : ' pieces') + ' · ' + seat.hp + ' HP'
      : seat.vp + ' + ' + seat.gain + ' → ' + seat.total + ' VP';
  const status = (site: Score['sites'][number]) => {
    if (site.owner) return 'Seat ' + site.owner + (site.shot ? ' · Threatened' : ' · Held');
    if (site.occupied) return 'Occupied · No control';
    if (site.reach.length === 2) return 'Open · Contested';
    return site.reach.length ? 'Open · ' + site.reach[0] + ' can reach' : 'Open';
  };
  return `<section class="intel-score">
    <small>Round ${v.round} · If positions hold</small>
    <div class="intel-sides">${sides.map((seat) => `<div class="${seat.seat}">Seat ${seat.seat}<strong>${change(seat)}</strong></div>`).join('')}</div>
    <p>${summary(s, pack)}${v.pending ? ' This estimate excludes the pending hit.' : ''}</p>
    ${s.sites
      .map(
        (
          site,
        ) => `<div class="intel-site ${site.owner ?? ''}"><b>${site.relay ? '✦' : '◇'} ${pos(site.cell)}</b>
      <span>${status(site)}${site.owner && !pack.rules.elimination ? ' · +1 VP' : ''}</span></div>`,
      )
      .join('')}
    ${s.sites.some((site) => site.relay) ? '<p>Hold the relay with a mobile piece for +1 CP if play continues.</p>' : ''}
    ${s.sites.some((site) => site.reach.length === 2) ? '<p>A contested site is open to both sides this round.</p>' : ''}
    ${s.sites.some((site) => site.shot) ? '<p>A threatened holder is in enemy range. It keeps control while it survives and stays.</p>' : ''}
  </section>`;
}

// The right rail exists only on larger displays. Keep the full projection
// available in Intel at every width, including the overhead fallback.
export function projectRail(pack: Pack, v: Observation) {
  const slot = document.querySelector('#right .objective p');
  if (!slot || v.self !== v.decision || v.outcome || document.querySelector('#game[data-lesson]'))
    return;
  const s = scoreProjection(pack, v);
  const { left: a, right: b } = s;
  const value = (seat: typeof a) =>
    pack.rules.elimination ? seat.count + ' · ' + seat.hp + ' HP' : seat.total + ' VP';
  slot.className = 'intel-glance';
  slot.innerHTML = `<small>${pack.rules.elimination ? 'Pieces · HP' : 'If held'}</small>
    <span><b class="A">A ${value(a)}</b><b class="B">B ${value(b)}</b></span>`;
}

export function layerFor(pack: Pack, v: Observation) {
  return overlay && v.players[v.self] && !v.outcome ? threatLayers(pack, v, rival(v)) : undefined;
}

function origin(t: Threat) {
  return (
    pos(t.piece.cell) +
    (t.via === 'move' ? ' via ' + pos(t.from) : t.via === 'brace' ? ' + Brace' : '')
  );
}

export function tileRisk(layers: Layers | undefined, cell: number) {
  if (!layers) return '';
  const line = (when: string, list: Threat[] | undefined) =>
    list
      ? when +
        ' from ' +
        list.slice(0, 2).map(origin).join(', ') +
        (list.length > 2 ? ' +' + (list.length - 2) + ' more' : '')
      : '';
  return [
    line('Threat this round', layers.now.get(cell)),
    line('After refresh', layers.next.get(cell)),
  ]
    .filter(Boolean)
    .join(' · ');
}

function sources(pack: Pack, v: Observation, layers: Layers) {
  const { now, next, marks } = layers;
  const cells = [...marks.keys()].sort((a, b) => a - b);
  const atRisk = v.pieces.find((p) => p.owner === v.self && marks.has(p.cell))?.cell;
  const held = v.round < pack.rules.rounds;
  function count(map: Map<number, Threat[]>, id: string) {
    let n = 0;
    for (const list of map.values()) if (list.some((t) => t.piece.id === id)) n++;
    return n;
  }
  const enemies = v.pieces.filter(
    (p) => p.owner !== v.self && cardById(pack.cards, p.card).atk > 0,
  );
  return `<section class="intel-threats">
    <small>Enemy attack coverage</small>
    <div class="intel-key"><span><i></i> This round · ${now.size}</span><span><i></i> After refresh · ${held ? next.size : '—'}</span></div>
    <p>Red stripes mark threatened tiles this round. Violet dots mark additional tiles after refresh. ${held ? 'Refreshed units lose modules, and temporary walls disappear.' : 'This is the final round.'}</p>
    ${
      cells.length
        ? `<div class="intel-scan">
      <label>Trace threats to <select id="intel-cell">
      ${cells.map((cell) => `<option value="${cell}"${cell === atRisk ? ' selected' : ''}>${pos(cell)}</option>`).join('')}
      </select></label><div id="intel-routes" aria-live="polite"></div></div>`
        : ''
    }
    ${
      enemies.length
        ? `<table><thead><tr><th scope="col">Enemy</th><th scope="col">Now</th><th scope="col">Next</th></tr></thead>
    <tbody>${enemies.map((p) => `<tr><th scope="row">${pos(p.cell)} · ${esc(cardById(pack.cards, p.card).name)}</th><td>${count(now, p.id)}</td><td>${held ? count(next, p.id) : '—'}</td></tr>`).join('')}</tbody></table>`
        : ''
    }
    <p>Coverage counts direct shots, moving then shooting and Brace. Each estimate assumes one unit acts alone. New cards, other moves and splash can change the danger.</p>
    <button type="button" id="intel-toggle" aria-pressed="${overlay}">${icon('eye')}${overlay ? 'Hide' : 'Show'} threats</button>
    <p>Hover, focus or hold a tile for firing positions.</p>
  </section>`;
}

export function showIntel(pack: Pack, v: Observation, aimed: Action[], draw: () => void) {
  const shot = combat(pack, v, aimed);
  const layers = threatLayers(pack, v, rival(v));
  dialog(
    shot ? 'Combat forecast' : 'Battlefield intel',
    `<div class="intel-report">${shot}${estimate(pack, v)}${sources(pack, v, layers)}</div>`,
  );
  if (layers.marks.size) {
    const select = $('intel-cell') as HTMLSelectElement;
    const routes = (label: string, list: Threat[] | undefined) =>
      list
        ? '<b>' +
          label +
          '</b>' +
          list
            .map(
              (t) =>
                '<div>' +
                esc(cardById(pack.cards, t.piece.card).name) +
                ' · ' +
                origin(t) +
                '</div>',
            )
            .join('')
        : '';
    function update() {
      const cell = Number(select.value);
      $('intel-routes').innerHTML =
        routes('This round', layers.now.get(cell)) + routes('After refresh', layers.next.get(cell));
    }
    select.onchange = update;
    update();
  }
  $('intel-toggle').onclick = () => {
    toggleThreats();
    close();
    draw();
  };
}
