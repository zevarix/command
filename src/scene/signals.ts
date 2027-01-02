import * as T from 'three';
import type { Action, BoardMap, Observation } from '../types';
import { decal, texture, turn } from './metal';
import { center, cyan, ember } from './terrain';

type Mark =
  | 'now'
  | 'next'
  | 'deploy'
  | 'enemyDeploy'
  | 'move'
  | 'attack'
  | 'assist'
  | 'ready'
  | 'chosen'
  | 'hover'
  | 'blocked';
const colors: Record<Mark, string> = {
  now: '#ff8e84',
  next: '#ddbaff',
  move: '#52eafa',
  deploy: cyan,
  enemyDeploy: ember,
  attack: '#ff604c',
  assist: '#75f1ac',
  ready: '#a5fdf9',
  chosen: '#ffdb77',
  hover: '#f1fbff',
  blocked: '#ff7064',
};

// Marks have distinct silhouettes as well as colors. Keep centers open for
// information carried by the floor, objective rings, or the miniature itself.
function stencil(type: Mark) {
  const map = texture(256, (c) => {
    const color = colors[type],
      focused = type === 'chosen' || type === 'hover';
    c.strokeStyle = c.shadowColor = color;
    c.fillStyle = color;
    const path = new Path2D('M 25 9 H 231 L 247 25 V 231 L 231 247 H 25 L 9 231 V 25 Z');
    if (type === 'now' || type === 'next') {
      // Threat bands are inset from the order stencil. The tell remains
      // readable through camera rotation and alongside a legal move.
      c.globalAlpha = type === 'now' ? 0.14 : 0.09;
      c.fill(path);
      c.globalAlpha = 0.96;
      c.shadowBlur = 5;
      for (let edge = 0; edge < 4; edge++) {
        if (type === 'now') {
          c.lineWidth = 7;
          for (let x = 34; x < 220; x += 21) {
            c.beginPath();
            c.moveTo(x, 40);
            c.lineTo(x + 11, 20);
            c.stroke();
          }
        } else {
          for (let x = 35; x < 227; x += 24) {
            c.beginPath();
            c.arc(x, 29, 6, 0, turn);
            c.fill();
          }
        }
        c.translate(256, 0);
        c.rotate(turn / 4);
      }
      return;
    }
    c.globalAlpha = focused ? 0.09 : type === 'ready' ? 0.05 : 0.19;
    c.fill(path);
    c.globalAlpha = type === 'ready' ? 0.36 : 0.88;
    c.shadowBlur = 14;
    c.lineWidth = focused ? 6 : 4;
    if (type !== 'ready') c.stroke(path);
    c.globalAlpha = 1;
    for (let i = 0; i < 4; i++) {
      c.lineWidth = type === 'chosen' ? 11 : 7;
      c.stroke(new Path2D(type === 'ready' ? 'M 13 44 V 13 H 44' : 'M 9 64 V 25 L 25 9 H 64'));
      c.translate(256, 0);
      c.rotate(turn / 4);
    }
    c.lineWidth = 6;
    if (type === 'attack') {
      for (let i = 0; i < 4; i++) {
        c.stroke(new Path2D('M128 8 V48 M114 19 L128 36 L142 19'));
        c.translate(256, 0);
        c.rotate(turn / 4);
      }
    } else if (type === 'move') {
      c.beginPath();
      c.arc(128, 128, 15, 0, turn);
      c.stroke();
      c.fillRect(123, 123, 10, 10);
    } else if (type === 'deploy' || type === 'enemyDeploy') {
      c.stroke(new Path2D('M 103 128 H 153 M 128 103 V 153'));
    } else if (type === 'blocked') {
      c.lineWidth = 14;
      c.stroke(new Path2D('M 74 74 L 182 182 M 74 182 L 182 74'));
    }
  });
  const mesh = decal(map, 0.955);
  mesh.renderOrder = type === 'hover' ? 4 : type === 'now' || type === 'next' ? 2 : 3;
  return mesh;
}

