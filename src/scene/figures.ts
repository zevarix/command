import type { Card, Seat } from '../types';
import { Metal, sides, turn, type Finish, type Point } from './metal';
import { contact, faction } from './terrain';

const carbon = 0x101927,
  steel = 0x516375,
  titanium = 0xb9c9d4;
interface Paint {
  team: Finish;
  shell: number;
  plate: number;
  lens: Finish;
}

function drone(b: Metal, p: Paint, scout: boolean) {
  const y = scout ? 0.402 : 0.496;
  const spread = scout ? 0.17 : 0.24;
  b.drum(steel, [0, 0.159, 0], 0.061, 0.142, 8, 0.03);
  b.drum(p.team, [0, 0.257, 0], 0.02, 0.142, 8);
  b.drum(carbon, [0, y, 0], 0.167, 0.197, 10);
  b.drum(p.plate, [0, y + 0.083, 0], 0.176, 0.099, 10, 0.108);
  b.drum(steel, [0, y + 0.138, 0], 0.096, 0.025);
  b.hoop(p.team, [0, y + 0.152, 0], 0.079, 0.017, 0, turn, 16);
  b.block(p.team, [0, y + 0.007, 0.166], [0.128, 0.05, 0.043], 0.013);
  b.block(p.lens, [0, y + 0.005, 0.191], [0.056, 0.04, 0.016]);
  for (const s of sides) {
    b.bar(steel, [0, y, 0], [s * spread, y, -0.053], 0.089);
    b.drum(carbon, [s * spread, y, -0.04], 0.114, 0.182, 10);
    b.drum(p.shell, [s * spread, y + 0.076, -0.04], 0.134, 0.102, 10, 0.101);
    b.drum(carbon, [s * spread, y + 0.132, -0.04], 0.086, 0.019);
    b.hoop(p.team, [s * spread, y + 0.143, -0.04], 0.074, 0.021, 0, turn, 16);
    b.drum(p.team, [s * spread, y - 0.077, -0.04], 0.111, 0.053, 10, 0.09);
    if (!scout) {
      b.block(steel, [s * 0.12, y - 0.1, 0.14], [0.064, 0.071, 0.201], 0.017);
      b.block(p.lens, [s * 0.12, y - 0.1, 0.242], [0.037, 0.033, 0.014]);
    }
  }
}

function station(b: Metal, p: Paint, port: boolean) {
  b.block(steel, [0, 0.153, 0], [0.567, 0.142, 0.577], 0.081, 0.032);
  b.drum(carbon, [0, 0.23, 0], 0.258, 0.12, 8);
  if (port) {
    b.drum(p.team, [0, 0.341, 0], 0.111, 0.207);
    for (const s of sides) {
      b.block(p.plate, [s * 0.218, 0.38, 0], [0.135, 0.523, 0.284], 0.043, 0.031);
      b.block(carbon, [s * 0.212, 0.631, 0], [0.136, 0.074, 0.24], 0.029);
      b.block(p.team, [s * 0.221, 0.674, 0], [0.067, 0.027, 0.168], 0.023);
      b.block(steel, [s * 0.22, 0.34, 0.14], [0.116, 0.293, 0.044], 0.011);
    }
    b.drum(steel, [0, 0.469, 0], 0.18, 0.062, 8);
    b.hoop(p.lens, [0, 0.501, 0], 0.15, 0.024);
    b.drum(p.plate, [0, 0.563, 0], 0.108, 0.1, 8, 0.07);
  } else {
    b.drum(p.team, [0, 0.386, 0], 0.195, 0.275, 12);
    for (let i = 0; i < 6; i++) {
      b.at([0, 0, 0], [0, (i * turn) / 6, 0], () => {
        b.block(p.plate, [0, 0.369, 0.213], [0.151, 0.322, 0.095], 0.021, 0.019);
        b.block(carbon, [0, 0.396, 0.257], [0.091, 0.202, 0.026]);
      });
    }
    b.drum(steel, [0, 0.545, 0], 0.278, 0.121, 12, 0.224);
    b.drum(carbon, [0, 0.621, 0], 0.184, 0.044);
    b.hoop(p.team, [0, 0.644, 0], 0.161, 0.033);
    b.drum(p.lens, [0, 0.661, 0], 0.091, 0.046, 8, 0.069);
  }
}

