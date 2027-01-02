import { required } from '../required';
import * as T from 'three';
import type { BoardMap, Seat } from '../types';
import { Metal, decal, sides, texture, turn, type Finish, type Point } from './metal';

export const cyan = '#42e4ff',
  ember = '#ff8248';
export const faction = (seat: Seat) => (seat === 'A' ? cyan : ember);

export function center(map: BoardMap, cell: number, height = 0): Point {
  return [
    (cell % map.width) - (map.width - 1) / 2,
    height,
    (map.height - 1) / 2 - Math.floor(cell / map.width),
  ];
}

// One brushed-steel die, with the scuffs and machining grooves generated once.
// Rotating the UVs keeps adjacent panels from sharing the same wear pattern.
function deckMap() {
  return texture(512, (c) => {
    let seed = 3927;
    const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
    const base = c.createLinearGradient(0, 5, 470, 512);
    base.addColorStop(0, '#526981');
    base.addColorStop(0.54, '#3c526b');
    base.addColorStop(1, '#30465e');
    c.fillStyle = base;
    c.fillRect(0, 0, 512, 512);
    const grain = c.getImageData(0, 0, 512, 512);
    for (let i = 0; i < grain.data.length; i += 4) {
      const v = (random() - 0.5) * 21;
      for (let j = 0; j < 3; j++)
        grain.data[i + j] = required(grain.data[i + j], 'texture channel') + v;
    }
    c.putImageData(grain, 0, 0);
    for (let i = 0; i < 400; i++) {
      c.fillStyle = random() > 0.5 ? '#c4d7ea12' : '#040d1b12';
      c.fillRect(random() * 512, random() * 512, 12 + random() * 150, 1);
    }
    const line = (stroke: string, width: number, x: number, y: number, ...points: number[]) => {
      c.strokeStyle = stroke;
      c.lineWidth = width;
      c.beginPath();
      c.moveTo(x, y);
      for (let i = 0; i < points.length; i += 2)
        c.lineTo(required(points[i], 'line x'), required(points[i + 1], 'line y'));
      c.stroke();
    };
    const circle = (x: number, y: number, r: number, color: string) => {
      c.fillStyle = color;
      c.beginPath();
      c.arc(x, y, r, 0, turn);
      c.fill();
    };
    for (let i = 0; i < 4; i++) {
      line('#8092a5', 3, 11, 119, 11, 37, 37, 11, 116, 11);
      line('#172c43', 3, 14, 120, 14, 39, 39, 14, 119, 14);
      line('#788ea0', 3, 52, 2, 462, 2);
      line('#152b41', 5, 104, 0, 35, 69, 35, 152, 21, 166, 21, 270);
      line('#8397a6', 3, 109, 0, 40, 69, 40, 152, 26, 166, 26, 270);
      line('#1d3145', 3, 213, 0, 227, 18, 285, 18, 299, 0);
      line('#8da1ad', 2, 226, 21, 286, 21);
      line('#a6b1b8', 4, 242, 9, 270, 9);
      circle(45, 45, 12, '#93a8b5');
      circle(45, 43, 12, '#10233a');
      circle(45, 43, 6, '#697f92');
      line('#1b3147', 2, 42, 46, 48, 40);
      if (i % 2) {
        for (let x = 176; x < 226; x += 10) {
          line('#74899a', 5, x, 473, x + 6, 461);
          line('#192e44', 5, x, 470, x + 6, 458);
        }
      }
      c.translate(512, 0);
      c.rotate(turn / 4);
    }
    line('#10243b80', 6, 111, 35, 153, 35, 165, 48, 335, 48, 380, 92);
    line('#9caab970', 2, 111, 39, 151, 39, 163, 52, 335, 52, 378, 95);
    line('#b8c5d044', 4, 239, 256, 273, 256);
    line('#b8c5d044', 4, 256, 239, 256, 273);
  });
}

