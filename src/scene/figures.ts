import type { Card, Seat } from '../types'
import { Metal, sides, turn, type Finish, type Point } from './metal'
import { contact, faction } from './terrain'

const carbon = 0x101927, steel = 0x516375, titanium = 0xb9c9d4
interface Paint {
  team: Finish
  shell: number
  plate: number
  lens: Finish
}

function drone(b: Metal, p: Paint, scout: boolean) {
  const y = scout ? .402 : .496
  const spread = scout ? .17 : .24
  b.drum(steel, [0, .159, 0], .061, .142, 8, .03)
  b.drum(p.team, [0, .257, 0], .02, .142, 8)
  b.drum(carbon, [0, y, 0], .167, .197, 10)
  b.drum(p.plate, [0, y + .083, 0], .176, .099, 10, .108)
  b.drum(steel, [0, y + .138, 0], .096, .025)
  b.hoop(p.team, [0, y + .152, 0], .079, .017, 0, turn, 16)
  b.block(p.team, [0, y + .007, .166], [.128, .05, .043], .013)
  b.block(p.lens, [0, y + .005, .191], [.056, .04, .016])
  for (const s of sides) {
    b.bar(steel, [0, y, 0], [s * spread, y, -.053], .089)
    b.drum(carbon, [s * spread, y, -.04], .114, .182, 10)
    b.drum(p.shell, [s * spread, y + .076, -.04], .134, .102, 10, .101)
    b.drum(carbon, [s * spread, y + .132, -.04], .086, .019)
    b.hoop(p.team, [s * spread, y + .143, -.04], .074, .021, 0, turn, 16)
    b.drum(p.team, [s * spread, y - .077, -.04], .111, .053, 10, .09)
    if (!scout) {
      b.block(steel, [s * .12, y - .1, .14], [.064, .071, .201], .017)
      b.block(p.lens, [s * .12, y - .1, .242], [.037, .033, .014])
    }
  }
}

function station(b: Metal, p: Paint, port: boolean) {
  b.block(steel, [0, .153, 0], [.567, .142, .577], .081, .032)
  b.drum(carbon, [0, .23, 0], .258, .12, 8)
  if (port) {
    b.drum(p.team, [0, .341, 0], .111, .207)
    for (const s of sides) {
      b.block(p.plate, [s * .218, .38, 0], [.135, .523, .284], .043, .031)
      b.block(carbon, [s * .212, .631, 0], [.136, .074, .24], .029)
      b.block(p.team, [s * .221, .674, 0], [.067, .027, .168], .023)
      b.block(steel, [s * .22, .34, .14], [.116, .293, .044], .011)
    }
    b.drum(steel, [0, .469, 0], .18, .062, 8)
    b.hoop(p.lens, [0, .501, 0], .15, .024)
    b.drum(p.plate, [0, .563, 0], .108, .1, 8, .07)
  } else {
    b.drum(p.team, [0, .386, 0], .195, .275, 12)
    for (let i = 0; i < 6; i++) {
      b.at([0, 0, 0], [0, i * turn / 6, 0], () => {
        b.block(p.plate, [0, .369, .213], [.151, .322, .095], .021, .019)
        b.block(carbon, [0, .396, .257], [.091, .202, .026])
      })
    }
    b.drum(steel, [0, .545, 0], .278, .121, 12, .224)
    b.drum(carbon, [0, .621, 0], .184, .044)
    b.hoop(p.team, [0, .644, 0], .161, .033)
    b.drum(p.lens, [0, .661, 0], .091, .046, 8, .069)
  }
}

