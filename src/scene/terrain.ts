import { required } from '../required'
import * as T from 'three'
import type { BoardMap, Seat } from '../types'
import { Metal, decal, sides, texture, turn, type Finish, type Point } from './metal'

export const cyan = '#42e4ff', ember = '#ff8248'
export const faction = (seat: Seat) => seat === 'A' ? cyan : ember

export function center(map: BoardMap, cell: number, height = 0): Point {
  return [cell % map.width - (map.width - 1) / 2, height, (map.height - 1) / 2 - Math.floor(cell / map.width)]
}

// One brushed-steel die, with the scuffs and machining grooves generated once.
// Rotating the UVs keeps adjacent panels from sharing the same wear pattern.
function deckMap() {
  return texture(512, c => {
    let seed = 3927
    const random = () => ((seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296)
    const base = c.createLinearGradient(0, 5, 470, 512)
    base.addColorStop(0, '#526981')
    base.addColorStop(.54, '#3c526b')
    base.addColorStop(1, '#30465e')
    c.fillStyle = base
    c.fillRect(0, 0, 512, 512)
    const grain = c.getImageData(0, 0, 512, 512)
    for (let i = 0; i < grain.data.length; i += 4) {
      const v = (random() - .5) * 21
      for (let j = 0; j < 3; j++) grain.data[i + j] = required(grain.data[i + j], 'texture channel') + v
    }
    c.putImageData(grain, 0, 0)
    for (let i = 0; i < 400; i++) {
      c.fillStyle = random() > .5 ? '#c4d7ea12' : '#040d1b12'
      c.fillRect(random() * 512, random() * 512, 12 + random() * 150, 1)
    }
    const line = (stroke: string, width: number, x: number, y: number, ...points: number[]) => {
      c.strokeStyle = stroke
      c.lineWidth = width
      c.beginPath()
      c.moveTo(x,y)
      for (let i = 0; i < points.length; i += 2) c.lineTo(required(points[i], 'line x'), required(points[i + 1], 'line y'))
      c.stroke()
    }
    const circle = (x: number, y: number, r: number, color: string) => {
      c.fillStyle = color
      c.beginPath()
      c.arc(x, y, r, 0, turn)
      c.fill()
    }
    for (let i = 0; i < 4; i++) {
      line('#8092a5', 3, 11, 119, 11, 37, 37, 11, 116, 11)
      line('#172c43', 3, 14, 120, 14, 39, 39, 14, 119, 14)
      line('#788ea0', 3, 52, 2, 462, 2)
      line('#152b41', 5, 104, 0, 35, 69, 35, 152, 21, 166, 21, 270)
      line('#8397a6', 3, 109, 0, 40, 69, 40, 152, 26, 166, 26, 270)
      line('#1d3145', 3, 213, 0, 227, 18, 285, 18, 299, 0)
      line('#8da1ad', 2, 226, 21, 286, 21)
      line('#a6b1b8', 4, 242, 9, 270, 9)
      circle(45, 45, 12, '#93a8b5')
      circle(45, 43, 12, '#10233a')
      circle(45, 43, 6, '#697f92')
      line('#1b3147', 2, 42, 46, 48, 40)
      if (i % 2) {
        for (let x = 176; x < 226; x += 10) {
          line('#74899a', 5, x, 473, x + 6, 461)
          line('#192e44', 5, x, 470, x + 6, 458)
        }
      }
      c.translate(512, 0)
      c.rotate(turn / 4)
    }
    line('#10243b80', 6, 111, 35, 153, 35, 165, 48, 335, 48, 380, 92)
    line('#9caab970', 2, 111, 39, 151, 39, 163, 52, 335, 52, 378, 95)
    line('#b8c5d044', 4, 239, 256, 273, 256)
    line('#b8c5d044', 4, 256, 239, 256, 273)
  })
}

function deck(map: BoardMap) {
  const p: number[] = [], uv: number[] = [], colors: number[] = []
  const corners = [[-.451, -.451], [.451, -.451], [.451, .451], [-.451, .451]] as const
  const metal = new Metal()
  const base = new T.Group()
  const w = map.width, h = map.height
  metal.block(0x0b1526, [0, -.294, 0], [w + .16, .12, h + .16], .2, .025)
  metal.block(0x526376, [0, -.239, 0], [w + .26, .044, h + .26], .18, .018)
  metal.block(0x0d192b, [0, -.18, 0], [w + .22, .096, h + .22], .16)
  metal.block(0x263849, [0, -.094, 0], [w + .32, .116, h + .32], .16, .028)
  metal.block(0x081323, [0, -.054, 0], [w + .018, .04, h + .018], .03)
  metal.frame(0xb39463, [0, -.034, 0], w + .239, h + .239, .134, .016)

  for (let face = 0; face < 4; face++) {
    const length = face % 2 ? h : w
    const z = (face % 2 ? w : h) / 2
    metal.at([0, 0, 0], [0, face * turn / 4, 0], () => {
      for (let i = 0; i < length; i++) {
        const x = i - (length - 1) / 2
        const glow: Finish = face === 0 ? cyan : face === 2 ? ember : '#728fae'
        metal.block(0x141f30, [x, -.037, z + .068], [.87, .012, .06], .02)
        metal.block(glow, [x, -.029, z + .068], [.22, .01, .021])
        metal.block(0x18283b, [x, -.18, z + .131], [.925, .17, .104], .045, .017)
        metal.block(0x4a5d6f, [x, -.141, z + .182], [.72, .082, .032], .012, .012)
        metal.block(0x070f1b, [x, -.147, z + .205], [.54, .054, .017])
        metal.block(glow, [x, -.144, z + .216], [.42, .021, .011])
        for (const side of sides) {
          metal.drum(0x7a8992, [x + side * .33, -.027, z + .066], .023, .008, 8)
          metal.block(0x324153, [x + side * .39, -.193, z + .18], [.043, .176, .064], .013)
        }
      }
      metal.block(0x53667a, [length / 2 - .095, -.027, z + .073], [.31, .066, .175], .055, .022)
      metal.block(0x9e8153, [length / 2 - .094, .009, z + .069], [.12, .01, .047], .02)
    })
  }

  const homes = new Map<number, Seat>()
  for (const [seat, cells] of Object.entries(map.deployment)) for (const cell of cells) homes.set(cell, seat)
  map.tiles.forEach((_, cell) => {
    const [x, , z] = center(map, cell)
    metal.block(0x6b8094, [x, -.033, z], [.977, .058, .977], .057, .017)
    metal.block(0x15283f, [x, -.007, z], [.923, .011, .923], .034)
    const rotation = (cell * 13 + Math.floor(cell / w) * 3) % 4
    const brightness = ((cell % w + Math.floor(cell / w)) % 2 === 0 ? .89 : .78)
      + Math.sin(x * 32 + z * 7) * .047
    for (const i of [0, 2, 1, 0, 3, 2] as const) {
      const [dx, dz] = corners[i]
      p.push(x + dx, 0, z + dz)
      const [u, v] = required(corners[(i + rotation) % 4], 'tile corner')
      uv.push(u > 0 ? 1 : 0, v > 0 ? 0 : 1)
      colors.push(brightness, brightness, brightness)
    }
    const home = homes.get(cell)
    if (home) {
      const sign = Math.sign(z) || 1
      metal.at([x, .002, z], [0, sign < 0 ? Math.PI : 0, 0], () => {
        metal.block(0x122339, [0, .002, .41], [.68, .004, .076], .03)
        metal.block(faction(home), [0, .007, .41], [.545, .006, .029], .012)
        for (const side of sides) {
          metal.bar(faction(home), [0, .011, .29], [side * .085, .011, .339], .012)
        }
      })
    }
  })
  const geometry = new T.BufferGeometry()
  geometry.setAttribute('position', new T.Float32BufferAttribute(p, 3))
  geometry.setAttribute('uv', new T.Float32BufferAttribute(uv, 2))
  geometry.setAttribute('color', new T.Float32BufferAttribute(colors, 3))
  geometry.computeVertexNormals()
  const plate = new T.Mesh(geometry, new T.MeshPhongMaterial({
    map: deckMap(), vertexColors: true, specular: 0x18202c, shininess: 16,
  }))
  plate.receiveShadow = true
  const frame = metal.build()
  frame.traverse(item => { item.castShadow = false })
  base.add(frame, plate)
  return base
}

export function halo(color: string, size: number, intensity = 1) {
  const map = texture(128, ctx => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, '#ffffffff')
    g.addColorStop(.27, '#ffffff99')
    g.addColorStop(.6, '#ffffff34')
    g.addColorStop(1, '#ffffff00')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  })
  const mesh = decal(map, size, size, true)
  mesh.material.color.set(color)
  mesh.material.opacity = intensity
  return mesh
}

