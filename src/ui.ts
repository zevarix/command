import { cardById } from './rules/cards';
import { pack, names, manual, sceneTitle, emblem, factionClass } from './presentation';
import { trialCopy } from './trial-copy';
import { eliminationCopy, eliminationLimit, relayRule } from './victory-copy';
import type { Card, Piece } from './types';
import type { Entry } from './pack';
export const $ = (id: string) => document.getElementById(id)!;
export const pad = (n: number) => String(n).padStart(2, '0');
export const pos = (n: number) =>
  String.fromCharCode(65 + (n % pack.map.width)) + (Math.floor(n / pack.map.width) + 1);
export const esc = (v: unknown) =>
  String(v)
    .replaceAll('&', '&amp;')
    .replaceAll('"', '&quot;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
const paths: Record<string, string> = {
  lab: 'M9 3h6M10 3v7l-6 9q-1 2 2 2h12q3 0 2-2l-6-9V3M8 14h8m-7 3h.1m4 1h.1',
  plan: 'M4 5h3v3H4zM10 6h11M4 11h3v3H4zM10 12h8M4 17h3v3H4zM10 18h6',
  undo: 'M9 4 3 10l6 6M3 10h11q7 0 7 8v2',
  move: 'M4 6l6 6-6 6M12 6l6 6-6 6',
  finish: 'M3 12h13M10 6l6 6-6 6M21 4v16',
  pass: 'M5 5l9 7-9 7ZM19 5v14',
  decline: 'M5 5l14 14M19 5 5 19',
  mark: 'M12 2 22 12 12 22 2 12ZM12 8v8M8 12h8',
  repair: 'M9 3h6v6h6v6h-6v6H9v-6H3V9h6Z',
  north: 'M12 2 3 21l9-5 9 5Z',
  deploy: 'M3 15v5h18v-5M12 3v12M7 10l5 5 5-5',
  protect: 'M12 2 4 5v6q0 6 8 11 8-5 8-11V5ZM12 7v8M8 11h8',
  shield: 'M12 2 3.5 5.5v5.3C3.5 16 7.6 20 12 22c4.4-2 8.5-6 8.5-11.2V5.5L12 2ZM12 6v11',
  book: 'M12 6C9 3 4 4 2 4v15c3 0 7-1 10 2 3-3 7-2 10-2V4c-2 0-7-1-10 2v15',
  menu: 'M4 6h16M4 12h16M4 18h16',
  history: 'M3 12a9 9 0 1 1 3 7M3 5v7h7M12 7v6l4 2',
  close: 'M6 6l12 12M6 18 18 6',
  zoom: 'M5 12h14M12 5v14',
  minus: 'M5 12h14',
  top: 'M3 3h18v18H3zM3 12h18M12 3v18',
  left: 'M11 5 4 12l7 7M4 12h16',
  right: 'M13 5l7 7-7 7M20 12H4',
  reset: 'M8 3H3v5M16 3h5v5M8 21H3v-5M16 21h5v-5M8 12h8M12 8v8',
  aim: 'M12 2v5M2 12h5M12 17v5M17 12h5M20 12a8 8 0 1 1-16 0 8 8 0 1 1 16 0M11 12h2',
  flag: 'M5 22V3q4-2 8 0t7 0v11q-4 2-7 0t-8 0',
  deck: 'M6 6h13v15H6zM3 18V3h13',
  bolt: 'M14 2 4 14h7l-1 8 10-13h-7z',
  next: 'M5 5l8 7-8 7M13 5l8 7-8 7',
  info: 'M12 11v5M12 7v.3M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0',
  sound: 'M3 9h4l6-5v16l-6-5H3zM16 8q4 4 0 8M19 5q6 7 0 14',
  mute: 'M3 9h4l6-5v16l-6-5H3zM17 10l5 5m0-5-5 5',
  eye: 'M2 12Q12-3 22 12 12 27 2 12M15 12a3 3 0 1 1-6 0 3 3 0 1 1 6 0',
  play: 'M7 4v16l13-8z',
  pause: 'M8 5v14M16 5v14',
  save: 'M12 3v13m-5-5 5 5 5-5M4 16v5h16v-5',
  log: 'M8 6h13M8 12h13M8 18h13M3 6h1M3 12h1M3 18h1',
};
export const icon = (name: string) =>
  `<svg class="ico" viewBox="0 0 24 24" aria-hidden="true"><path d="${paths[name]}"/></svg>`;
export const tool = (action: string, symbol: string, label: string, show = false) =>
  `<button data-do="${action}" title="${label}" aria-label="${label}">${icon(symbol)}${show ? '<span>' + label + '</span>' : ''}</button>`;
export const faceArt = (c: Card | Entry) => (c.art ? art(c.art) : emblem(c));
export const mark = (id: string) =>
  pack.presentation
    ? icon(factionClass(id) === 'A' ? 'north' : factionClass(id) === 'B' ? 'shield' : 'aim')
    : `<i class="mark" style="mask-image:url(${art('./icons/' + id + '-colour.svg')})"></i>`;
export const stats = (c: Card | Entry, hp?: number) =>
  c.type === 'tactic'
    ? ''
    : `<div class="stats">${(['hp', 'atk', 'arm', 'mov', 'rng'] as const).map((k) => `<span><small>${k}</small><b>${k === 'hp' && hp !== undefined ? hp + '/' + c.hp : c[k]}</b></span>`).join('')}</div>`;
export const statuses = (p: Piece) =>
  [
    p.guard && 'Guard',
    p.marked && 'Marked',
    p.module,
    p.slowed && 'Slowed',
    p.disrupted && 'Disrupted',
    p.charges !== undefined && p.charges + ' charges',
  ]
    .filter(Boolean)
    .join(' · ');
export function cardFace(c: Card | Entry, p?: Piece, active = false) {
  return `<article class="face ${factionClass(c.faction)}">
  <div class="painting"><img src="${faceArt(c)}" alt=""><em class="price">${c.cost || 'T'}</em><h2>${esc(c.name)}</h2></div>
  <div class="metal"><small>${mark(c.faction)} ${esc(names[c.faction] ?? c.faction)}</small><small>${c.type}</small></div>
  ${stats(c, p?.hp)}<p>${esc(c.text)}</p>
  ${p ? `<strong>${active ? 'Active' : p.ready ? 'Ready' : 'Exhausted'} · ${pos(p.cell)} ${statuses(p)}</strong>` : ''}
  <q>${esc(c.flavor)}</q><footer>${c.id} <span>✦</span> ${c.effect ? esc(pack.presentation?.title ?? 'Foundations') : 'Design preview'}</footer></article>`;
}
export const findCard = (id: string) => manual.find((e) => e.id === id)!;
export const closeButton = () => tool('close', 'close', 'Return to match');
export const dialog = (label: string, content: string) => {
  const panel = $('panel') as HTMLDialogElement;
  panel.setAttribute('aria-label', label);
  panel.innerHTML = `<header><h2>${label}</h2>${closeButton()}</header>${content}`;
  if (!panel.open) panel.showModal();
  panel.scrollTop = 0;
};
export const close = () => ($('panel') as HTMLDialogElement).close();
export function showManual() {
  const full = pack.rules.turns === 'full';
  const deployment = full
    ? 'Spend command points (CP) on cards and keep giving orders until you choose End turn.'
    : pack.rules.turns === 'reinforce'
      ? 'Spend command points (CP) to deploy. You can then order one ready unit or skip the order. If none are ready, your opponent acts next.'
      : 'Playing one card spends command points (CP) and hands the turn to your opponent.';
  const timing = full
    ? 'Play cards and order ready units in any order. Both sides take one turn per round. The same side starts each round.'
    : 'Two consecutive passes end the round and switch initiative. Playing a card or ordering a unit resets the pass count.';
  dialog(
    'Field manual',
    `<section class="learn"><details open><summary>How to play · ${esc(sceneTitle)}</summary>
 <div class="lessons"><p><b>01 &nbsp; Deploy</b>Select a unit card and a glowing home tile. ${deployment} New pieces are ready next round.</p>
 <p><b>02 &nbsp; Maneuver</b>A ready unit is selected for you. Tap another or use Next unit to compare moves for free. Move to a › tile, attack an ◎ target, use a ★ ability or choose Guard. A target can show more than one symbol. Your first order commits the unit. Spend up to 2 action points (AP), moving and attacking at most once each. ${full ? 'Spend your last AP or choose Finish to continue with another unit.' : 'The opponent acts when you spend your last AP or choose Finish.'}</p>
 <p>${pack.rules.elimination ? `<b>03 &nbsp; Elimination</b>${eliminationCopy(full)} ${eliminationLimit} ${relayRule}` : `<b>03 &nbsp; Hold the line</b>Keep a mobile unit on a gold site at round end for 1 victory point (VP). ${pack.map.tiles.includes('relay') ? 'The star also grants 1 extra CP next round. ' : ''}Reach ${pack.rules.goal} VP or lead after round ${pack.rules.rounds}. Ties draw.`}</p></div></details>
 <details><summary>Advisor, Intel and order planning</summary>
 <p>Open the advisor near your CP to see what you could still spend or defend. At round end, only ${pack.rules.bank} CP can carry over. Keep a little for reactions.</p>
 <p>Threats marks enemy attack routes. Choose Intel for the timing and projected score, or select an attack target and open Forecast to compare damage and possible defenses.</p>
 <p>In Full Command, choose Plan and use the board as usual. Shots assume no defense. Review the list, edit from any step or discard it. Commit pauses at a possible response and drops later orders. End turn is always a separate decision.</p>
 <p>Undo or Ctrl/⌘ Z reverses your last safe order. Combat, a handoff, a new round or a reload locks earlier orders. Refresh discards any uncommitted plan.</p></details>
 <details><summary>Combat, terrain and timing</summary>
 ${pack.rules.balance ? '<p><b>Balance trial</b> ' + trialCopy(pack, !!pack.rules.elimination) + '</p>' : ''}
 <p>${timing} Units have their own AP and can act even at 0 CP. Bank up to 2 unused CP, gain 5 each round plus the relay bonus, then draw 2 up to 7 in hand. No reshuffle. Each side can field 6 pieces, including at most 2 live tokens. ${pack.rules.elimination ? 'Structures and tokens count toward your surviving force.' : 'Structures cannot score. Tokens can.'}</p>
 <p>HP is health. MOV counts orthogonal steps. RNG is orthogonal attack distance. Walls and blocked tiles break sight, even on corners. Other pieces block movement only. Damage equals ATK minus ARM and protection, minimum 1. Cover and Guard each absorb 1. Guard costs 1 AP and lasts one direct hit or until round end. Splash damage bypasses Guard. A unit with Brace can instead spend 1 AP on Brace for the same Guard and +1 range on its next shot this turn. Brace before shooting. If you have only 1 AP, use Guard. Hover an order, focus it with the keyboard or hold it on touch to see its cost and effect. Mark adds 1 to the next hit. Slowed reduces next movement by 1, minimum 1. Disrupted leaves the unit with 1 AP next time. Spread and Homing replace one another and expire after attacking or at round end.</p>
 <p><b>Directional armor (optional)</b> In Game menu choose Directional before starting a match. After a mobile unit acts, choose its facing for free. North points toward row ${pack.map.height}. Direct shots from the front deal 1 less damage, sides and exact diagonals deal 1 more, and rear shots deal 2 more. The minimum is 1. This does not affect splash damage or structures. Resolve a reaction first, then turn the attacker.</p>
 ${pack.presentation ? '<p>Each side can react once per round if a valid defense is available. Inspect a card to check its effect.</p>' : '<p>Reserve 1 CP for Cover Protocol or use an adjacent Bulwark. Each side can react once per round. For example, a Heavy Brute shooting an unarmored operative on open ground deals 3. Cover Protocol cuts it to 1. The slow still lands.</p>'}
 </details>
 <details class="control-help"><summary>Keyboard, touch and gamepad</summary>
 <p><b>Board and touch</b> Tap a miniature to see its orders. Choose Details to read the card. Hover or hold a tile for terrain and target information. Drag to orbit, right drag to pan and scroll or pinch to zoom. Use the grid button for overhead.</p>
 <p><b>Keyboard</b> Use Q or E to cycle ready units, G for the grid, H for the hand and 1–7 to select a card. Use O for orders and I for Details. Move focus with Tab, use arrows on the grid, Enter to select and Esc to return to a unit or close a panel.</p>
 <p><b>Standard gamepad</b> Use the left stick or D-pad to move focus, A to select and B to go back. Bumpers cycle ready units. Left trigger focuses the hand, right trigger the board. X focuses orders and Y opens Details or a practice hint. Menu opens settings and View opens this manual. In menus use up and down to move, left and right to adjust.</p></details>
 <details><summary>Starter decks and versions</summary><p>Command duel v${pack.rules.version} · ${esc(pack.presentation?.title ?? 'Foundations')} ${pack.version}. The opening four include two pieces and at least one mobile unit. ${pack.presentation ? 'Skirmishes use one pack at a time.' : 'Preview designs are untested proposals.'}</p>
 ${Object.entries(pack.decks)
   .map(
     ([k, d]) =>
       `<p><b>${esc(names[k])}</b>${[...new Set(d)].map((id) => esc(cardById(pack.cards, id).name) + ' ×' + d.filter((x) => x === id).length).join(' · ')}</p>`,
   )
   .join('')}</details></section>
 <form id="filter"><input id="search" placeholder="Search name, role or effect" aria-label="Find cards">
 ${Object.entries({
   faction: ['All factions', ...Object.keys(names)],
   type: ['All types', 'unit', 'tactic', 'structure', 'token'],
   cost: ['Any CP', '0', '1', '2', '3', '4', '5'],
   status: ['All cards', 'Playable', 'Preview'],
 })
   .map(
     ([k, arr]) =>
       `<select id="${k}" aria-label="${k}">${arr.map((x, i) => `<option value="${i ? x : ''}">${esc(Object.hasOwn(names, x) ? names[x] : x)}</option>`).join('')}</select>`,
   )
   .join('')}
 </form><div id="results"></div>`,
  );
  const update = () => {
    const value = (k: string) => ($(k) as HTMLInputElement).value;
    const list = manual.filter(
      (c) =>
        [c.name, c.id, c.text, c.role]
          .join(' ')
          .toLowerCase()
          .includes(value('search').trim().toLowerCase()) &&
        ['faction', 'type', 'cost'].every(
          (k) => !value(k) || String(c[k as keyof Entry]) === value(k),
        ) &&
        (!value('status') || value('status') === (c.effect ? 'Playable' : 'Preview')),
    );
    $('results').innerHTML =
      `<small>${list.length} cards</small><div class="catalog">${list.map((c) => `<button data-card="${c.id}" class="${factionClass(c.faction)}"><img src="${faceArt(c)}" loading="lazy" alt=""><small>${c.id} · ${c.effect ? 'Live' : 'Preview'} · ${c.cost ? c.cost + ' CP' : 'Token'}</small><b>${esc(c.name)}</b></button>`).join('')}</div>`;
  };
  $('filter').oninput = update;
  $('filter').onsubmit = (e) => e.preventDefault();
  update();
}
export function inspect(id: string, p?: Piece, active = false) {
  const c = findCard(id),
    sources = manual.filter((d) => d.creates === id);
  dialog(
    'Card details',
    `<div class="read">${cardFace(c, p, active)}
 <p>${esc(c.role)}${sources.length ? ' · Generated by ' + sources.map((s) => esc(s.name)).join(' or ') : ''}${c.creates ? ' · Creates ' + esc(findCard(c.creates).name) : ''}</p>
 <button data-do="manual">${icon('book')} Field manual</button></div>`,
  );
}
export function art(path: string): string {
  return (
    (globalThis as typeof globalThis & { cmdArt?: Record<string, string> }).cmdArt?.[path] ?? path
  );
}