function trooper(b: Metal, p: Paint, card: Card) {
  const heavy = card.arm > 0, robot = card.faction === 'security'
  const short = card.effect === 'mark' || card.effect === 'repair' || card.type === 'token'
  const y = heavy ? .575 : short ? .471 : .512
  const width = heavy ? .367 : short ? .244 : .289
  const shoulder = width * .655
  const helmet = y + (heavy ? .228 : .192)
  const shoulderSize = heavy ? .209 : .148
  const kneeWidth = heavy ? .146 : .109

  // Opposing planted feet, forward bent knees and a torso twisted toward the rifle.
  for (const s of sides) {
    const foot: Point = [s * width * .431, .137, -.072 * s]
    const knee: Point = [s * width * .445, y * .55, .048 - s * .063]
    b.block(carbon, foot, [kneeWidth, .095, .179], .027, .016)
    b.bar(steel, foot, knee, kneeWidth * .85, kneeWidth, .019)
    b.bar(carbon, knee, [s * width * .247, y * .81, 0], kneeWidth, kneeWidth, .02)
    b.block(p.plate, [knee[0], knee[1], knee[2] + .047], [kneeWidth, .117, .089], .019, .018)
    b.block(p.shell, [knee[0], knee[1] - .055, knee[2] + .069], [kneeWidth * .74, .052, .035])
  }
  b.drum(carbon, [0, y - .14, 0], width * .46, .13, 8)
  b.block(steel, [0, y - .11, 0], [width, .069, .203], .039)
  b.block(p.shell, [0, y, .012], [width, .217, .204], .054, .033)
  b.block(p.plate, [0, y + .049, .072], [width * .95, .118, .165], .038, .023)
  b.block(carbon, [0, y + .035, .152], [.099, .092, .047], .021)
  b.block(p.team, [0, y + .035, .178], [.065, .048, .025], .011)
  b.block(carbon, [0, y + .012, -.115], [width * .82, .222, .113], .027, .014)
  for (const s of sides) {
    b.block(steel, [s * width * .29, y + .037, -.171], [.063, .211, .071], .018, .012)
    b.block(p.team, [s * width * .29, y + .058, -.207], [.023, .106, .013])
    const outer = s * shoulder
    const elbow: Point = [outer * 1.16, y - .099, .074]
    const hand: Point = [outer * .81, y - .058, s === 1 ? .156 : .205]
    b.bar(carbon, [outer, y + .057, 0], elbow, .098)
    b.bar(p.plate, elbow, hand, heavy ? .154 : .105, .116, .025)
    b.block(carbon, hand, [.085, .094, .08], .018)
    b.at([outer, y + .062, .011], [.046, -.16 * s, -.22 * s], () => {
      b.block(p.plate, [0, 0, 0], [shoulderSize, shoulderSize, shoulderSize * 1.29], .041, .034)
      b.block(p.shell, [s * shoulderSize * .37, .001, 0], [.055, shoulderSize * .76, shoulderSize * 1.3], .018)
      b.block(p.team, [0, shoulderSize * .51, 0], [.026, .009, shoulderSize * .79])
    })
  }
  b.drum(carbon, [0, helmet - .094, .022], .074, .112, 8)
  b.at([0, helmet, .046], [-.11, -.17, .019], () => {
    b.block(carbon, [0, 0, 0], [.164, .155, .177], .046, .021)
    b.block(p.plate, [0, .049, -.013], [.184, .117, .19], .05, .036)
    b.block(p.shell, [0, .108, -.018], [.056, .013, .137], .014)
    b.block(p.team, [0, .003, .09], [robot ? .082 : .131, .03, .024], .009)
    b.block(p.lens, [0, .002, .105], [.055, .019, .009])
    for (const s of sides) b.block(steel, [s * .088, -.019, -.005], [.025, .072, .069], .009)
  })

  // Equipment provides the class silhouette even if the model is seen from above.
  if (card.effect === 'link' || card.effect === 'protect') {
    const large = card.effect === 'link'
    b.at([-.219, y - .032, .191], [.08, -.68, -.04], () => {
      b.block(p.shell, [0, 0, 0], [large ? .356 : .237, large ? .447 : .263, .073], .029, .019)
      b.block(p.team, [0, 0, .037], [large ? .314 : .183, large ? .404 : .209, .022], .01)
      b.block(steel, [0, 0, .051], [large ? .246 : .112, large ? .34 : .141, .017])
    })
  }
  if (card.effect === 'repair') {
    b.block(titanium, [0, y + .014, -.21], [.173, .175, .091], .031, .014)
    b.block('#34e488', [0, y + .012, -.26], [.123, .044, .011])
    b.block('#34e488', [0, y + .012, -.26], [.045, .122, .012])
  }
  if (card.effect === 'disrupt') {
    b.bar(steel, [.14, y - .22, .14], [.24, y + .255, .256], .049)
    b.bar(p.lens, [.23, y + .214, .247], [.263, y + .342, .278], .057)
  } else {
    const count = card.effect === 'slow' ? [-1, 1] : [1]
    const length = card.effect === 'brace' || card.effect === 'mark' ? .493 : heavy ? .365 : .294
    for (const s of count) {
      b.at([s * shoulder * .92, y - .011, .136], [-.12, -.236 * s, 0], () => {
        const size = heavy ? .124 : .083
        b.block(carbon, [0, 0, length * .37], [size, size, length], .021, .012)
        b.block(steel, [0, .036, length * .35], [size * .74, size * .47, length * .68], .015)
        b.block(p.team, [0, .059, length * .28], [.021, .012, length * .397])
        b.block(steel, [0, 0, length * .895], [size * .8, size * .8, .079], .013)
        b.block(p.lens, [0, 0, length * .895 + .041], [size * .46, size * .46, .011])
      })
    }
  }
  if (card.effect === 'mark' || card.effect === 'brace') {
    b.bar(carbon, [.094, y + .106, -.166], [.125, y + .338, -.21], .019)
    b.block(p.lens, [.125, y + .338, -.21], [.036, .033, .036])
  }
}

