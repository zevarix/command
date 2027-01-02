import { required } from './required';
import './workshop.css';
import { $, dialog, esc, icon } from './ui';
import { emblem } from './presentation';
import { second } from './second-pack';
import {
  MAX_MANIFEST_BYTES,
  UNIT_EFFECTS,
  TACTIC_EFFECTS,
  assertCustom,
  parseManifest,
  loadManifest,
  type Manifest,
} from './manifest';
import type { Pack, Terrain } from './types';

const draftKey = 'command.workshop.v1';
function checked(raw: string) {
  const m = parseManifest(raw);
  assertCustom(m);
  return m;
}
export function readDraft() {
  try {
    const saved = localStorage.getItem(draftKey);
    if (saved) return checked(saved);
  } catch {
    /* Leave unreadable data intact until an explicit import or save. */
  }
  return undefined;
}
function starter(): Manifest {
  const m = structuredClone(second);
  const suffix = required(crypto.getRandomValues(new Uint32Array(1))[0], 'random seed').toString(
    36,
  );
  m.id = 'custom.sky-' + suffix;
  m.title = 'Sky Patrol';
  return m;
}
function textField(key: string, name: string, value: string, max: number) {
  return `<label>${name}<input data-field="${key}" value="${esc(value)}" maxlength="${max}" autocomplete="off"></label>`;
}
function numberField(key: string, name: string, value: number, min: number, max: number) {
  return `<label>${name}<input data-field="${key}" value="${value}" type="number" required min="${min}" max="${max}"></label>`;
}
function select(key: string, name: string, items: Record<string, string>, value: string) {
  const options = Object.entries(items)
    .map(
      ([k, v]) => `<option value="${esc(k)}" ${value === k ? 'selected' : ''}>${esc(v)}</option>`,
    )
    .join('');
  return `<label>${name}<select data-field="${key}">${options}</select></label>`;
}
const values = (items: readonly string[]) => Object.fromEntries(items.map((i) => [i, i]));
const sizes = values(['4', '5', '6', '7', '8', '9']);
const tools = {
  floor: 'Floor',
  cover: 'Cover',
  wall: 'Wall',
  objective: 'Site',
  relay: 'Relay',
  A: 'A home',
  B: 'B home',
};
const symbols = { floor: '·', cover: '▰', wall: '▥', objective: '◇', relay: '✦', A: 'A', B: 'B' };
type Brush = keyof typeof tools;
const tabs = { map: 'Map & rules', cards: 'Card editor', decks: 'Decks' };
type Tab = keyof typeof tabs;