function deck(map: BoardMap) {
  const p: number[] = [],
    uv: number[] = [],
    colors: number[] = [];
  const corners = [
    [-0.451, -0.451],
    [0.451, -0.451],
    [0.451, 0.451],
    [-0.451, 0.451],
  ] as const;
  const metal = new Metal();
  const base = new T.Group();
  const w = map.width,
    h = map.height;
  metal.block(0x0b1526, [0, -0.294, 0], [w + 0.16, 0.12, h + 0.16], 0.2, 0.025);
  metal.block(0x526376, [0, -0.239, 0], [w + 0.26, 0.044, h + 0.26], 0.18, 0.018);
  metal.block(0x0d192b, [0, -0.18, 0], [w + 0.22, 0.096, h + 0.22], 0.16);
  metal.block(0x263849, [0, -0.094, 0], [w + 0.32, 0.116, h + 0.32], 0.16, 0.028);
  metal.block(0x081323, [0, -0.054, 0], [w + 0.018, 0.04, h + 0.018], 0.03);
  metal.frame(0xb39463, [0, -0.034, 0], w + 0.239, h + 0.239, 0.134, 0.016);

  for (let face = 0; face < 4; face++) {
    const length = face % 2 ? h : w;
    const z = (face % 2 ? w : h) / 2;
    metal.at([0, 0, 0], [0, (face * turn) / 4, 0], () => {
      for (let i = 0; i < length; i++) {
        const x = i - (length - 1) / 2;
        const glow: Finish = face === 0 ? cyan : face === 2 ? ember : '#728fae';
        metal.block(0x141f30, [x, -0.037, z + 0.068], [0.87, 0.012, 0.06], 0.02);
        metal.block(glow, [x, -0.029, z + 0.068], [0.22, 0.01, 0.021]);
        metal.block(0x18283b, [x, -0.18, z + 0.131], [0.925, 0.17, 0.104], 0.045, 0.017);
        metal.block(0x4a5d6f, [x, -0.141, z + 0.182], [0.72, 0.082, 0.032], 0.012, 0.012);
        metal.block(0x070f1b, [x, -0.147, z + 0.205], [0.54, 0.054, 0.017]);
        metal.block(glow, [x, -0.144, z + 0.216], [0.42, 0.021, 0.011]);
        for (const side of sides) {
          metal.drum(0x7a8992, [x + side * 0.33, -0.027, z + 0.066], 0.023, 0.008, 8);
          metal.block(0x324153, [x + side * 0.39, -0.193, z + 0.18], [0.043, 0.176, 0.064], 0.013);
        }
      }
      metal.block(
        0x53667a,
        [length / 2 - 0.095, -0.027, z + 0.073],
        [0.31, 0.066, 0.175],
        0.055,
        0.022,
      );
      metal.block(0x9e8153, [length / 2 - 0.094, 0.009, z + 0.069], [0.12, 0.01, 0.047], 0.02);
    });
  }

  const homes = new Map<number, Seat>();
  for (const [seat, cells] of Object.entries(map.deployment))
    for (const cell of cells) homes.set(cell, seat);
  map.tiles.forEach((_, cell) => {
    const [x, , z] = center(map, cell);
    metal.block(0x6b8094, [x, -0.033, z], [0.977, 0.058, 0.977], 0.057, 0.017);
    metal.block(0x15283f, [x, -0.007, z], [0.923, 0.011, 0.923], 0.034);
    const rotation = (cell * 13 + Math.floor(cell / w) * 3) % 4;
    const brightness =
      (((cell % w) + Math.floor(cell / w)) % 2 === 0 ? 0.89 : 0.78) +
      Math.sin(x * 32 + z * 7) * 0.047;
    for (const i of [0, 2, 1, 0, 3, 2] as const) {
      const [dx, dz] = corners[i];
      p.push(x + dx, 0, z + dz);
      const [u, v] = required(corners[(i + rotation) % 4], 'tile corner');
      uv.push(u > 0 ? 1 : 0, v > 0 ? 0 : 1);
      colors.push(brightness, brightness, brightness);
    }
    const home = homes.get(cell);
    if (home) {
      const sign = Math.sign(z) || 1;
      metal.at([x, 0.002, z], [0, sign < 0 ? Math.PI : 0, 0], () => {
        metal.block(0x122339, [0, 0.002, 0.41], [0.68, 0.004, 0.076], 0.03);
        metal.block(faction(home), [0, 0.007, 0.41], [0.545, 0.006, 0.029], 0.012);
        for (const side of sides) {
          metal.bar(faction(home), [0, 0.011, 0.29], [side * 0.085, 0.011, 0.339], 0.012);
        }
      });
    }
  });
  const geometry = new T.BufferGeometry();
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3));
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3));
  geometry.computeVertexNormals();
  const plate = new T.Mesh(
    geometry,
    new T.MeshPhongMaterial({
      map: deckMap(),
      vertexColors: true,
      specular: 0x18202c,
      shininess: 16,
    }),
  );
  plate.receiveShadow = true;
  const frame = metal.build();
  frame.traverse((item) => {
    item.castShadow = false;
  });
  base.add(frame, plate);
  return base;
}

export function halo(color: string, size: number, intensity = 1) {
  const map = texture(128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64);
    g.addColorStop(0, '#ffffffff');
    g.addColorStop(0.27, '#ffffff99');
    g.addColorStop(0.6, '#ffffff34');
    g.addColorStop(1, '#ffffff00');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
  });
  const mesh = decal(map, size, size, true);
  mesh.material.color.set(color);
  mesh.material.opacity = intensity;
  return mesh;
}