export function contact(width: number, depth: number, square = false) {
  const map = texture(96, c => {
    const pixels = c.createImageData(96, 96)
    for (let y = 0; y < 96; y++) for (let x = 0; x < 96; x++) {
      const k = square ? 6 : 2, u = (x - 48) / 48, v = (y - 48) / 48
      const t = (u ** k + v ** k) ** (1 / k)
      pixels.data[4 * (96 * y + x) + 3] = 210 * T.MathUtils.smoothstep(1 - t, 0, .54)
    }
    c.putImageData(pixels, 0, 0)
  })
  const mesh = decal(map, width, depth)
  mesh.position.y = .004
  mesh.renderOrder = -1
  return mesh
}

function bulkhead() {
  const b = new Metal()
  b.block(0x101821, [0, .055, 0], [.924, .106, .895], .112, .024)
  b.block(0x546471, [0, .089, 0], [.89, .11, .86], .106, .021)
  b.block(0x101924, [0, .29, 0], [.797, .39, .757], .09, .039)
  for (const sign of sides) {
    for (const x of [-.305, 0, .305]) {
      b.block(0x3f5163, [x, .299, sign * .36], [.158, .393, .123], .025, .016)
      b.block(0x142234, [x, .31, sign * .418], [.089, .26, .031], .013)
      b.block(0x8c999c, [x, .422, sign * .439], [.073, .04, .018])
    }
    for (let i = 0; i < 5; i++) {
      b.block(0x3f4b54, [sign * .404, .18 + i * .051, 0], [.051, .019, .539])
    }
    b.block('#f88d44', [0, .236, sign * .44], [.043, .088, .008])
    b.block(0x263a4b, [sign * .384, .298, 0], [.112, .4, .117], .025)
  }
  b.block(0x72808a, [0, .472, 0], [.88, .134, .841], .108, .038)
  b.block(0x283646, [0, .536, 0], [.731, .052, .676], .075, .014)
  b.block(0x111c2a, [0, .56, 0], [.612, .042, .562], .063)
  for (const sign of sides) {
    b.at([0, .591, 0], [0, sign * turn / 8, 0], () => {
      b.block(0x495562, [0, 0, 0], [.66, .029, .07], .022, .009)
    })
    b.block(0x405464, [sign * .348, .554, 0], [.087, .075, .64], .031, .014)
    for (let i = -2; i <= 2; i++) b.block(0x172636, [sign * .349, .594, i * .085], [.06, .007, .025])
    b.block(0x16222f, [0, .542, sign * .362], [.359, .023, .065], .019)
    for (const offset of [-.116, 0, .116]) {
      b.block('#fd935d', [offset, .558, sign * .363], [.083, .012, .026])
    }
  }
  b.drum(0x1d2a34, [0, .604, 0], .107, .037, 8)
  b.drum(0x707e81, [0, .627, 0], .073, .014, 8)
  return b.build()
}