// Keep unfinished edits in this dialog. Validate on every change and again
// at all three boundaries that persist, export or run the draft.
export function openWorkshop(back: () => void, play: (p: Pack) => void) {
  let raw: string | null = null,
    unreadable = false;
  let m = starter();
  try {
    raw = localStorage.getItem(draftKey);
    if (raw) m = checked(raw);
  } catch {
    unreadable = true;
  }
  let brush: Brush = 'cover',
    tab: Tab = 'map',
    cardId = required(Object.keys(m.cards)[0], 'first card');
  let dirty = !raw || unreadable;
  const crews = () => Object.keys(m.decks);
  const coords = (i: number) =>
    String.fromCharCode(65 + (i % m.map.width)) + (1 + Math.floor(i / m.map.width));
  const home = (i: number) => ['A', 'B'].find((k) => m.map.deployment[k]?.includes(i));
  const tile = (i: number) => {
    const t = required(m.map.tiles[i], 'map tile'),
      base = home(i);
    return `<button data-tile="${i}" class="paint-${t}" aria-label="${coords(i)} · ${tools[t]}${base ? ' · ' + base + ' home' : ''}"><small>${coords(i)}</small>${symbols[t]}${base ? '<b>' + base + '</b>' : ''}</button>`;
  };
  function grid() {
    return m.map.tiles
      .map((_, n) =>
        tile((m.map.height - 1 - Math.floor(n / m.map.width)) * m.map.width + (n % m.map.width)),
      )
      .join('');
  }
  function board() {
    return `<div class="bench-map">
   <div><div class="swatches">${Object.entries(tools)
     .map(
       ([k, name]) =>
         `<button data-brush="${k}" aria-pressed="${k === brush}">${symbols[k as Brush]} ${name}</button>`,
     )
     .join('')}</div>
   <div class="paint-grid" style="--cols:${m.map.width}">${grid()}</div>
   <p>Choose a brush and tap a tile. A and B toggle deployment. Place 1–3 scoring sites, including at most one relay.</p></div>
   <div class="bench-fields">
    ${textField('title', 'Pack title', m.title, 40)}${textField('mapName', 'Map name', m.mapName, 40)}
    <div>${select('width', 'Columns', sizes, String(m.map.width))}${select('height', 'Rows', sizes, String(m.map.height))}</div>
    <p>Resizing resets terrain and home rows.</p>
    <div>${numberField('goal', 'Target VP', m.rules.goal, 3, 10)}${numberField('rounds', 'Rounds', m.rules.rounds, 3, 10)}</div>
    ${crews()
      .map((id, i) =>
        textField('crew.' + id, 'Faction ' + (i + 1), required(m.factions[id], 'faction'), 28),
      )
      .join('')}
    ${select('theme', 'Music', { none: 'Effects only', relay: 'Relay Station' }, m.audio ?? 'none')}
   </div>
  </div>`;
  }
  function card() {
    const c = required(m.cards[cardId], 'edited card'),
      side = c.faction === 'neutral' ? 'neutral' : c.faction === crews()[0] ? 'A' : 'B';
    const mobile = c.type === 'unit' || c.type === 'token',
      created = c.effect === 'cargo' || c.effect === 'generate';
    const effects = mobile ? UNIT_EFFECTS : c.type === 'tactic' ? TACTIC_EFFECTS : ['generate'];
    const tokens = Object.fromEntries(
      Object.values(m.cards)
        .filter((t) => t.type === 'token' && t.faction === c.faction)
        .map((t) => [t.id, t.name]),
    );
    return `<div class="bench-card"><div class="bench-fields">
   ${select('choose', 'Card · ' + Object.keys(m.cards).length + ' / 32', Object.fromEntries(Object.values(m.cards).map((t) => [t.id, t.id + ' · ' + t.name])), c.id)}
   <img src="${emblem(c, side)}" alt="">
   <div><button data-edit="copy">Duplicate</button><button data-edit="delete">Remove</button></div>
   <p>Duplicate a card to create a new ID, then add copies in Decks. Removing a card also removes its copies.</p></div>
   <div class="bench-fields">
    <div>${textField('name', 'Card name', c.name, 28)}${textField('role', 'Role', c.role, 32)}</div>
    <div>${select('faction', 'Faction', m.factions, c.faction)}${select('type', 'Type', values(['unit', 'tactic', 'structure', 'token']), c.type)}</div>
    <div class="bench-stats">${c.type !== 'token' ? numberField('cost', 'CP', c.cost, 1, 5) : ''}${c.type !== 'tactic' ? numberField('hp', 'HP', c.hp, 1, 9) + numberField('arm', 'ARM', c.arm, 0, 2) : ''}
    ${mobile ? numberField('atk', 'ATK', c.atk, 1, 5) + numberField('mov', 'MOV', c.mov, 1, 5) + numberField('rng', 'RNG', c.rng, 1, 5) : ''}</div>
    <div>${select('effect', 'Effect', values(effects), c.effect)}${created ? select('creates', 'Creates', { '': 'Choose a token', ...tokens }, c.creates ?? '') : ''}</div>
    <label>Rules text<textarea rows="3" maxlength="280" data-field="text">${esc(c.text)}</textarea></label>
    ${textField('flavor', 'Flavor text', c.flavor, 100)}
    <p>Effects determine legal targets. Update the rules text when you change an effect.</p>
   </div></div>`;
  }
  function budget(id: string) {
    const deck = required(m.decks[id], 'edited deck');
    return (
      deck.length +
      ' / 24 cards · ' +
      deck.reduce((v, k) => v + required(m.cards[k], 'deck card').cost, 0) +
      ' / 60 CP'
    );
  }
  function decks() {
    return `<p>Each deck needs 4–24 cards, at least one unit and one more unit or structure. Use up to four copies per card.</p>
  <div class="bench-decks">${crews()
    .map(
      (id) => `<div><h3>${esc(m.factions[id])}</h3><strong data-cost="${id}">${budget(id)}</strong>
   ${Object.values(m.cards)
     .filter((c) => c.type !== 'token' && (c.faction === id || c.faction === 'neutral'))
     .map(
       (c) =>
         `<label><span>${esc(c.name)} <small>${c.cost} CP</small></span><input type="number" required data-field="copies.${id}.${c.id}" value="${required(m.decks[id], 'edited deck').filter((k) => k === c.id).length}" min="0" max="4"></label>`,
     )
     .join('')}
   </div>`,
    )
    .join('')}</div>`;
  }
  function message(s: string, error = false) {
    $('bench-status').textContent = s;
    $('bench-status').classList.toggle('invalid', error);
  }
  function validate() {
    try {
      assertCustom(m);
      message(
        unreadable
          ? 'Previous draft unavailable. Export this pack to keep it.'
          : dirty
            ? 'Valid pack · Unsaved edits'
            : 'Saved in this browser',
        unreadable,
      );
      return true;
    } catch (e) {
      message((e as Error).message, true);
      return false;
    }
  }
  function render() {
    dialog(
      'Pack workshop',
      `<section id="bench">
   <div class="bench-nav">${Object.entries(tabs)
     .map(([k, v]) => `<button data-tab="${k}" aria-pressed="${k === tab}">${v}</button>`)
     .join('')}
   <button data-edit="menu">Game menu</button></div>
   <div class="bench-content">${tab === 'map' ? board() : tab === 'cards' ? card() : decks()}</div>
   <footer><small>${esc(m.id)} · v${m.version} · Local skirmish</small><div id="bench-status" role="alert"></div>
    <div><button data-edit="import">Import JSON</button><input type="file" id="bench-file" accept=".json" hidden>
    <button data-edit="export">Export JSON</button><button data-edit="save">${icon('save')} Save draft</button>
    <button class="primary" data-edit="play">Play pack</button></div></footer></section>`,
    );
    validate();
    $('bench').onclick = click;
    $('bench').oninput = edit;
    $('bench-file').onchange = async (e) => {
      const input = e.target as HTMLInputElement,
        file = input.files?.[0];
      input.value = '';
      if (!file) return;
      try {
        if (file.size > MAX_MANIFEST_BYTES) throw Error('pack — File exceeds 256 KiB');
        const next = checked(await file.text());
        if (!input.isConnected) return;
        m = next;
        cardId = required(Object.keys(m.cards)[0], 'first card');
        dirty = true;
        tab = 'map';
        render();
        message('Imported locally · Save draft to replace the saved copy');
      } catch (e) {
        if (input.isConnected) message((e as Error).message, true);
      }
    };
  }
  function removeCopies(id: string, all = false) {
    for (const [f, deck] of Object.entries(m.decks)) {
      const c = required(m.cards[id], 'edited card');
      if (all || c.type === 'token' || (c.faction !== f && c.faction !== 'neutral'))
        m.decks[f] = deck.filter((k) => k !== id);
    }
  }
  function edit(e: Event) {
    const input = e.target as HTMLInputElement;
    const key = input.dataset['field'],
      v = input.value,
      n = Number(v);
    if (!key) return;
    if (key === 'choose') {
      cardId = v;
      render();
      return;
    }
    if (input.type === 'number' && (!v || !input.validity.valid)) {
      message('Enter a whole number from ' + input.min + ' to ' + input.max + '.', true);
      return;
    }
    dirty = true;
    const c = required(m.cards[cardId], 'edited card'),
      map = m.map;
    if (key === 'width' || key === 'height') {
      map[key] = n;
      const { width: w, height: h } = map;
      map.tiles = Array<Terrain>(w * h).fill('floor');
      map.tiles[Math.floor(h / 2) * w + Math.floor(w / 2)] = 'relay';
      map.deployment = {
        A: Array.from({ length: w }, (_, i) => i),
        B: Array.from({ length: w }, (_, i) => w * (h - 1) + i),
      };
      render();
      return;
    }
    if (key === 'goal' || key === 'rounds') m.rules[key] = n;
    else if (key === 'title' || key === 'mapName') m[key] = v;
    else if (key.startsWith('crew.')) m.factions[key.slice('crew.'.length)] = v;
    else if (key === 'theme') {
      if (v === 'relay') m.audio = 'relay';
      else delete m.audio;
    } else if (key.startsWith('copies.')) {
      const [, f, id] = key.split('.');
      if (!f || !id) return;
      const deck = required(m.decks[f], 'edited deck');
      const diff = n - deck.filter((k) => k === id).length;
      if (diff > 0) deck.push(...Array<string>(diff).fill(id));
      else for (let i = diff; i < 0; i++) deck.splice(deck.lastIndexOf(id), 1);
      document.querySelector('[data-cost="' + f + '"]')!.textContent = budget(f);
    } else if (key === 'type' || key === 'effect' || key === 'faction') {
      if (key === 'type') {
        c.type = v as typeof c.type;
        const mobile = v === 'unit' || v === 'token';
        c.effect = mobile ? 'none' : v === 'tactic' ? 'heal' : 'generate';
        c.cost = v === 'token' ? 0 : Math.max(1, c.cost);
        c.hp = v === 'tactic' ? 0 : c.hp === 0 ? 3 : c.hp;
        if (v === 'tactic') c.arm = 0;
        for (const stat of ['atk', 'mov', 'rng'] as const)
          c[stat] = mobile ? Math.max(1, c[stat]) : 0;
      } else if (key === 'effect') c.effect = v as typeof c.effect;
      else c.faction = v;
      delete c.creates;
      removeCopies(c.id);
      render();
      return;
    } else if (
      key === 'creates' ||
      key === 'name' ||
      key === 'role' ||
      key === 'flavor' ||
      key === 'text'
    )
      c[key] = v;
    else if (
      key === 'hp' ||
      key === 'atk' ||
      key === 'mov' ||
      key === 'arm' ||
      key === 'rng' ||
      key === 'cost'
    )
      c[key] = n;
    validate();
  }
  function click(e: MouseEvent) {
    const b = (e.target as HTMLElement).closest('button');
    if (!b) return;
    const { edit, tab: next, brush: tool, tile: index } = b.dataset;
    if (edit === 'menu') return back();
    if (edit === 'import') {
      $('bench-file').click();
      return;
    }
    const bad = $('bench').querySelector<HTMLInputElement>(
      'input[type=number]:invalid,input[type=number]:placeholder-shown',
    );
    if (bad) {
      bad.reportValidity();
      bad.focus();
      return;
    }
    if (next) {
      tab = next as Tab;
      render();
      return;
    }
    if (tool) {
      brush = tool as Brush;
      for (const control of $('bench').querySelectorAll('[data-brush]'))
        control.setAttribute('aria-pressed', String(control === b));
      return;
    }
    if (index !== undefined) {
      const n = Number(index),
        map = m.map;
      if (brush === 'A' || brush === 'B') {
        const old = home(n);
        if (old)
          map.deployment[old] = required(map.deployment[old], 'deployment zone').filter(
            (i) => i !== n,
          );
        if (old !== brush) {
          required(map.deployment[brush], 'deployment zone').push(n);
          if (map.tiles[n] !== 'cover') map.tiles[n] = 'floor';
        }
      } else map.tiles[n] = brush;
      dirty = true;
      b.outerHTML = tile(n);
      validate();
      return;
    }
    if (edit === 'copy' || edit === 'delete') {
      const count = Object.keys(m.cards).length;
      if (edit === 'copy') {
        if (count >= 32) return message('cards — Remove a card before adding another.', true);
        let i = 1;
        while (m.cards['X' + i]) i++;
        const id = 'X' + i;
        m.cards[id] = { ...required(m.cards[cardId], 'edited card'), id, name: 'New card ' + i };
        cardId = id;
      } else {
        if (count <= 1) return message('cards — Keep at least one card.', true);
        removeCopies(cardId, true);
        delete m.cards[cardId];
        cardId = required(Object.keys(m.cards)[0], 'first card');
      }
      dirty = true;
      render();
      return;
    }
    if (!validate()) return;
    try {
      const data = JSON.stringify(m, null, 2);
      const verified = checked(data);
      if (edit === 'save') {
        if (unreadable || localStorage.getItem(draftKey) !== raw)
          throw Error(
            'Draft unavailable or changed in another tab. Export a copy before reopening.',
          );
        localStorage.setItem(draftKey, data);
        raw = data;
        dirty = false;
        validate();
      }
      if (edit === 'export') {
        const a = document.createElement('a');
        a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
        a.download = m.id + '.json';
        a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      }
      if (edit === 'play') play(loadManifest(verified));
    } catch (err) {
      message((err as Error).message, true);
    }
  }
  render();
}