function trooper(b: Metal, p: Paint, card: Card) {
  const heavy = card.arm > 0,
    robot = card.faction === 'security';
  const short = card.effect === 'mark' || card.effect === 'repair' || card.type === 'token';
  const y = heavy ? 0.575 : short ? 0.471 : 0.512;
  const width = heavy ? 0.367 : short ? 0.244 : 0.289;
  const shoulder = width * 0.655;
  const helmet = y + (heavy ? 0.228 : 0.192);
  const shoulderSize = heavy ? 0.209 : 0.148;
  const kneeWidth = heavy ? 0.146 : 0.109;

  // Opposing planted feet, forward bent knees and a torso twisted toward the rifle.
  for (const s of sides) {
    const foot: Point = [s * width * 0.431, 0.137, -0.072 * s];
    const knee: Point = [s * width * 0.445, y * 0.55, 0.048 - s * 0.063];
    b.block(carbon, foot, [kneeWidth, 0.095, 0.179], 0.027, 0.016);
    b.bar(steel, foot, knee, kneeWidth * 0.85, kneeWidth, 0.019);
    b.bar(carbon, knee, [s * width * 0.247, y * 0.81, 0], kneeWidth, kneeWidth, 0.02);
    b.block(p.plate, [knee[0], knee[1], knee[2] + 0.047], [kneeWidth, 0.117, 0.089], 0.019, 0.018);
    b.block(p.shell, [knee[0], knee[1] - 0.055, knee[2] + 0.069], [kneeWidth * 0.74, 0.052, 0.035]);
  }
  b.drum(carbon, [0, y - 0.14, 0], width * 0.46, 0.13, 8);
  b.block(steel, [0, y - 0.11, 0], [width, 0.069, 0.203], 0.039);
  b.block(p.shell, [0, y, 0.012], [width, 0.217, 0.204], 0.054, 0.033);
  b.block(p.plate, [0, y + 0.049, 0.072], [width * 0.95, 0.118, 0.165], 0.038, 0.023);
  b.block(carbon, [0, y + 0.035, 0.152], [0.099, 0.092, 0.047], 0.021);
  b.block(p.team, [0, y + 0.035, 0.178], [0.065, 0.048, 0.025], 0.011);
  b.block(carbon, [0, y + 0.012, -0.115], [width * 0.82, 0.222, 0.113], 0.027, 0.014);
  for (const s of sides) {
    b.block(steel, [s * width * 0.29, y + 0.037, -0.171], [0.063, 0.211, 0.071], 0.018, 0.012);
    b.block(p.team, [s * width * 0.29, y + 0.058, -0.207], [0.023, 0.106, 0.013]);
    const outer = s * shoulder;
    const elbow: Point = [outer * 1.16, y - 0.099, 0.074];
    const hand: Point = [outer * 0.81, y - 0.058, s === 1 ? 0.156 : 0.205];
    b.bar(carbon, [outer, y + 0.057, 0], elbow, 0.098);
    b.bar(p.plate, elbow, hand, heavy ? 0.154 : 0.105, 0.116, 0.025);
    b.block(carbon, hand, [0.085, 0.094, 0.08], 0.018);
    b.at([outer, y + 0.062, 0.011], [0.046, -0.16 * s, -0.22 * s], () => {
      b.block(p.plate, [0, 0, 0], [shoulderSize, shoulderSize, shoulderSize * 1.29], 0.041, 0.034);
      b.block(
        p.shell,
        [s * shoulderSize * 0.37, 0.001, 0],
        [0.055, shoulderSize * 0.76, shoulderSize * 1.3],
        0.018,
      );
      b.block(p.team, [0, shoulderSize * 0.51, 0], [0.026, 0.009, shoulderSize * 0.79]);
    });
  }
  b.drum(carbon, [0, helmet - 0.094, 0.022], 0.074, 0.112, 8);
  b.at([0, helmet, 0.046], [-0.11, -0.17, 0.019], () => {
    b.block(carbon, [0, 0, 0], [0.164, 0.155, 0.177], 0.046, 0.021);
    b.block(p.plate, [0, 0.049, -0.013], [0.184, 0.117, 0.19], 0.05, 0.036);
    b.block(p.shell, [0, 0.108, -0.018], [0.056, 0.013, 0.137], 0.014);
    b.block(p.team, [0, 0.003, 0.09], [robot ? 0.082 : 0.131, 0.03, 0.024], 0.009);
    b.block(p.lens, [0, 0.002, 0.105], [0.055, 0.019, 0.009]);
    for (const s of sides)
      b.block(steel, [s * 0.088, -0.019, -0.005], [0.025, 0.072, 0.069], 0.009);
  });

  // Equipment provides the class silhouette even if the model is seen from above.
  if (card.effect === 'link' || card.effect === 'protect') {
    const large = card.effect === 'link';
    b.at([-0.219, y - 0.032, 0.191], [0.08, -0.68, -0.04], () => {
      b.block(
        p.shell,
        [0, 0, 0],
        [large ? 0.356 : 0.237, large ? 0.447 : 0.263, 0.073],
        0.029,
        0.019,
      );
      b.block(p.team, [0, 0, 0.037], [large ? 0.314 : 0.183, large ? 0.404 : 0.209, 0.022], 0.01);
      b.block(steel, [0, 0, 0.051], [large ? 0.246 : 0.112, large ? 0.34 : 0.141, 0.017]);
    });
  }
  if (card.effect === 'repair') {
    b.block(titanium, [0, y + 0.014, -0.21], [0.173, 0.175, 0.091], 0.031, 0.014);
    b.block('#34e488', [0, y + 0.012, -0.26], [0.123, 0.044, 0.011]);
    b.block('#34e488', [0, y + 0.012, -0.26], [0.045, 0.122, 0.012]);
  }
  if (card.effect === 'disrupt') {
    b.bar(steel, [0.14, y - 0.22, 0.14], [0.24, y + 0.255, 0.256], 0.049);
    b.bar(p.lens, [0.23, y + 0.214, 0.247], [0.263, y + 0.342, 0.278], 0.057);
  } else {
    const count = card.effect === 'slow' ? [-1, 1] : [1];
    const length =
      card.effect === 'brace' || card.effect === 'mark' ? 0.493 : heavy ? 0.365 : 0.294;
    for (const s of count) {
      b.at([s * shoulder * 0.92, y - 0.011, 0.136], [-0.12, -0.236 * s, 0], () => {
        const size = heavy ? 0.124 : 0.083;
        b.block(carbon, [0, 0, length * 0.37], [size, size, length], 0.021, 0.012);
        b.block(steel, [0, 0.036, length * 0.35], [size * 0.74, size * 0.47, length * 0.68], 0.015);
        b.block(p.team, [0, 0.059, length * 0.28], [0.021, 0.012, length * 0.397]);
        b.block(steel, [0, 0, length * 0.895], [size * 0.8, size * 0.8, 0.079], 0.013);
        b.block(p.lens, [0, 0, length * 0.895 + 0.041], [size * 0.46, size * 0.46, 0.011]);
      });
    }
  }
  if (card.effect === 'mark' || card.effect === 'brace') {
    b.bar(carbon, [0.094, y + 0.106, -0.166], [0.125, y + 0.338, -0.21], 0.019);
    b.block(p.lens, [0.125, y + 0.338, -0.21], [0.036, 0.033, 0.036]);
  }
}

