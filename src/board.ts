import { required } from './required';
import { cardById } from './rules/cards';
import * as T from 'three';
import type { Action, Observation, Pack, Piece } from './types';
import { paths } from './geometry';
import { miniature } from './scene/figures';
import { Rig, type CameraAction, type Projection } from './scene/rig';
import { Signals, segment, stroke } from './scene/signals';
import { arena, center, halo } from './scene/terrain';

function isMesh(object: T.Object3D): object is T.Mesh {
  return object instanceof T.Mesh;
}

type Transition = (time: number) => void;
const ease = (t: number) => t * t * (3 - 2 * t);

// All interpolation is cosmetic. No rule, timer, or turn ever waits for a frame.
export class Board {
  private readonly scene = new T.Scene();
  private readonly renderer: T.WebGLRenderer;
  private readonly rig: Rig;
  private readonly ground: ReturnType<typeof arena>;
  private readonly indicators: Signals;
  private readonly pickable: T.Object3D[] = [];
  private readonly actors = new Map<string, T.Group>();
  private readonly models = new Map<string, T.Group>();
  private readonly effects = new T.Group();
  private readonly hit = halo('#ff7b3a', 1.31);
  private readonly repair = halo('#55efb2', 1.16);
  private readonly beam = stroke('#ffdaa0');
  private readonly motion = matchMedia('(prefers-reduced-motion: reduce)');
  private animations: Transition[] = [];
  private view?: Observation;
  private since = 0;
  private frame = 0;