function cover() {
  const b = new Metal()
  b.block(0x142737, [0, .084, 0], [.872, .16, .19], .041, .027)
  b.block(0x84959d, [0, .176, 0], [.842, .109, .16], .032, .013)
  b.block(0x302d2d, [0, .23, 0], [.64, .025, .122], .02)
  for (let i = -3; i <= 3; i++) {
    b.at([i * .087, .245, 0], [0, -.5, 0], () => {
      b.block(0xe8b566, [0, 0, 0], [.045, .008, .113])
    })
  }
  for (const sign of sides) {
    b.block(0x495d6e, [sign * .35, .128, 0], [.124, .256, .219], .032, .026)
    b.block(0x8b9ca7, [sign * .35, .26, 0], [.088, .014, .135], .017)
    for (let i = -1; i <= 1; i++) {
      b.block(0x436075, [i * .18, .097, sign * .094], [.15, .139, .053], .02, .017)
      b.block(0xb4c3c2, [i * .18, .132, sign * .122], [.093, .023, .009])
    }
  }
  return b.build()
}

const gold = '#ffc361', whiteGold = '#fff1b4'

function projector(relay: boolean) {
  const b = new Metal()
  const r = relay ? .447 : .414
  b.drum(0x1f2b35, [0, .021, 0], r + .02, .04, 32)
  b.drum(0x9f7440, [0, .05, 0], r, .047, 32, r - .02)
  b.drum(0x20232c, [0, .078, 0], r - .026, .022, 32)
  b.hoop(gold, [0, .091, 0], r - .046, .012)
  b.hoop(0xa98448, [0, .092, 0], r - .111, .009)
  for (let i = 0; i < 8; i++) {
    b.hoop(i % 2 ? gold : whiteGold, [0, .094, 0], r - .075, .025, i * turn / 8 + .067, turn / 8 - .134)
    b.at([0, 0, 0], [0, i * turn / 8, 0], () => {
      b.block(0x80613c, [0, .091, r - .058], [.04, .033, .134], .012)
      b.block(whiteGold, [0, .11, r - .056], [.023, .009, .066])
    })
  }
  b.drum(0x87673e, [0, .098, 0], .202, .05, 16, .169)
  b.drum(0x3b2f27, [0, .135, 0], .164, .036, 24)
  b.hoop(gold, [0, .155, 0], .14, .027)
  b.drum(whiteGold, [0, .159, 0], .068, .02, 16)
  for (const x of sides) for (const z of sides) {
    b.at([x * .342, .014, z * .342], [0, -x * z * turn / 8, 0], () => {
      b.block(0x997441, [0, 0, 0], [.164, .027, .08], .022)
      b.block(gold, [0, .017, 0], [.084, .012, .024])
    })
  }
  return b.build()
}

