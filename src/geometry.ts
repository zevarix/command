import type { BoardMap, Cell } from './types';

export function inBounds(map: BoardMap, cell: Cell): boolean {
  return Number.isInteger(cell) && cell >= 0 && cell < map.width * map.height;
}

/** Orthogonal neighbors in row-major order, also used to break shortest path ties. */
export function neighbors(map: BoardMap, cell: Cell): Cell[] {
  if (!inBounds(map, cell)) return [];
  const w = map.width;
  const result: Cell[] = [];
  if (cell >= w) result.push(cell - w);
  if (cell % w > 0) result.push(cell - 1);
  if (cell % w < w - 1) result.push(cell + 1);
  if (cell + w < w * map.height) result.push(cell + w);
  return result;
}

export function distance(map: BoardMap, a: Cell, b: Cell): number {
  if (!inBounds(map, a) || !inBounds(map, b)) return Infinity;
  const w = map.width;
  return Math.abs((a % w) - (b % w)) + Math.abs(Math.floor(a / w) - Math.floor(b / w));
}

export function objectives(map: BoardMap): Cell[] {
  const cells: Cell[] = [];
  map.tiles.forEach((t, cell) => {
    if (t === 'objective' || t === 'relay') cells.push(cell);
  });
  return cells;
}

/**
 * Supercover line from tile center to tile center. Compare the next vertical and
 * horizontal crossing times as integers. At a corner, both side cells matter.
 * Only walls and temporary terrain obstruct sight, never intervening units.
 */
export function visible(map: BoardMap, blocked: readonly Cell[], from: Cell, to: Cell): boolean {
  const opaque = (tile: Cell) => map.tiles[tile] === 'wall' || blocked.includes(tile);
  if (!inBounds(map, from) || !inBounds(map, to) || opaque(from)) return false;
  const w = map.width;
  const dx = (to % w) - (from % w);
  const dy = Math.floor(to / w) - Math.floor(from / w);
  const stepX = Math.sign(dx),
    stepY = Math.sign(dy) * w;
  let cursor = from,
    x = 0,
    y = 0;
  while (cursor !== to) {
    const tx = (2 * x + 1) * Math.abs(dy);
    const ty = (2 * y + 1) * Math.abs(dx);
    if (tx === ty && (opaque(cursor + stepX) || opaque(cursor + stepY))) return false;
    if (tx <= ty) {
      cursor += stepX;
      x++;
    }
    if (ty <= tx) {
      cursor += stepY;
      y++;
    }
    if (opaque(cursor)) return false;
  }
  return true;
}

/**
 * Shortest legal paths keyed by destination. Include occupied cells in blocked.
 * Paths omit the origin. Hover can pay for one extra step by entering cover.
 * Keep discounted and ordinary arrivals distinct so a valid longer route through
 * cover remains available even when an ordinary route reached the same cell.
 */
export function paths(
  map: BoardMap,
  blocked: readonly Cell[],
  from: Cell,
  budget: number,
  hover = false,
): Map<Cell, Cell[]> {
  const result = new Map<Cell, Cell[]>();
  if (!inBounds(map, from) || map.tiles[from] === 'wall' || budget < 0) return result;
  const obstacles = new Set(blocked);
  obstacles.add(from);
  const queue = [{ cell: from, path: [] as Cell[], discounted: false }];
  const seen = new Set<Cell>();
  const discountedSeen = new Set<Cell>();
  for (const { cell, path, discounted } of queue) {
    for (const next of neighbors(map, cell)) {
      if (obstacles.has(next) || map.tiles[next] === 'wall') continue;
      const free = discounted || (hover && map.tiles[next] === 'cover');
      const visited = free ? discountedSeen : seen;
      if (path.length + 1 > budget + Number(free) || visited.has(next)) continue;
      visited.add(next);
      const route = [...path, next];
      if (!result.has(next)) result.set(next, route);
      queue.push({ cell: next, path: route, discounted: free });
    }
  }
  return result;
}
