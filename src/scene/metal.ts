import { required } from '../required';
import * as T from 'three';

export type Point = [number, number, number];
// Hex numbers are painted metal. CSS hex strings are self-lit lenses or markings.
export type Finish = number | `#${string}`;
export const turn = Math.PI * 2;
export const sides = [-1, 1] as const;

type Ring = [number, number][];
const up = new T.Vector3(0, 1, 0);

function rectangle(width: number, depth: number, cut: number): Ring {
  const x = width / 2,
    z = depth / 2,
    c = Math.min(cut, x * 0.95, z * 0.95);
  return c > 0
    ? [
        [-x + c, -z],
        [x - c, -z],
        [x, -z + c],
        [x, z - c],
        [x - c, z],
        [-x + c, z],
        [-x, z - c],
        [-x, -z + c],
      ]
    : [
        [-x, -z],
        [x, -z],
        [x, z],
        [-x, z],
      ];
}

function circle(radius: number, steps: number, start = 0, arc = turn): Ring {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const a = start + (i * arc) / steps;
    return [Math.cos(a) * radius, Math.sin(a) * radius];
  });
}

function vertex(ring: T.Vector3[], index: number) {
  return required(ring[index], 'mesh vertex');
}

class Facets {
  readonly position: number[] = [];
  readonly color: number[] = [];
  private readonly palette = new Map<Finish, T.Color>();

  triangle(tint: Finish, a: T.Vector3, b: T.Vector3, c: T.Vector3) {
    let rgb = this.palette.get(tint);
    if (!rgb) {
      rgb = new T.Color(tint);
      this.palette.set(tint, rgb);
    }
    this.position.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
    for (let i = 0; i < 3; i++) this.color.push(rgb.r, rgb.g, rgb.b);
  }

  mesh(lit: boolean) {
    const geo = new T.BufferGeometry();
    geo.setAttribute('position', new T.Float32BufferAttribute(this.position, 3));
    geo.setAttribute('color', new T.Float32BufferAttribute(this.color, 3));
    if (lit) geo.computeVertexNormals();
    const mat = lit
      ? new T.MeshPhongMaterial({ vertexColors: true, specular: 0x24303e, shininess: 26 })
      : new T.MeshBasicMaterial({ vertexColors: true });
    const mesh = new T.Mesh(geo, mat);
    mesh.castShadow = mesh.receiveShadow = lit;
    return mesh;
  }
}

// Emit the facets of each rigid assembly into at most two draw calls. The same
// miniature can then be cloned for duplicate cards without duplicating buffers.
export class Metal {
  private readonly body = new Facets();
  private readonly lights = new Facets();
  private transform = new T.Matrix4();

  private finish(tint: Finish) {
    return typeof tint === 'number' ? this.body : this.lights;
  }

  at(origin: Point, rotation: Point | T.Quaternion, draw: () => void) {
    const previous = this.transform;
    const q =
      rotation instanceof T.Quaternion
        ? rotation
        : new T.Quaternion().setFromEuler(new T.Euler(...rotation, 'YXZ'));
    this.transform = previous
      .clone()
      .multiply(new T.Matrix4().makeRotationFromQuaternion(q).setPosition(...origin));
    draw();
    this.transform = previous;
  }

  private ring([x, y, z]: Point, points: Ring) {
    return points.map(([u, v]) => new T.Vector3(x + u, y, z + v).applyMatrix4(this.transform));
  }

  private bridge(tint: Finish, a: T.Vector3[], b: T.Vector3[], closed = true) {
    const batch = this.finish(tint);
    for (let i = 0; i < a.length - (closed ? 0 : 1); i++) {
      const j = (i + 1) % a.length;
      batch.triangle(tint, vertex(a, i), vertex(b, i), vertex(b, j));
      batch.triangle(tint, vertex(a, i), vertex(b, j), vertex(a, j));
    }
  }

  private solid(tint: Finish, layers: T.Vector3[][]) {
    const batch = this.finish(tint);
    const a = required(layers[0], 'bottom layer'),
      b = required(layers.at(-1), 'top layer');
    for (let i = 2; i < a.length; i++) {
      batch.triangle(tint, vertex(a, 0), vertex(a, i - 1), vertex(a, i));
      batch.triangle(tint, vertex(b, 0), vertex(b, i), vertex(b, i - 1));
    }
    let previous = a;
    for (const layer of layers.slice(1)) {
      this.bridge(tint, previous, layer);
      previous = layer;
    }
  }

  // Dimensions and origins describe the center of the full solid in tile units.
  block(tint: Finish, [x, y, z]: Point, [w, h, d]: Point, cut = 0, bevel = 0) {
    const rim = rectangle(w, d, cut);
    const b = Math.min(bevel, h * 0.47, w * 0.32, d * 0.32);
    const lower = this.ring([x, y - h / 2, z], rim);
    if (!b) {
      this.solid(tint, [lower, this.ring([x, y + h / 2, z], rim)]);
      return;
    }
    const top = rectangle(w - b * 2, d - b * 2, cut * 0.8);
    this.solid(tint, [
      lower,
      this.ring([x, y + h / 2 - b, z], rim),
      this.ring([x, y + h / 2, z], top),
    ]);
  }

  drum(tint: Finish, [x, y, z]: Point, r: number, h: number, steps = 12, top = r) {
    this.solid(tint, [
      this.ring([x, y - h / 2, z], circle(r, steps).slice(0, steps)),
      this.ring([x, y + h / 2, z], circle(top, steps).slice(0, steps)),
    ]);
  }

  hoop(
    tint: Finish,
    center: Point,
    r: number,
    thickness: number,
    start = 0,
    arc = turn,
    steps = 48,
  ) {
    const count = Math.max(2, Math.ceil((steps * arc) / turn));
    this.bridge(
      tint,
      this.ring(center, circle(r, count, start, arc)),
      this.ring(center, circle(r - thickness, count, start, arc)),
      false,
    );
  }

  frame(tint: Finish, center: Point, w: number, d: number, cut: number, thickness: number) {
    this.bridge(
      tint,
      this.ring(center, rectangle(w, d, cut)),
      this.ring(center, rectangle(w - 2 * thickness, d - 2 * thickness, cut * 0.9)),
    );
  }

  bar(tint: Finish, a: Point, b: Point, width: number, depth = width, cut = 0) {
    const start = new T.Vector3(...a),
      end = new T.Vector3(...b);
    const delta = end.clone().sub(start),
      length = delta.length();
    const rot = new T.Quaternion().setFromUnitVectors(up, delta.normalize());
    this.at(start.lerp(end, 0.5).toArray(), rot, () => {
      this.block(tint, [0, 0, 0], [width, length, depth], cut);
    });
  }

  build() {
    const group = new T.Group();
    if (this.body.position.length) group.add(this.body.mesh(true));
    if (this.lights.position.length) group.add(this.lights.mesh(false));
    return group;
  }
}

export function texture(size: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d')!;
  paint(ctx);
  const map = new T.CanvasTexture(canvas);
  map.colorSpace = T.SRGBColorSpace;
  map.anisotropy = 4;
  return map;
}

export function decal(map: T.Texture, width: number, depth = width, additive = false) {
  const mesh = new T.Mesh(
    new T.PlaneGeometry(width, depth),
    new T.MeshBasicMaterial({
      map,
      transparent: true,
      depthWrite: false,
      blending: additive ? T.AdditiveBlending : T.NormalBlending,
    }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