// A glass flight stand, swept wings and a brass keel distinguish flying
// crews from the ground troops. The silhouette also indicates their role.
function skiff(b: Metal, p: Paint, card: Card) {
  const heavy = card.arm > 0;
  const utility = ['repair', 'protect', 'link'].includes(card.effect);
  const span = heavy ? 0.31 : card.mov >= 3 ? 0.415 : 0.36;
  const y = heavy ? 0.429 : 0.49;
  const brass = 0xbb803b;
  b.drum(brass, [0, 0.158, 0], 0.122, 0.089, 8, 0.077);
  b.drum(p.team, [0, 0.265, 0], 0.038, 0.19, 8);
  b.drum(steel, [0, y - 0.092, 0], 0.094, 0.098, 8, 0.123);
  b.block(carbon, [0, y, 0], [0.172, 0.14, 0.589], 0.074, 0.031);
  b.block(p.plate, [0, y + 0.039, 0.055], [0.207, 0.118, 0.44], 0.087, 0.043);
  b.block(p.team, [0, y + 0.106, 0.063], [0.119, 0.074, 0.207], 0.053, 0.027);
  b.block(p.lens, [0, y + 0.096, 0.183], [0.112, 0.037, 0.042], 0.012);
  b.block(brass, [0, y, 0.29], [0.077, 0.077, 0.133], 0.028);
  for (const s of sides) {
    b.at([0, y, 0.165], [0, s * 0.52, s * 0.16], () => {
      b.block(p.shell, [s * span * 0.54, 0, -0.047], [span, 0.079, 0.219], 0.048, 0.021);
      b.block(p.plate, [s * span * 0.62, 0.041, -0.035], [span * 0.72, 0.039, 0.18], 0.029);
      b.block(p.team, [s * span * 0.88, 0.066, -0.035], [0.039, 0.018, 0.161]);
      b.block(p.lens, [s * span, 0.037, 0.016], [0.043, 0.035, 0.066]);
    });
    b.at([0.093 * s, y + 0.085, -0.19], [0.32, 0, -0.43 * s], () => {
      b.block(p.shell, [0, 0, 0], [0.039, 0.217, 0.16], 0.01);
      b.block(brass, [0, 0.115, 0], [0.043, 0.025, 0.164]);
    });
    b.block(steel, [s * 0.145, y - 0.02, -0.09], [0.116, 0.116, 0.347], 0.045, 0.032);
    b.block(p.team, [s * 0.145, y - 0.02, -0.263], [0.09, 0.079, 0.031], 0.015);
    if (utility || card.effect === 'hover') {
      b.drum(brass, [s * 0.263, y + 0.087, -0.07], 0.102, 0.07, 12);
      b.hoop(p.team, [s * 0.263, y + 0.127, -0.07], 0.076, 0.026, 0, turn, 16);
      b.drum(carbon, [s * 0.263, y + 0.127, -0.07], 0.048, 0.033, 8);
    } else {
      b.bar(steel, [s * 0.2, y, 0], [s * 0.2, y, card.rng >= 3 ? 0.359 : 0.224], 0.048);
    }
  }
}

