import { cardById } from './rules/cards';
import { required } from './required';
import { layerFor, projectRail, tileRisk } from './intel-view';
import { pack as displayed } from './presentation';
import { compass } from './facing';
import { Board } from './board';
import { mapOrder } from './map-orders';
import { holdToRead } from './controls';
import type { Pack } from './types';
import { $, pos, statuses, esc, icon } from './ui';
import type { Action, Observation } from './types';

interface Point {
  x: number;
  y: number;
  size: number;
}
export function table(pick: (n: number) => void, pack: Pack) {
  let observer: ResizeObserver | undefined;
  // Keep inert sites out of the visual targets without changing the engine
  // map. Their underlying tile type still controls where tactics are legal.
  const inactive = (terrain: string) => pack.rules.elimination && terrain === 'objective';
  const scene = pack.rules.elimination
    ? {
        ...pack,
        map: {
          ...pack.map,
          tiles: pack.map.tiles.map((t) => (inactive(t) ? ('floor' as const) : t)),
        },
      }
    : pack;
  const controller = new AbortController();
  const host = $('stage'),
    projection = $('projection'),
    tableArea = $('table');
  let layers: ReturnType<typeof layerFor>;
  let points: Point[] = [],
    board: Board | undefined,
    hover: number | null = null,
    view: Observation,
    selected: number | null,
    targets: Action[] = [];
  const tiles = scene.map.tiles.map((terrain, n) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.dataset['cell'] = String(n);
    b.tabIndex = n === Math.floor(pack.map.width / 2) ? 0 : -1;
    b.className = 'tile ' + terrain;
    b.addEventListener('click', () => pick(n));
    b.addEventListener('focus', () => {
      tiles.forEach((c, i) => (c.tabIndex = i === n ? 0 : -1));
      // A previous pan or zoom may have hidden the next keyboard destination.
      const point = points[n];
      if (
        point &&
        (point.x < 0 || point.x > host.clientWidth || point.y < 0 || point.y > host.clientHeight)
      )
        board?.camera('reset');
      over(n);
    });
    b.addEventListener('blur', () => over(null));
    b.addEventListener('keydown', (e) => {
      const dir = (
        {
          ArrowRight: 1,
          ArrowLeft: -1,
          ArrowUp: pack.map.width,
          ArrowDown: -pack.map.width,
        } as Record<string, number>
      )[e.key];
      if (dir) {
        e.preventDefault();
        if (
          Math.abs(dir) !== 1 ||
          Math.floor(n / pack.map.width) === Math.floor((n + dir) / pack.map.width)
        )
          tiles[n + dir]?.focus({ preventScroll: true });
      }
    });
    projection.appendChild(b);
    return b;
  });
  function bearings() {
    // Derive north from projected neighbors, including after orbit and zoom.
    for (const piece of view?.pieces ?? []) {
      if (!piece.facing) continue;
      const n = piece.cell,
        w = pack.map.width;
      const delta = { N: w, E: 1, S: -w, W: -1 }[piece.facing];
      const ahead = n + delta;
      const reverse =
        !points[ahead] || (Math.abs(delta) === 1 && Math.floor(ahead / w) !== Math.floor(n / w));
      const t = points[reverse ? n - delta : ahead],
        o = points[n];
      if (!o || !t) continue;
      const angle = Math.atan2(t.y - o.y, t.x - o.x) + Math.PI / 2 + (reverse ? Math.PI : 0);
      required(tiles[n], 'board tile').style.setProperty('--angle', angle + 'rad');
    }
  }
  function locate(p: Point[]) {
    points = p;
    p.forEach(({ x, y, size }, i) => {
      const b = required(tiles[i], 'board tile');
      b.style.transform = 'translate(' + x + 'px,' + y + 'px) translate(-50%, -50%)';
      b.style.setProperty('--s', size + 'px');
    });
    bearings();
  }
  function over(n: number | null) {
    hover = n;
    if (!view) return;
    board?.update(view, selected, targets, hover, false, layers?.marks);
    const tip = $('tooltip');
    if (n === null || !points[n]) {
      tip.hidden = true;
      return;
    }
    const { x, y, size } = points[n];
    tip.textContent = required(tiles[n], 'board tile').dataset['tip']!;
    tip.hidden = false;
    const pad = tip.offsetWidth / 2 + 5,
      above = host.offsetTop + y - size * 0.65 - tip.offsetHeight;
    tip.style.left = Math.max(pad, Math.min(innerWidth - pad, host.offsetLeft + x)) + 'px';
    const preferred = above > 3 ? above : host.offsetTop + y + size * 0.55;
    tip.style.top =
      Math.max(3, Math.min(preferred, tableArea.clientHeight - tip.offsetHeight - 3)) + 'px';
  }
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      board = new Board(host, scene, pick, over, locate);
    }
  } catch (err) {
    console.warn('Overhead renderer active', err);
  }
  if (!board) {
    host.classList.add('flat');
    for (const [index, tile] of tiles.entries()) {
      holdToRead(tile, () => over(index), controller.signal);
      tile.addEventListener('pointerenter', (e) => {
        if (e.pointerType === 'mouse') over(index);
      });
      tile.addEventListener('pointerleave', (e) => {
        if (e.pointerType === 'mouse') over(null);
      });
    }
    const resize = () => {
      const s =
        Math.min(host.clientWidth / pack.map.width, host.clientHeight / pack.map.height) * 0.96;
      // On short screens, use free horizontal space for the unit ID and HP.
      const col = Math.min((host.clientWidth / pack.map.width) * 0.96, Math.max(s, 48));
      host.style.setProperty('--column', col + 'px');
      locate(
        tiles.map((_, i) => ({
          x: host.clientWidth / 2 + ((i % pack.map.width) - (pack.map.width - 1) / 2) * col,
          y:
            host.clientHeight / 2 +
            ((pack.map.height - 1) / 2 - Math.floor(i / pack.map.width)) * s,
          size: s,
        })),
      );
    };
    observer = new ResizeObserver(resize);
    observer.observe(host);
    resize();
  }
  return {
    has3d: !!board,
    destroy() {
      controller.abort();
      observer?.disconnect();
      board?.destroy();
      projection.replaceChildren();
      host.classList.remove('flat');
      $('tooltip').hidden = true;
    },
    camera(action: Parameters<Board['camera']>[0]) {
      board?.camera(action);
      over(null);
    },
    render(
      v: Observation,
      cell: number | null,
      actions: Action[],
      units: Action[],
      implicit: boolean,
    ) {
      view = v;
      selected = cell;
      targets = [...units, ...actions];
      hover = null;
      $('tooltip').hidden = true;
      // The renderer survives a rules-only rematch. Read the live rules each time.
      layers = layerFor(displayed, v);
      projectRail(displayed, v);
      tiles.forEach((b, n) => {
        const p = v.pieces.find((p) => p.cell === n),
          at = actions.filter((a) => a.cell === n),
          terrain = required(pack.map.tiles[n], 'terrain');
        const labels = new Set(at.map((a) => mapOrder(a, v.pieces)));
        const move = at.find((a) => a.path);
        const start = move && v.pieces.find((p) => p.id === move.piece);
        const route = start && move?.path ? [start.cell, ...move.path].map(pos).join(' › ') : '';
        const symbols = new Set(
          at.map((a) =>
            a.kind === 'attack'
              ? '◎'
              : a.kind === 'move'
                ? '›'
                : a.kind === 'deploy'
                  ? board
                    ? ''
                    : '+'
                  : '★',
          ),
        );
        const badge = [...symbols].join('');
        const ready = units.some((u) => u.cell === n);
        const threat = layers?.marks.get(n);
        if (threat) b.dataset['threat'] = threat;
        else delete b.dataset['threat'];
        b.dataset['ready'] = String(ready);
        b.dataset['legal'] = at[0]?.kind ?? '';
        b.dataset['owner'] = p?.owner ?? '';
        b.classList.toggle('active', n === cell);
        const braced =
          p &&
          v.activation?.piece === p.id &&
          v.activation.braced &&
          !v.activation.attacked &&
          v.activation.ap > 0;
        const shield = p?.guard
          ? `<span aria-hidden="true" class="ward${braced ? ' braced' : ''}">${icon('shield')}${braced ? icon('aim') : ''}</span>`
          : '';
        const facing = p?.facing
          ? `<span aria-hidden="true" class="bearing ${p.owner}">${icon('north')}</span>`
          : '';
        b.dataset['facing'] = p?.facing ?? '';
        const site = inactive(terrain)
          ? 'Inactive site'
          : pack.rules.elimination && terrain === 'relay'
            ? 'Relay · +1 CP next round'
            : terrain;
        const details = [
          pos(n),
          v.blocked.includes(n) ? 'Blocked' : site,
          p && 'Seat ' + p.owner,
          p && cardById(pack.cards, p.card).name,
          p && p.hp + ' HP',
          p && statuses(p),
          p?.guard && '−1 next hit this round',
          braced && 'Braced +1 range',
          p?.facing && 'Facing ' + compass[p.facing],
          ready && (cell === n ? 'Ready selected' : 'Ready'),
          ...labels,
          route,
          tileRisk(layers, n),
        ].filter(Boolean);
        b.setAttribute('aria-label', details.join(' '));
        b.dataset['tip'] = details.join(' · ');
        b.innerHTML =
          (p
            ? `<span class="hp ${p.owner} ${p.ready ? 'ready' : ''}">${ready ? '<b>Ready</b>' : p.ready ? '<b class="diamond">◆</b>' : ''}${p.hp}${p.marked ? '<span> ⊕</span>' : ''}${p.slowed || p.disrupted ? '<span> !</span>' : ''}</span>`
            : '') +
          (!board
            ? `<span>${p ? esc(p.card) : v.blocked.includes(n) ? '×' : { floor: '', cover: '▱', objective: '◇', relay: '✦', wall: '▤' }[inactive(terrain) ? 'floor' : terrain]}</span>`
            : '') +
          shield +
          facing +
          (badge ? `<span aria-hidden="true" class="order-symbol">${badge}</span>` : '');
      });
      bearings();
      board?.update(view, selected, targets, null, implicit, layers?.marks);
      const focused = tiles.findIndex((t) => t === document.activeElement);
      if (focused >= 0) over(focused);
    },
  };
}