// A glass flight stand, swept wings and a brass keel distinguish flying
// crews from the ground troops. The silhouette also indicates their role.
function skiff(b: Metal, p: Paint, card: Card) {
  const heavy = card.arm > 0
  const utility = ['repair','protect','link'].includes(card.effect)
  const span = heavy ? .31 : card.mov >= 3 ? .415 : .36
  const y = heavy ? .429 : .49
  const brass = 0xbb803b
  b.drum(brass, [0, .158, 0], .122, .089, 8, .077)
  b.drum(p.team, [0, .265, 0], .038, .19, 8)
  b.drum(steel, [0, y-.092, 0], .094, .098, 8, .123)
  b.block(carbon, [0, y, 0], [.172, .14, .589], .074, .031)
  b.block(p.plate, [0, y+.039, .055], [.207, .118, .44], .087, .043)
  b.block(p.team, [0, y+.106, .063], [.119, .074, .207], .053, .027)
  b.block(p.lens, [0, y+.096, .183], [.112, .037, .042], .012)
  b.block(brass, [0, y, .29], [.077, .077, .133], .028)
  for (const s of sides) {
    b.at([0, y, .165], [0, s*.52, s*.16], () => {
      b.block(p.shell, [s*span*.54, 0, -.047], [span, .079, .219], .048, .021)
      b.block(p.plate, [s*span*.62, .041, -.035], [span*.72, .039, .18], .029)
      b.block(p.team, [s*span*.88, .066, -.035], [.039, .018, .161])
      b.block(p.lens, [s*span, .037, .016], [.043, .035, .066])
    })
    b.at([.093*s, y+.085, -.19], [.32, 0, -.43*s], () => {
      b.block(p.shell, [0, 0, 0], [.039, .217, .16], .01)
      b.block(brass, [0, .115, 0], [.043, .025, .164])
    })
    b.block(steel, [s*.145, y-.02, -.09], [.116, .116, .347], .045, .032)
    b.block(p.team, [s*.145, y-.02, -.263], [.09, .079, .031], .015)
    if (utility || card.effect === 'hover') {
      b.drum(brass, [s*.263, y+.087, -.07], .102, .07, 12)
      b.hoop(p.team, [s*.263, y+.127, -.07], .076, .026, 0, turn, 16)
      b.drum(carbon, [s*.263, y+.127, -.07], .048, .033, 8)
    } else {
      b.bar(steel, [s*.2, y, 0], [s*.2, y, card.rng >= 3 ? .359 : .224], .048)
    }
  }
}


export function miniature(card: Card, seat: Seat, airborne = false) {
  const b = new Metal()
  const token = card.type === 'token'
  const paint: Paint = {
    team: faction(seat), shell: seat === 'A' ? 0x1e588a : 0x853712,
    plate: airborne ? (seat === 'A' ? 0xd4f8ed : 0xf6a24d) : card.faction === 'security' ? 0xee8638 : 0xd2e4eb,
    lens: seat === 'A' ? '#d8fcff' : '#fff0b3',
  }
  const r = token ? .288 : .351
  b.drum(carbon, [0, .037, 0], r, .071, 32)
  b.drum(paint.team, [0, .055, 0], r + .002, .025, 32)
  b.drum(steel, [0, .078, 0], r, .03, 32, r - .024)
  b.drum(0x152539, [0, .094, 0], r - .036, .012, 32)
  b.hoop(paint.team, [0, .103, 0], r - .039, .026)
  for (let i = 0; i < 4; i++) {
    b.hoop(paint.lens, [0, .106, 0], r - .029, .048, i * turn / 4 - .09, .18)
  }
  if (card.type === 'structure') station(b, paint, !!card.art && card.creates === 'T02')
  else if (airborne && !token) skiff(b, paint, card)
  else if (card.effect === 'hover' || (!!card.art && card.id === 'T02')) drone(b, paint, token)
  else trooper(b, paint, card)
  const group = b.build()
  group.add(contact(.965, .965))
  group.rotation.y = (seat === 'A' ? Math.PI : 0) + .48
  return group
}