// The hollow marker faces the camera, including in the overhead view. The gold
// annulus remains visible around the occupying miniature after the marker hides.
function diamond(relay: boolean) {
  const marker = new T.Group()
  const b = new Metal()
  const radius = relay ? .246 : .19
  b.at([0, 0, 0], new T.Quaternion().setFromEuler(new T.Euler(Math.PI / 2, 0, Math.PI / 4, 'ZXY')), () => {
    const side = radius * Math.SQRT2
    b.frame('#864d16', [0, 0, 0], side + .035, side + .035, 0, .069)
    b.frame(gold, [0, .006, 0], side + .02, side + .02, 0, .044)
    b.frame(whiteGold, [0, .012, 0], side, side, 0, .02)
    if (relay) b.frame(whiteGold, [0, .013, 0], side * .5, side * .5, 0, .025)
    else b.block(whiteGold, [0, .01, 0], [.055, .02, .055])
  })
  const glow = halo('#ff9a2a', radius * 3.9, .54)
  glow.rotation.x = 0
  marker.add(b.build(), glow)
  return marker
}

export function arena(map: BoardMap) {
  const group = deck(map)
  const picks: T.Object3D[] = []
  const beacons = new Map<number, T.Group>()
  const factory = {
    wall: bulkhead, cover, objective: () => projector(false), relay: () => projector(true),
  }
  const models = new Map<string, T.Group>()
  map.tiles.forEach((terrain, cell) => {
    if (terrain === 'floor') return
    if (!models.has(terrain)) models.set(terrain, factory[terrain]())
    const model = models.get(terrain)!.clone()
    const [x, , z] = center(map, cell)
    model.position.set(x, 0, z)
    model.userData['cell'] = cell
    group.add(model)
    picks.push(model)
    if (terrain === 'wall') {
      model.scale.y = .8
      model.add(contact(1.26, 1.21, true))
    } else if (terrain === 'cover') {
      model.position.z -= Math.sign(z || 1) * .346
      model.add(contact(1.03, .411, true))
    } else {
      const relay = terrain === 'relay'
      const flood = halo('#ff8a27', 1.74, .36)
      flood.position.y = .115
      const bloom = halo('#ffad48', .855, .79)
      bloom.position.y = .179
      const beacon = diamond(relay)
      beacon.position.y = relay ? .502 : .45
      beacons.set(cell, beacon)
      model.add(flood, bloom, beacon, contact(1.08, 1.08))
    }
  })
  return { group, picks, beacons }
}