export function contact(width: number, depth: number, square = false) {
  const map = texture(96, (c) => {
    const pixels = c.createImageData(96, 96);
    for (let y = 0; y < 96; y++)
      for (let x = 0; x < 96; x++) {
        const k = square ? 6 : 2,
          u = (x - 48) / 48,
          v = (y - 48) / 48;
        const t = (u ** k + v ** k) ** (1 / k);
        pixels.data[4 * (96 * y + x) + 3] = 210 * T.MathUtils.smoothstep(1 - t, 0, 0.54);
      }
    c.putImageData(pixels, 0, 0);
  });
  const mesh = decal(map, width, depth);
  mesh.position.y = 0.004;
  mesh.renderOrder = -1;
  return mesh;
}

function bulkhead() {
  const b = new Metal();
  b.block(0x101821, [0, 0.055, 0], [0.924, 0.106, 0.895], 0.112, 0.024);
  b.block(0x546471, [0, 0.089, 0], [0.89, 0.11, 0.86], 0.106, 0.021);
  b.block(0x101924, [0, 0.29, 0], [0.797, 0.39, 0.757], 0.09, 0.039);
  for (const sign of sides) {
    for (const x of [-0.305, 0, 0.305]) {
      b.block(0x3f5163, [x, 0.299, sign * 0.36], [0.158, 0.393, 0.123], 0.025, 0.016);
      b.block(0x142234, [x, 0.31, sign * 0.418], [0.089, 0.26, 0.031], 0.013);
      b.block(0x8c999c, [x, 0.422, sign * 0.439], [0.073, 0.04, 0.018]);
    }
    for (let i = 0; i < 5; i++) {
      b.block(0x3f4b54, [sign * 0.404, 0.18 + i * 0.051, 0], [0.051, 0.019, 0.539]);
    }
    b.block('#f88d44', [0, 0.236, sign * 0.44], [0.043, 0.088, 0.008]);
    b.block(0x263a4b, [sign * 0.384, 0.298, 0], [0.112, 0.4, 0.117], 0.025);
  }
  b.block(0x72808a, [0, 0.472, 0], [0.88, 0.134, 0.841], 0.108, 0.038);
  b.block(0x283646, [0, 0.536, 0], [0.731, 0.052, 0.676], 0.075, 0.014);
  b.block(0x111c2a, [0, 0.56, 0], [0.612, 0.042, 0.562], 0.063);
  for (const sign of sides) {
    b.at([0, 0.591, 0], [0, (sign * turn) / 8, 0], () => {
      b.block(0x495562, [0, 0, 0], [0.66, 0.029, 0.07], 0.022, 0.009);
    });
    b.block(0x405464, [sign * 0.348, 0.554, 0], [0.087, 0.075, 0.64], 0.031, 0.014);
    for (let i = -2; i <= 2; i++)
      b.block(0x172636, [sign * 0.349, 0.594, i * 0.085], [0.06, 0.007, 0.025]);
    b.block(0x16222f, [0, 0.542, sign * 0.362], [0.359, 0.023, 0.065], 0.019);
    for (const offset of [-0.116, 0, 0.116]) {
      b.block('#fd935d', [offset, 0.558, sign * 0.363], [0.083, 0.012, 0.026]);
    }
  }
  b.drum(0x1d2a34, [0, 0.604, 0], 0.107, 0.037, 8);
  b.drum(0x707e81, [0, 0.627, 0], 0.073, 0.014, 8);
  return b.build();
}

function cover() {
  const b = new Metal();
  b.block(0x142737, [0, 0.084, 0], [0.872, 0.16, 0.19], 0.041, 0.027);
  b.block(0x84959d, [0, 0.176, 0], [0.842, 0.109, 0.16], 0.032, 0.013);
  b.block(0x302d2d, [0, 0.23, 0], [0.64, 0.025, 0.122], 0.02);
  for (let i = -3; i <= 3; i++) {
    b.at([i * 0.087, 0.245, 0], [0, -0.5, 0], () => {
      b.block(0xe8b566, [0, 0, 0], [0.045, 0.008, 0.113]);
    });
  }
  for (const sign of sides) {
    b.block(0x495d6e, [sign * 0.35, 0.128, 0], [0.124, 0.256, 0.219], 0.032, 0.026);
    b.block(0x8b9ca7, [sign * 0.35, 0.26, 0], [0.088, 0.014, 0.135], 0.017);
    for (let i = -1; i <= 1; i++) {
      b.block(0x436075, [i * 0.18, 0.097, sign * 0.094], [0.15, 0.139, 0.053], 0.02, 0.017);
      b.block(0xb4c3c2, [i * 0.18, 0.132, sign * 0.122], [0.093, 0.023, 0.009]);
    }
  }
  return b.build();
}