export function miniature(card: Card, seat: Seat, airborne = false) {
  const b = new Metal();
  const token = card.type === 'token';
  const paint: Paint = {
    team: faction(seat),
    shell: seat === 'A' ? 0x1e588a : 0x853712,
    plate: airborne
      ? seat === 'A'
        ? 0xd4f8ed
        : 0xf6a24d
      : card.faction === 'security'
        ? 0xee8638
        : 0xd2e4eb,
    lens: seat === 'A' ? '#d8fcff' : '#fff0b3',
  };
  const r = token ? 0.288 : 0.351;
  b.drum(carbon, [0, 0.037, 0], r, 0.071, 32);
  b.drum(paint.team, [0, 0.055, 0], r + 0.002, 0.025, 32);
  b.drum(steel, [0, 0.078, 0], r, 0.03, 32, r - 0.024);
  b.drum(0x152539, [0, 0.094, 0], r - 0.036, 0.012, 32);
  b.hoop(paint.team, [0, 0.103, 0], r - 0.039, 0.026);
  for (let i = 0; i < 4; i++) {
    b.hoop(paint.lens, [0, 0.106, 0], r - 0.029, 0.048, (i * turn) / 4 - 0.09, 0.18);
  }
  if (card.type === 'structure') station(b, paint, !!card.art && card.creates === 'T02');
  else if (airborne && !token) skiff(b, paint, card);
  else if (card.effect === 'hover' || (!!card.art && card.id === 'T02')) drone(b, paint, token);
  else trooper(b, paint, card);
  const group = b.build();
  group.add(contact(0.965, 0.965));
  group.rotation.y = (seat === 'A' ? Math.PI : 0) + 0.48;
  return group;
}