  constructor(
    host: HTMLElement,
    private readonly pack: Pack,
    onPick: (cell: number) => void,
    onHover: (cell: number | null) => void,
    onProject: (points: Projection[]) => void,
  ) {
    this.renderer = new T.WebGLRenderer({ alpha: true, antialias: true });
    this.renderer.setClearColor(0x000000, 0);
    const canvas = this.renderer.domElement;
    canvas.className = 'board-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    Object.assign(canvas.style, {
      width: '100%',
      height: '100%',
      display: 'block',
      touchAction: 'none',
      cursor: 'grab',
    });
    this.ground = arena(pack.map);
    this.indicators = new Signals(pack.map);
    this.scene.add(this.ground.group, this.indicators.group, this.effects);
    this.light();
    this.rig = new Rig(
      this.renderer,
      host,
      pack.map,
      this.pickable,
      onPick,
      onHover,
      onProject,
      (camera) => {
        for (const marker of this.ground.beacons.values())
          marker.quaternion.copy(camera.quaternion);
        this.invalidate();
      },
    );
    this.indexObjects();
    canvas.addEventListener('webglcontextrestored', this.redrawScene);
    host.append(canvas);
    this.redrawScene();
  }

  private light() {
    const size = Math.max(this.pack.map.width, this.pack.map.height);
    const dome = new T.HemisphereLight(0xd9edff, 0x706563, 1.25);
    const key = new T.DirectionalLight(0xfff2dc, 2.08);
    key.position.set(-size * 0.61, size, size * 0.37);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    const radius = size * 0.79 + 0.5;
    Object.assign(key.shadow.camera, {
      left: -radius,
      right: radius,
      bottom: -radius,
      top: radius,
      near: 0.1,
      far: size * 3,
    });
    key.shadow.camera.updateProjectionMatrix();
    key.shadow.bias = -0.00033;
    key.shadow.normalBias = 0.008;
    key.shadow.radius = 2;
    const rim = new T.DirectionalLight(0x84c9ff, 1.58);
    rim.position.set(2, 3, -6);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = T.PCFShadowMap;
    this.renderer.shadowMap.autoUpdate = false;
    this.scene.add(dome, key, rim);
  }

  camera(action: CameraAction) {
    this.rig.control(action);
  }

  update(
    view: Observation,
    selected: number | null,
    targets: Action[],
    hover: number | null,
    implicit = false,
    threats?: ReadonlyMap<number, 'now' | 'next'>,
  ) {
    if (view !== this.view) {
      if (view.revision !== this.view?.revision || this.changedPieces(view)) {
        this.synchronize(view, implicit);
      }
      this.view = view;
    }
    this.indicators.draw(view, selected, targets, hover, threats);
    this.invalidate();
  }

  private changedPieces(next: Observation) {
    const previous = this.view?.pieces ?? [];
    return (
      previous.length !== next.pieces.length ||
      previous.some((p, i) => {
        const q = next.pieces[i];
        return (
          q?.id !== p.id ||
          q.card !== p.card ||
          q.owner !== p.owner ||
          q.cell !== p.cell ||
          q.hp !== p.hp ||
          q.facing !== p.facing
        );
      })
    );
  }

  private position(cell: number) {
    const tile = this.pack.map.tiles[cell];
    const y = tile === 'relay' || tile === 'objective' ? 0.104 : 0.008;
    return new T.Vector3(...center(this.pack.map, cell, y));
  }

  private model(p: Piece) {
    const key = p.owner + '-' + p.card;
    let template = this.models.get(key);
    if (!template) {
      template = miniature(cardById(this.pack.cards, p.card), p.owner, !!this.pack.presentation);
      template.userData['model'] = key;
      this.models.set(key, template);
    }
    const group = template.clone();
    this.actors.set(p.id, group);
    this.scene.add(group);
    return group;
  }

  private synchronize(view: Observation, implicit: boolean) {
    const old = this.view;
    const animate =
      !this.motion.matches && old && old.revision + (implicit ? 2 : 1) === view.revision;
    this.animations = [];
    this.effects.clear();
    for (const [id, actor] of this.actors) {
      const p = view.pieces.find((piece) => piece.id === id);
      if (!p || actor.userData['model'] !== p.owner + '-' + p.card) {
        this.actors.delete(id);
        this.scene.remove(actor);
      }
    }
    for (const [cell, marker] of this.ground.beacons) {
      marker.visible = !view.pieces.some((p) => p.cell === cell);
    }
    for (const p of view.pieces) {
      const actor = this.actors.get(p.id) ?? this.model(p);
      const dest = this.position(p.cell);
      actor.position.copy(dest);
      actor.scale.setScalar(1);
      actor.userData['cell'] = p.cell;
      actor.rotation.y = p.facing
        ? { N: Math.PI, E: Math.PI / 2, S: 0, W: -Math.PI / 2 }[p.facing]
        : (p.owner === 'A' ? Math.PI : 0) + 0.48;
      if (!animate) continue;
      const prev = old.pieces.find((q) => q.id === p.id);
      if (!prev) {
        this.animations.push((t) => {
          actor.scale.setScalar(0.38 + ease(t) * 0.62);
          actor.position.y = dest.y + 0.71 * (1 - t) ** 3;
        });
      } else if (prev.cell !== p.cell) {
        const action = old.legal.find(
          (a) => a.kind === 'move' && a.piece === p.id && a.cell === p.cell,
        );
        // Spectators do not receive the other seat's legal choices. Reconstruct
        // the public route from the same geometry used for movement enumeration.
        const card = cardById(this.pack.cards, p.card);
        const steps =
          action?.path ??
          paths(
            this.pack.map,
            [...old.blocked, ...old.pieces.map((q) => q.cell)],
            prev.cell,
            card.mov,
            card.effect === 'hover',
          ).get(p.cell);
        if (!steps?.length) continue;
        const path = [prev.cell, ...steps].map((cell) => this.position(cell));
        this.animations.push((t) => {
          const at = ease(t) * (path.length - 1);
          const i = Math.min(Math.floor(at), path.length - 2);
          actor.position.lerpVectors(
            required(path[i], 'movement origin'),
            required(path[i + 1], 'movement destination'),
            at - i,
          );
          actor.position.y += 0.17 * Math.sin(t * Math.PI);
        });
      }
    }
    if (animate) {
      for (const prev of old.pieces) {
        const hp = view.pieces.find((p) => p.id === prev.id)?.hp ?? 0;
        if (prev.hp !== hp) this.impact(prev, hp < prev.hp, old);
      }
    }
    this.indexObjects();
    this.since = performance.now();
    this.redrawScene();
  }

  private impact(piece: Piece, damage: boolean, previous: Observation) {
    const destination = this.position(piece.cell);
    destination.y += 0.389;
    const burst = (damage ? this.hit : this.repair).clone();
    burst.position.copy(destination);
    burst.renderOrder = 5;
    this.effects.add(burst);
    const source = previous.pending?.attacker ?? previous.activation?.piece;
    const attacker = previous.pieces.find((p) => p.id === source);
    const bolt =
      damage && attacker
        ? segment(
            this.beam,
            new T.Vector3(...center(this.pack.map, attacker.cell, 0.51)),
            destination,
            0.024,
          )
        : null;
    if (bolt) this.effects.add(bolt);
    const actor = this.actors.get(piece.id);
    const origin = actor?.position.x ?? 0;
    this.animations.push((t) => {
      if (bolt) bolt.visible = t < 0.46;
      burst.quaternion.copy(this.rig.camera.quaternion);
      burst.scale.setScalar(Math.sin(t * Math.PI) * 1.14);
      if (damage && actor) actor.position.x = origin + 0.068 * Math.sin(t * Math.PI * 4) * (1 - t);
    });
  }

  // Picking follows visible solid faces, not the larger transparent contact
  // shadows, glow planes or UI labels. The floor is picked analytically.
  private indexObjects() {
    this.pickable.length = 0;
    for (const model of [...this.ground.picks, ...this.actors.values()]) {
      model.traverseVisible((child) => {
        if (isMesh(child) && (Array.isArray(child.material) || !child.material.transparent)) {
          const cell: unknown = model.userData['cell'];
          child.userData['cell'] = cell;
          this.pickable.push(child);
        }
      });
    }
    this.scene.updateMatrixWorld();
  }

  private redrawScene = () => {
    this.renderer.shadowMap.needsUpdate = true;
    this.invalidate();
  };

  // A settled battlefield incurs no animation loop or background GPU work.
  private invalidate() {
    if (!this.frame) this.frame = requestAnimationFrame(this.paint);
  }

  private paint = (time: number) => {
    this.frame = 0;
    if (this.animations.length) {
      const t = this.motion.matches ? 1 : T.MathUtils.clamp((time - this.since) / 327, 0, 1);
      for (const animate of this.animations) animate(t);
      this.renderer.shadowMap.needsUpdate = true;
      if (t < 1) this.invalidate();
      else {
        this.effects.clear();
        this.animations = [];
      }
    }
    this.renderer.render(this.scene, this.rig.camera);
  };

  destroy() {
    cancelAnimationFrame(this.frame);
    this.rig.destroy();
    const buffers = new Set<T.BufferGeometry>();
    const materials = new Set<T.Material>();
    for (const root of [
      this.scene,
      this.indicators.templates,
      ...this.models.values(),
      this.hit,
      this.repair,
      this.beam,
    ]) {
      root.traverse((object) => {
        if (isMesh(object)) {
          buffers.add(object.geometry);
          if (Array.isArray(object.material)) {
            for (const material of object.material) materials.add(material);
          } else materials.add(object.material);
        } else if (object instanceof T.DirectionalLight) object.shadow.dispose();
      });
    }
    for (const geometry of buffers) geometry.dispose();
    for (const material of materials) {
      if ('map' in material && material.map instanceof T.Texture) material.map.dispose();
      material.dispose();
    }
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.redrawScene);
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