const gold = '#ffc361',
  whiteGold = '#fff1b4';

function projector(relay: boolean) {
  const b = new Metal();
  const r = relay ? 0.447 : 0.414;
  b.drum(0x1f2b35, [0, 0.021, 0], r + 0.02, 0.04, 32);
  b.drum(0x9f7440, [0, 0.05, 0], r, 0.047, 32, r - 0.02);
  b.drum(0x20232c, [0, 0.078, 0], r - 0.026, 0.022, 32);
  b.hoop(gold, [0, 0.091, 0], r - 0.046, 0.012);
  b.hoop(0xa98448, [0, 0.092, 0], r - 0.111, 0.009);
  for (let i = 0; i < 8; i++) {
    b.hoop(
      i % 2 ? gold : whiteGold,
      [0, 0.094, 0],
      r - 0.075,
      0.025,
      (i * turn) / 8 + 0.067,
      turn / 8 - 0.134,
    );
    b.at([0, 0, 0], [0, (i * turn) / 8, 0], () => {
      b.block(0x80613c, [0, 0.091, r - 0.058], [0.04, 0.033, 0.134], 0.012);
      b.block(whiteGold, [0, 0.11, r - 0.056], [0.023, 0.009, 0.066]);
    });
  }
  b.drum(0x87673e, [0, 0.098, 0], 0.202, 0.05, 16, 0.169);
  b.drum(0x3b2f27, [0, 0.135, 0], 0.164, 0.036, 24);
  b.hoop(gold, [0, 0.155, 0], 0.14, 0.027);
  b.drum(whiteGold, [0, 0.159, 0], 0.068, 0.02, 16);
  for (const x of sides)
    for (const z of sides) {
      b.at([x * 0.342, 0.014, z * 0.342], [0, (-x * z * turn) / 8, 0], () => {
        b.block(0x997441, [0, 0, 0], [0.164, 0.027, 0.08], 0.022);
        b.block(gold, [0, 0.017, 0], [0.084, 0.012, 0.024]);
      });
    }
  return b.build();
}

// The hollow marker faces the camera, including in the overhead view. The gold
// annulus remains visible around the occupying miniature after the marker hides.
function diamond(relay: boolean) {
  const marker = new T.Group();
  const b = new Metal();
  const radius = relay ? 0.246 : 0.19;
  b.at(
    [0, 0, 0],
    new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, Math.PI / 4, 'ZXY')),
    () => {
      const side = radius * Math.SQRT2;
      b.frame('#864d16', [0, 0, 0], side + 0.035, side + 0.035, 0, 0.069);
      b.frame(gold, [0, 0.006, 0], side + 0.02, side + 0.02, 0, 0.044);
      b.frame(whiteGold, [0, 0.012, 0], side, side, 0, 0.02);
      if (relay) b.frame(whiteGold, [0, 0.013, 0], side * 0.5, side * 0.5, 0, 0.025);
      else b.block(whiteGold, [0, 0.01, 0], [0.055, 0.02, 0.055]);
    },
  );
  const glow = halo('#ff9a2a', radius * 3.9, 0.54);
  glow.rotation.x = 0;
  marker.add(b.build(), glow);
  return marker;
}

export function arena(map: BoardMap) {
  const group = deck(map);
  const picks: T.Object3D[] = [];
  const beacons = new Map<number, T.Group>();
  const factory = {
    wall: bulkhead,
    cover,
    objective: () => projector(false),
    relay: () => projector(true),
  };
  const models = new Map<string, T.Group>();
  map.tiles.forEach((terrain, cell) => {
    if (terrain === 'floor') return;
    if (!models.has(terrain)) models.set(terrain, factory[terrain]());
    const model = models.get(terrain)!.clone();
    const [x, , z] = center(map, cell);
    model.position.set(x, 0, z);
    model.userData['cell'] = cell;
    group.add(model);
    picks.push(model);
    if (terrain === 'wall') {
      model.scale.y = 0.8;
      model.add(contact(1.26, 1.21, true));
    } else if (terrain === 'cover') {
      model.position.z -= Math.sign(z || 1) * 0.346;
      model.add(contact(1.03, 0.411, true));
    } else {
      const relay = terrain === 'relay';
      const flood = halo('#ff8a27', 1.74, 0.36);
      flood.position.y = 0.115;
      const bloom = halo('#ffad48', 0.855, 0.79);
      bloom.position.y = 0.179;
      const beacon = diamond(relay);
      beacon.position.y = relay ? 0.502 : 0.45;
      beacons.set(cell, beacon);
      model.add(flood, bloom, beacon, contact(1.08, 1.08));
    }
  });
  return { group, picks, beacons };
}