export function segment(model: T.Mesh, a: T.Vector3, b: T.Vector3, thickness: number) {
  const mesh = model.clone();
  const direction = b.clone().sub(a);
  mesh.position.copy(a).lerp(b, 0.5);
  mesh.scale.set(thickness, direction.length(), thickness);
  mesh.quaternion.setFromUnitVectors(new T.Vector3(0, 1, 0), direction.normalize());
  return mesh;
}

export function stroke(color: string) {
  return new T.Mesh(new T.CylinderGeometry(1, 1, 1, 6), new T.MeshBasicMaterial({ color }));
}

export class Signals {
  readonly group = new T.Group();
  readonly templates = new T.Group();
  private readonly marks = new Map<Mark, T.Mesh>();
  private readonly tracer = stroke('#fff2c5');
  private readonly route = stroke('#9dffff');

  constructor(private readonly map: BoardMap) {
    this.templates.add(this.tracer, this.route);
  }

  private put(cell: number, type: Mark) {
    let stencilMesh = this.marks.get(type);
    if (!stencilMesh) {
      stencilMesh = stencil(type);
      this.marks.set(type, stencilMesh);
      this.templates.add(stencilMesh);
    }
    const mark = stencilMesh.clone();
    const terrain = this.map.tiles[cell];
    const y =
      terrain === 'wall' ? 0.515 : terrain === 'objective' || terrain === 'relay' ? 0.112 : 0.019;
    mark.position.set(...center(this.map, cell, y + (type === 'hover' ? 0.004 : 0)));
    this.group.add(mark);
  }

  private connect(from: number, to: number, aim: boolean) {
    const y = aim ? 0.505 : 0.241;
    const a = new T.Vector3(...center(this.map, from, y));
    const b = new T.Vector3(...center(this.map, to, y));
    const count = Math.ceil(a.distanceTo(b) * (aim ? 6 : 4));
    for (let i = 0; i < count; i++) {
      const start = a.clone().lerp(b, i / count);
      const end = a.clone().lerp(b, (i + 0.65) / count);
      this.group.add(segment(aim ? this.tracer : this.route, start, end, aim ? 0.013 : 0.021));
    }
  }

  draw(
    view: Observation,
    selected: number | null,
    targets: Action[],
    hover: number | null,
    threats?: ReadonlyMap<number, 'now' | 'next'>,
  ) {
    this.group.clear();
    if (threats) for (const [cell, type] of threats) this.put(cell, type);
    const byId = (id?: string) => view.pieces.find((p) => p.id === id)?.cell;
    const cells = new Map<number, Mark>();
    for (const target of targets) {
      if (target.cell === undefined) continue;
      const mark =
        target.kind === 'move'
          ? 'move'
          : target.kind === 'attack'
            ? 'attack'
            : target.kind === 'activate'
              ? 'ready'
              : target.kind === 'deploy'
                ? view.decision === 'A'
                  ? 'deploy'
                  : 'enemyDeploy'
                : 'assist';
      if (cells.get(target.cell) !== 'attack') cells.set(target.cell, mark);
    }
    if (selected !== null) cells.set(selected, 'chosen');
    for (const cell of view.blocked) cells.set(cell, 'blocked');
    if (view.pending) {
      const from = byId(view.pending.attacker),
        to = byId(view.pending.target);
      if (from !== undefined && to !== undefined) {
        cells.set(to, 'attack');
        this.connect(from, to, true);
      }
    }
    for (const [cell, type] of cells) this.put(cell, type);
    if (hover === null) return;
    this.put(hover, 'hover');
    const preview = targets.find((a) => a.cell === hover);
    let origin = byId(preview?.piece) ?? selected;
    if (origin === null) return;
    if (preview?.kind === 'attack') this.connect(origin, hover, true);
    for (const step of preview?.path ?? []) {
      this.connect(origin, step, false);
      origin = step;
    }
  }
}
