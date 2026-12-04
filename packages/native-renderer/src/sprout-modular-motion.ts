import { RigFrame, RigPose, Skeleton, solveRig, type BoneSpec } from './rig-skeleton';
import type { Matrix } from './paint';
import { rig, cuePhase, type Exposure, type SproutPose } from './sprout-skeleton';
import { plantedStep } from './planted-step';

const shoulderNear = [-29, -102] as const;
const shoulderFar = [26, -101] as const;
const handNear = [-29, -62] as const;
const handFar = [26, -63] as const;
const hipNear = [-17, -63] as const;
const hipFar = [14, -63] as const;
export const sproutFootY = -5;
export const giantFootDepth = 6.2;
export const giantStepTravel = { walk: 76, run: 96 } as const;
const toe = sproutFootY;
const waist = -78;
const carryBearing = 136;

/** Fit the narrow bodice, cape, and sleeve roots in the same rest coordinates. */
export function compactSproutTorso(x: number, y: number): [number, number] {
  return [x * .76, y + Math.max(0, waist - y) * .18];
}

// Paper coordinates are relative to the ground. The sleeves and the legs each have one joint.
const boneSpecs: readonly BoneSpec[] = [
  { name: 'hips', x: 0, y: waist },
  { name: 'torso', parent: 'hips', x: 0, y: waist },
  { name: 'hem', parent: 'hips', x: 0, y: waist },
  { name: 'head', parent: 'torso', x: 4, y: -112 },
  { name: 'near-leg', parent: 'hips', x: hipNear[0], y: hipNear[1] },
  { name: 'far-leg', parent: 'hips', x: hipFar[0], y: hipFar[1] },
  { name: 'near-sleeve', parent: 'torso', x: shoulderNear[0], y: shoulderNear[1] },
  { name: 'far-sleeve', parent: 'torso', x: shoulderFar[0], y: shoulderFar[1] },
  { name: 'near-hand', parent: 'torso', x: handNear[0], y: handNear[1] },
  { name: 'far-hand', parent: 'torso', x: handFar[0], y: handFar[1] },
  { name: 'cape', parent: 'torso', x: shoulderNear[0], y: shoulderNear[1] },
  { name: 'tool', parent: 'torso', x: 0, y: 0 },
];
export const sproutBones = new Skeleton(boneSpecs);
const compactBones = new Skeleton(boneSpecs.map(bone => {
  if (bone.name !== 'near-sleeve' && bone.name !== 'far-sleeve' && bone.name !== 'cape') return bone;
  const [x, y] = compactSproutTorso(bone.x, bone.y);
  return { ...bone, x, y };
}));
const [hips, torso, hem, head, legN, legF, armN, armF, handN, handF, cape, tool] =
  sproutBones.names.map(name => sproutBones.bone(name));
export const sproutSockets = { near: handNear, far: handFar, left: handF, right: handN, tool };
const standardCuffs = [handNear, handFar] as const;
const compactCuffs = [[compactBones.restX[armN], handNear[1]], [compactBones.restX[armF], handFar[1]]] as const;
export type SproutHand = 'right' | 'left';
export const gameSproutHand: SproutHand = 'left';

/** Express one solved joint in another joint's coordinates. */
export function sproutRelativeMatrix(frame: RigFrame, joint: number, parent: number): Matrix {
  const matrix = frame.matrix(joint);
  if (parent < 0) return matrix;
  const [a, b, x, c, d, y] = frame.matrix(parent);
  const [e, f, tx, g, h, ty] = matrix;
  const det = a * d - b * c, dx = tx - x, dy = ty - y;
  return [
    (d * e - b * g) / det, (d * f - b * h) / det, (d * dx - b * dy) / det,
    (a * g - c * e) / det, (a * h - c * f) / det, (a * dy - c * dx) / det,
    0, 0, 1,
  ];
}

type Body = readonly [x: number, y: number, lean: number];
type Ends = readonly [nearX: number, nearY: number, farX: number, farY: number];
type Cloth = readonly [turn: number, stretch: number, capeTurn?: number];
/** The held item moved from its resting grip: across, down, and turned (degrees). */
type Grip = readonly [x: number, y: number, turn: number];
interface Key {
  at: number;
  body: Body;
  feet: Ends;
  wrists: Ends;
  cloth: Cloth;
  bearing: number;
  /** The head's nod (degrees, forward down) over the lean it counters. */
  head: number;
  grip: Grip;
}
const stance: Ends = [hipNear[0], toe, hipFar[0], toe];
const still: Grip = [0, 0, 0];
const arms: Ends = [...handNear, ...handFar];
const giantCarryWrists: Ends = [handNear[0] + 3, handNear[1] + 10, handFar[0] - 1, handFar[1] + 10];
const giantClubCarry = 26;
function giantTravel(p: Exposure): Ends {
  const cycle = (p.phase + Number(p.opposite)) / 2, running = p.clip === 'run';
  const travel = giantStepTravel[running ? 'run' : 'walk'];
  const [nx, ny] = plantedStep(cycle, running ? .56 : .625, travel, running ? 16 : 11.5);
  const [fx, fy] = plantedStep(cycle + .5, running ? .53 : 13 / 23, travel, running ? 13 : 9.5);
  return [-13 + nx, toe - ny, 12 + fx, toe - fy];
}
const key = (
  at: keyof typeof rig.keys | number,
  body: Body = [0, 0, 0],
  feet: Ends = stance,
  wrists: Ends = arms,
  cloth: Cloth = [0, 1],
  bearing = 24,
  head = 0,
  grip: Grip = still,
): Key => ({ at: typeof at === 'number' ? at : rig.keys[at].phase, body, feet, wrists, cloth, bearing, head, grip });
const rest = key(0);

// The club head meets the plane of both soles. Hold the braced pose through the first drawings after contact.
const giantClubImpact = key('axe-strike', [13, 10, 13], [-23, toe, 20, toe], [21, -69.67, 43, -92], [3, .93], 44);
const giantClubStroke: readonly Key[] = [
  key('axe-windup', [0, 0, 0], stance, giantCarryWrists, [0, 1], giantClubCarry),
  key(.16, [-4, 0, -8], [-18, toe, 15, toe], [-52, -78, 34, -66], [-2, .99], -22),
  key('axe-overhead', [-3, -3, -10], [-20, toe, 16, toe], [-45, -134, 34, -74], [-4, 1], -66),
  key(.45, [-3, -2, -5], [-21, toe, 18, toe], [-46, -106, 32, -75], [-3, .99], -42),
  key(.54, [0, -1, 3], [-22, toe, 19, toe], [-22, -80, 44, -96], [-1, .98], -7),
  giantClubImpact,
  { ...giantClubImpact, at: .69 },
  key('axe-follow', [3, 2, 5], [-20, toe, 18, toe], [-7, -64, 31, -77], [2, .96], 41),
  key(.97, [0, 0, 0], stance, giantCarryWrists, [0, 1], giantClubCarry),
];

export const giantStomp = { name: 'stomp', contact: 2 / 3 } as const;
const stompFeet = (lift: number, x = 38): Ends => [hipNear[0], toe, x, toe - lift];
const giantStompImpact = key(giantStomp.contact, [7, 9, 12], stompFeet(0), [-34, -53, 27, -56], [4, .93], 24, 5);
// Shift onto the rear leg, lift the leading foot over its landing spot, then drive it straight down.
const giantStompKeys: readonly Key[] = [
  key(0, [0, 0, 0], stance, giantCarryWrists),
  key(.18, [-5, 3, -5], stance, [-32, -53, 28, -55], [-1, .98]),
  key(.35, [-7, -1, -9], stompFeet(23, 29), [-39, -61, 28, -63], [-3, 1], 24, 3),
  key(.48, [-6, -3, -9], stompFeet(37), [-42, -60, 29, -62], [-3, 1], 24, 3),
  key(.54, [-4, -2, -7], stompFeet(36), [-41, -59, 28, -60], [-2, 1], 24, 3),
  giantStompImpact,
  { ...giantStompImpact, at: .74 },
  key(.8, [4, 6, 6], stompFeet(0), [-31, -53, 26, -54], [2, .96]),
  key(.91, [0, 1, 2], stompFeet(13, 25), [-28, -53, 25, -54], [1, .98]),
  key(.99, [0, 0, 0], stance, giantCarryWrists),
];

function strike(
  names: readonly [string, string, string, string],
  ready: readonly [number, number],
  impact: readonly [number, number],
  bearing: number,
  weight = 1,
): Key[] {
  const [gather, raised, contact, recover] = names;
  const from = rig.keys[raised].phase, hit = rig.keys[contact].phase;
  return [
    key(gather, [-3, 2, -5], stance, [-19, -67, 28, -66], [-3, .98], carryBearing),
    key((rig.keys[gather].phase + from) / 2, [-4, 0, -8], stance, [-55, -77, 32, -69], [-3, .99, 6], 179),
    key(raised, [-4, -4, -12], stance, [...ready, 24, -94], [-6, 1, 21], -133),
    key(from + (hit - from) * .36, [-3, -2, -6], stance, [ready[0] - 6, -84, 36, -85], [-4, 1, 25], 130),
    key(from + (hit - from) * .68, [0, -1, 3], stance, [-31, -70, 38, -91], [-2, .99, 15], 30),
    key(contact, [4, 4 * weight, 11 * weight], [-22, toe, 20, toe], [...impact, 50, -110], [5, .91, 6], bearing),
    key(recover, [2, 3, 7], stance, [18, -68, 35, -94], [4, .93, -5], bearing + 20),
  ];
}
// Standing at ease: four breaths over one long cycle, the weight carried onto one foot and back, a glance up and about.
// A kind's gesture takes the cycle's second half in place of its last breaths (`idleGesture` in `world-sprouts.ts`).
const stand = (at: number, x: number, y: number, lean: number, head = 0, near?: readonly [number, number], grip: Grip = still): Key =>
  key(at, [x, y, lean], stance, [...(near ?? [handNear[0] + x, handNear[1] + y]), handFar[0] + x, handFar[1] + y] as Ends,
    [y < 0 ? -1 : y > .2 ? .5 : 0, 1 + Math.min(0, y) * .01], 24, head, grip);
const atEase: readonly Key[] = [
  stand(0, 0, 0, 0),
  stand(.125, .4, -1, 1),
  stand(.25, 1.4, .2, .5),
  stand(.32, 2, -.3, 1, -4),
  stand(.375, 2.1, -1, 1.5, -5),
  stand(.44, 2, -.4, 1, 3),
  stand(.5, 1.6, .3, .5, 2),
  stand(.625, .2, -1, 1),
  stand(.75, -1.2, .3, 0),
  stand(.875, -1, -.9, 1, -2),
  stand(1, 0, 0, 0),
];
const gesture = (...inner: Key[]): Key[] => [...atEase.filter(k => k.at <= .5), ...inner, ...atEase.filter(k => k.at >= .875)];
const clips: Record<string, readonly Key[]> = {
  breathe: [rest, key('breathe-in', [0, -1, 1], stance, [-29, -62, 26, -63], [-1, 1])],
  idle: atEase,
  // A warrior hitches its shield up its arm, tugs it twice and lets it settle.
  'idle-shield': gesture(
    stand(.56, 1.2, .4, -1, 4, [-12, -80]),
    stand(.63, .8, -.6, -2, 6, [-2, -94]),
    stand(.69, .4, .6, 0, 5, [-16, -72]),
    stand(.75, 0, -.4, -1, 4, [-6, -88]),
    stand(.82, -.6, .2, 0, 1, [-24, -66]),
  ),
  // An archer lifts its bow, plucks the string twice with its free hand and lowers it.
  'idle-bow': gesture(
    stand(.56, 1.2, .2, 0, 3, [-4, -80], [-4, -5, -3]),
    stand(.62, .9, -.6, -1, 6, [30, -93], [-9, -11, -6]),
    stand(.67, .7, -.2, -1, 6, [21, -90], [-9, -11, -6]),
    stand(.72, .4, -.6, -1, 6, [30, -93], [-9, -11, -6]),
    stand(.77, .1, -.2, -1, 5, [21, -89], [-9, -10, -6]),
    stand(.83, -.5, .1, 0, 1, [-24, -65], [-3, -3, -2]),
  ),
  // A mage lifts its staff, looks up to its head and knocks its foot on the ground twice.
  'idle-staff': gesture(
    stand(.56, 1.2, .2, 0, -3, undefined, [0, -10, 0]),
    stand(.62, .9, -.8, -2, -7, undefined, [1, -22, 4]),
    stand(.68, .6, .9, 1, -3, undefined, [0, 3, 0]),
    stand(.73, .3, -.4, 0, -4, undefined, [0, -9, 2]),
    stand(.78, 0, .9, 1, -1, undefined, [0, 3, 0]),
    stand(.83, -.5, 0, 0, 0, undefined, [0, 0, 0]),
  ),
  // A maul warrior sets its club's head on the ground before it and leans on it a while.
  'idle-club': gesture(
    stand(.56, 1.4, .4, 1, 1, undefined, [3, 2, 24]),
    stand(.62, 1.8, 1.4, 5, 3, undefined, [9, 8, 46]),
    stand(.7, 1.8, .8, 5, -2, undefined, [9, 8, 46]),
    stand(.77, 1.6, 1.4, 4, 2, undefined, [9, 8, 46]),
    stand(.83, 0, .2, 1, 0, undefined, [1, 2, 10]),
  ),
  // A worker stretches: its free arm up over its head, leaning back, and down again.
  'idle-stretch': gesture(
    stand(.56, 1.2, -.4, -1, -2, [-36, -96]),
    stand(.62, .9, -1.6, -4, -7, [-22, -146]),
    stand(.7, .7, -1.8, -5, -8, [-20, -150]),
    stand(.76, .4, -.6, -2, -3, [-34, -104]),
    stand(.83, -.5, .2, 0, 0, [-29, -63]),
  ),
  walk: [
    key('walk-contact', [0, -1, 6], [25, toe, -22, toe], [-37, -64, 39, -73], [3, .98]),
    key('walk-down', [0, 3, 7], [14, toe, -20, -11], [-33, -64, 34, -69], [5, .93]),
    key('walk-pass', [0, 1, 7], [1, toe, -6, -17], [-27, -63, 26, -65], [1, .96]),
    key('walk-rise', [0, -3, 6], [-12, toe, 15, -13], [-19, -69, 20, -65], [-3, .99]),
  ],
  run: [
    key('run-catch', [1, -1, 16], [29, toe, -24, -14], [-44, -70, 45, -96], [4, .99]),
    key('run-compress', [2, 4, 19], [21, toe, -23, -23], [-41, -67, 38, -86], [5, .92]),
    key('run-toeoff', [1, -1, 16], [-7, toe, 18, -22], [-27, -69, 35, -72], [4, .99]),
    key('run-flight', [0, -10, 14], [-26, -16, 28, -17], [-12, -95, 12, -69], [5, 1.02]),
  ],
  hop: [
    key('hop-crouch', [0, 9, 8], stance, [-39, -69, 17, -72], [3, .84]),
    key(.16, [1, -10, 11], [-20, -13, 18, -15], [-16, -88, 43, -91], [-5, .99]),
    key('hop-air', [1, -32, 5], [-15, -32, 15, -34], [-13, -101, 41, -103], [-13, .97]),
    key(.52, [1, -27, 3], [-16, -28, 15, -29], [-14, -96, 40, -98], [-15, .98]),
    key(.63, [0, -15, 1], [-17, -19, 14, -20], [-17, -84, 39, -88], [-8, 1.03]),
    key('hop-land', [0, 9, 9], stance, [-29, -71, 27, -77], [-2, .84]),
    key(.9, [0, 2, 3], stance, [-30, -64, 27, -66], [3, .96]),
    key(1),
  ],
  kneel: [
    key('kneel-reach', [2, 15, 13], [-27, toe, 19, toe], [-7, -53, 33, -57], [4, .74]),
    key('kneel-tend', [4, 18, 19], [-28, toe, 19, toe], [4, -47, 41, -55], [5, .70]),
  ],
  sit: [
    key(0, [-7, 47, 3], [1, toe, 33, toe], [2, -60, 27, -68], [-2, .34, -6], -22),
    key(.5, [-7, 45, 4], [1, toe, 33, toe], [3, -61, 28, -69], [-2, .36, -5], -24),
  ],
  axe: [
    key('axe-windup', [-2, 2, -5], stance, [-22, -67, 31, -65], [-1, .98], carryBearing),
    key(.16, [-4, 0, -8], [-18, toe, 15, toe], [-48, -81, 34, -66], [-2, .99, 6], 179),
    key('axe-overhead', [-3, -3, -10], [-20, toe, 16, toe], [-58, -110, 34, -69], [-4, 1, 22], -129),
    // Bring the haft around the rear shoulder before the wrist crosses below the chin.
    key(.45, [-3, -2, -5], [-21, toe, 18, toe], [-51, -88, 32, -75], [-3, .99, 25], 123),
    key(.54, [0, -1, 3], [-22, toe, 19, toe], [-22, -80, 44, -96], [-1, .98, 15], 18),
    key('axe-strike', [5, 4, 12], [-23, toe, 20, toe], [29, -89, 49, -107], [3, .93, 6], 37),
    key('axe-follow', [3, 2, 8], [-20, toe, 18, toe], [17, -73, 33, -92], [3, .96, -6], 52),
    key(.94, [0, 2, 2], [-18, toe, 16, toe], [-12, -70, 30, -70], [1, .98, -1], 118),
  ],
  pick: strike(['pick-set', 'pick-up', 'pick-hit', 'pick-pull'], [-68, -110], [23, -82], 34),
  hammer: strike(['hammer-gather', 'hammer-up', 'hammer-hit', 'hammer-follow'], [-61, -106], [27, -79], 51, .7),
  cut: strike(['sword-gather', 'sword-lift', 'sword-cut', 'sword-finish'], [-60, -109], [37, -94], 13, .75),
  maul: strike(['maul-gather', 'maul-overhead', 'maul-strike', 'maul-follow'], [-65, -110], [24, -77], 35, 1.3),
  [giantStomp.name]: giantStompKeys,
  thrust: [
    key('spear-chamber', [-4, 0, -8], [-22, toe, 23, toe], [-19, -73, 18, -83], [-3, .99], -13),
    key('spear-thrust', [6, 4, 14], [-27, toe, 25, toe], [38, -88, 22, -85], [10, .9], -8),
    key('spear-retract', [1, 1, 3], stance, [6, -74, 22, -80], [2, .97], -14),
  ],
  cast: [
    key('spear-chamber', [-2, 0, -4], stance, [17, -67, 26, -65], [-2, 1], -49),
    key(.29, [-3, -2, -6], [-20, toe, 16, toe], [37, -80, 34, -78], [-4, 1, 10], -61),
    key('spear-thrust', [4, 1, 8], [-21, toe, 23, toe], [37, -79, 12, -65], [5, .96, 6], -47),
    key('spear-retract', [1, 2, 2], stance, [21, -70, 18, -63], [1, .97, -3], -46),
  ],
  dig: [
    key('hammer-gather', [-1, 2, 3], stance, [-5, -72, 23, -80], [-1, .98], 55),
    key('hammer-up', [-3, -1, 2], [-19, toe, 13, toe], [-10, -79, 22, -78], [-2, .99], 58),
    key('hammer-hit', [4, 8, 13], [-20, toe, 20, toe], [16, -78, 20, -78], [4, .87], 73),
    key('hammer-follow', [1, 4, 7], stance, [5, -74, 19, -80], [1, .93], 48),
  ],
  bow: [
    key('bow-nock', [0, 0, 6], stance, [20, -83, 50, -83], [0, 1], 3),
    key('bow-draw', [-2, -2, -3], stance, [-2, -103, 57, -103], [-4, 1], -4),
    key('bow-loose', [1, -2, 1], stance, [-13, -105, 60, -103], [-2, 1], -1),
    key('bow-recover', [0, 0, 3], stance, [-7, -81, 48, -89], [1, 1], 3),
  ],
  brace: [
    key('brace-raise', [0, 1, 5], stance, [-7, -62, 40, -76], [0, .97]),
    key('brace-plant', [1, 5, 12], [-27, toe, 22, toe], [-11, -59, 42, -91], [8, .88]),
  ],
  struck: [
    key('struck-recoil', [-3, -5, -20], [-22, toe, 27, -15], [-40, -83, 31, -74], [-8, 1]),
    key('struck-settle', [-1, 3, 5], stance, [-29, -64, 26, -67], [-3, .95]),
  ],
  take: [
    key('offer-reach', [0, -2, 4], stance, [-15, -82, 35, -80], [1, 1], -21),
    key('offer-share', [0, -3, 6], stance, [1, -101, 23, -88], [2, 1], -36),
    key('offer-release', [0, 0, 2], stance, [-8, -71, 23, -71], [0, 1], 12),
    key(1),
  ],
};

type HandKey = readonly [rightX: number, rightY: number, leftX: number, leftY: number, bearing: number];

function leftStroke(raised: number, hit: number, height: number, bearing: number): readonly HandKey[] {
  return [
    [-28, -64, 38, -69, 27],
    [-30, -72, 51, -81, -25],
    [-25, -77, raised, -107, -48],
    [-23, -72, raised + 5, -102, -28],
    [-23, -72, hit + 2, -91, 9],
    [-28, -66, hit, height, bearing],
    [-25, -65, 42, -65, bearing + 15],
  ];
}

// The target-side shoulder carries the left hand. The two versions share body and fabric timing.
const leftHands: Record<string, readonly HandKey[]> = {
  axe: [
    [-28, -65, 38, -66, -30],
    [-34, -68, 55, -84, -45],
    [-29, -73, 64, -117, -67],
    [-26, -77, 68, -108, -54],
    [-24, -78, 68, -94, -43],
    [-26, -65, 66, -78, -36],
    [-26, -63, 51, -72, -32],
    [-29, -63, 37, -66, -30],
  ],
  pick: leftStroke(69, 54, -80, 34),
  hammer: leftStroke(57, 60, -72, 45),
  cut: leftStroke(59, 62, -94, 13),
  maul: leftStroke(60, 57, -78, 35),
  thrust: [
    [-26, -65, 31, -76, -14],
    [-24, -73, 69, -93, -8],
    [-27, -68, 43, -79, -14],
  ],
  cast: [
    [-27, -64, 37, -68, -49],
    [-21, -67, 48, -89, -61],
    [-16, -71, 64, -88, -47],
    [-25, -65, 43, -73, -46],
  ],
  dig: [
    [-24, -63, 41, -73, 48],
    [-24, -63, 52, -79, 48],
    [-22, -65, 53, -88, 73],
    [-24, -65, 47, -74, 48],
  ],
  brace: [
    [12, -79, 32, -66, 24],
    [17, -90, 35, -70, 24],
  ],
  take: [
    [-21, -72, 37, -80, -21],
    [-17, -77, 45, -99, -36],
    [-21, -68, 35, -75, 12],
    [...arms, 24],
  ],
};
const leftClips = Object.fromEntries(Object.entries(leftHands).map(([name, hands]) => [
  name, clips[name].map((k, i) => {
    const [rightX, rightY, leftX, leftY, bearing] = hands[i];
    return { ...k, wrists: [rightX, rightY, leftX, leftY] as Ends, bearing };
  }),
]));

// Merged tree children's skills (`kind-skills.ts`, the experiment `kindUpgrades`): clips authored as the ones above,
// a key a drawing, the tool in the target-side (left) hand. Feet are where they stand on the ground, so a leap lifts
// them with the body. Each skill's contact lands on its clip's `skillCues` phase.
const lift = (feet: Ends, up: number): Ends => [feet[0], feet[1] - up, feet[2], feet[3] - up];
const lunge: Ends = [-26, toe, 24, toe];
const leapKeys = (raised: readonly [number, number, number], struck: readonly [number, number, number], up: number, weight: number): Key[] => [
  key(0, [0, 9, 8], stance, [-28, -66, 38, -66], [3, .84], -30),
  key(.2, [0, 12 * weight, 10], [-20, toe, 18, toe], [-34, -70, 55, -88], [4, .82, 6], -45),
  key(.38, [1, -up * .7, 6], lift([-15, -8, 15, -10], up * .7), [-20, -82, raised[0], raised[1]], [-10, .99, 18], raised[2]),
  key(.55, [1, -up, 2], lift([-16, -14, 14, -12], up), [-16, -86, raised[0] + 4, raised[1] - 4], [-14, 1, 22], raised[2] - 8),
  key(.68, [2, -up * .45, 6], lift([-20, -6, 18, -8], up * .45), [-22, -78, raised[0], raised[1] + 14], [-6, 1.02, 18], raised[2] + 40),
  key(.78, [5, 10 * weight, 14 * weight], [-28, toe, 26, toe], [-28, -64, struck[0], struck[1]], [6, .86, 6], struck[2]),
  key(.9, [3, 5, 9], lunge, [-26, -64, struck[0] - 8, struck[1] + 6], [4, .9, -4], struck[2] + 12),
  key(1, [0, 0, 2], stance, [-28, -65, 38, -66], [0, .98], -30),
];
const skillKeys: Record<string, readonly Key[]> = {
  // Piercing charge: the spear lowered level at the hip, a run at it, the thrust on the contact.
  lance: [
    key(0, [-3, 2, -4], [-22, toe, 23, toe], [-26, -64, 30, -70, ], [-2, .98], -14),
    key(.12, [-1, 4, 12], [-22, toe, 20, toe], [-24, -64, 36, -68], [2, .94], 2),
    key(.3, [1, -1, 18], [29, toe, -24, -14], [-26, -64, 40, -70], [4, .99, 8], 3),
    key(.48, [2, 4, 20], [-7, toe, 18, -22], [-24, -63, 42, -68], [5, .92, 10], 2),
    key(.62, [1, -6, 18], [-26, -16, 28, -17], [-26, -64, 44, -70], [5, 1.02, 10], 1),
    key(.74, [7, 5, 16], [-28, toe, 27, toe], [-22, -70, 74, -82], [10, .88, 6], -4),
    key(.9, [2, 2, 5], lunge, [-25, -66, 46, -76], [3, .95], -12),
    key(1, [0, 0, 2], stance, [-26, -65, 38, -67], [0, .98], -14),
  ],
  // Guard riposte: the blade raised across the body takes the bite, then one quick thrust answers it.
  parry: [
    key(0, [-2, 1, -6], stance, [-22, -66, 40, -74], [-2, .98], -20),
    key(.2, [-4, 3, -12], [-24, toe, 18, toe], [-14, -76, 34, -104], [-6, .96, 6], -78),
    key(.45, [-3, 2, -10], [-24, toe, 18, toe], [-12, -78, 36, -102], [-5, .96, 6], -74),
    key(.62, [7, 4, 15], [-28, toe, 27, toe], [-24, -70, 70, -86], [10, .88, 6], -6),
    key(.82, [2, 2, 5], lunge, [-25, -66, 46, -76], [3, .95], -10),
    key(1, [0, 0, 2], stance, [-26, -65, 42, -67], [0, .98], 36),
  ],
  // Leaping chop: crouch, up with the axe raised over the head, the chop as the feet land.
  leap: leapKeys([64, -118, -70], [66, -78, -36], 140, 1),
  // Leaping slam: higher and heavier, the club brought down two-handed with the landing.
  slam: leapKeys([58, -122, -62], [56, -74, 40], 170, 1.3),
  // Rising blow: low and back, then up through the target to full height.
  uppercut: [
    key(0, [-2, 6, 10], [-24, toe, 20, toe], [-30, -62, 30, -56], [3, .9], 110),
    key(.3, [-3, 10, 16], [-26, toe, 22, toe], [-34, -60, 20, -48], [5, .84, 6], 140),
    key(.48, [3, -6, -4], [-24, toe - 4, 22, toe - 4], [-20, -84, 56, -112], [-4, 1.02, 18], -70),
    key(.62, [2, -9, -8], [-22, toe - 6, 20, toe - 6], [-16, -90, 50, -124], [-6, 1.04, 20], -84),
    key(.85, [1, 0, 0], stance, [-24, -70, 44, -86], [0, .98, 6], -20),
    key(1, [0, 0, 2], stance, [-28, -65, 37, -67], [0, .98], 44),
  ],
  // Pinning shot: down on one knee for a long draw, the string held far back, the loose, and up again.
  'bow-kneel': [
    key(0, [2, 12, 12], [-27, toe, 19, toe], [20, -72, 50, -72], [4, .76], 3),
    key(rig.keys['bow-nock'].phase, [2, 15, 13], [-27, toe, 19, toe], [18, -76, 52, -78], [4, .74], 2),
    key(rig.keys['bow-draw'].phase, [0, 14, 9], [-27, toe, 19, toe], [-14, -90, 58, -90], [3, .74], -3),
    key(rig.keys['bow-loose'].phase, [1, 14, 11], [-27, toe, 19, toe], [-24, -92, 61, -90], [3, .74], -1),
    key(rig.keys['bow-recover'].phase, [1, 8, 8], [-24, toe, 19, toe], [-8, -80, 50, -84], [2, .82], 3),
    key(1, [0, 0, 3], stance, [-7, -81, 48, -89], [1, 1], 3),
  ],
  // Arrow storm: the bow raised high toward the sky, drawn and loosed up into it.
  'bow-sky': [
    key(0, [0, 0, 4], stance, [20, -83, 50, -83], [0, 1], 3),
    key(rig.keys['bow-nock'].phase, [-1, 0, -6], stance, [8, -100, 42, -122], [-2, 1], -50),
    key(rig.keys['bow-draw'].phase, [-4, 1, -14], [-22, toe, 20, toe], [-4, -100, 34, -152], [-6, .98], -82),
    key(rig.keys['bow-loose'].phase, [-3, 0, -13], [-22, toe, 20, toe], [-8, -98, 36, -154], [-5, .98], -82),
    key(rig.keys['bow-recover'].phase, [0, 0, 2], stance, [-7, -81, 48, -89], [1, 1], 3),
  ],
  // Fire runner: the staff raised, then struck down point-first into the ground before the feet.
  stamp: [
    key(0, [-2, 0, -4], stance, [-27, -64, 37, -68], [-2, 1], -49),
    key(.3, [-3, -3, -8], [-20, toe, 16, toe], [-20, -76, 40, -118], [-5, 1, 10], -100),
    key(.55, [-2, -2, -6], [-20, toe, 16, toe], [-18, -78, 44, -116], [-4, 1, 12], -96),
    key(.7, [5, 8, 16], [-26, toe, 24, toe], [-24, -66, 52, -82], [6, .86, 6], 84),
    key(.86, [3, 5, 10], lunge, [-24, -66, 48, -80], [4, .9], 80),
    key(1, [0, 0, 2], stance, [-25, -65, 43, -73], [0, .98], -46),
  ],
  // A mage's thrown spell: the staff drawn back over the shoulder, then flung forward toward the mark, its head
  // leading, the spell leaving it on the contact (the user, 2026-12-03: "I'd like them to be thrown/flown").
  hurl: [
    key(0, [-2, 0, -4], stance, [-27, -64, 37, -68], [-2, 1], -49),
    key(.3, [-5, -2, -12], [-22, toe, 18, toe], [-22, -74, 10, -112], [-6, 1, 8], -128),
    key(.48, [-5, -2, -13], [-22, toe, 18, toe], [-22, -74, 6, -114], [-6, 1, 8], -132),
    key(.62, [6, 4, 14], [-28, toe, 26, toe], [-24, -68, 66, -92], [6, .9, 6], -22),
    key(.8, [3, 3, 8], lunge, [-24, -66, 56, -82], [4, .94], -4),
    key(1, [0, 0, 2], stance, [-25, -65, 43, -73], [0, .98], -46),
  ],
  // Thor's hammer: the staff held up to the sky through a long call, then brought down toward the mark.
  'call-down': [
    key(0, [-2, 0, -4], stance, [-27, -64, 37, -68], [-2, 1], -49),
    key(.25, [-4, -3, -10], [-20, toe, 16, toe], [-20, -82, 30, -140], [-6, 1.02, 10], -88),
    key(.7, [-4, -4, -11], [-20, toe, 16, toe], [-18, -84, 31, -142], [-6, 1.02, 12], -90),
    key(.82, [5, 3, 12], [-26, toe, 24, toe], [-22, -70, 64, -92], [6, .9, 6], -10),
    key(1, [0, 0, 2], stance, [-25, -65, 43, -73], [0, .98], -46),
  ],
};
/** Where on each skill clip its blow lands (`kind-skills.ts` contact). */
export const skillCues: Readonly<Record<string, number>> = {
  lance: .74, parry: .62, leap: .78, slam: .78, uppercut: .48,
  'bow-kneel': rig.keys['bow-loose'].phase, 'bow-sky': rig.keys['bow-loose'].phase, stamp: .7, 'call-down': .82, hurl: .62,
};
const bowClips = new Set(['bow', 'bow-kneel', 'bow-sky']);

const rad = Math.PI / 180;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
function blend(a: Key, b: Key, t: number): Key {
  const mix = (x: number, y: number) => lerp(x, y, t);
  return {
    at: mix(a.at, b.at),
    body: [mix(a.body[0], b.body[0]), mix(a.body[1], b.body[1]), mix(a.body[2], b.body[2])],
    feet: [mix(a.feet[0], b.feet[0]), mix(a.feet[1], b.feet[1]), mix(a.feet[2], b.feet[2]), mix(a.feet[3], b.feet[3])],
    wrists: [mix(a.wrists[0], b.wrists[0]), mix(a.wrists[1], b.wrists[1]), mix(a.wrists[2], b.wrists[2]), mix(a.wrists[3], b.wrists[3])],
    cloth: [mix(a.cloth[0], b.cloth[0]), mix(a.cloth[1], b.cloth[1]), mix(a.cloth[2] ?? 0, b.cloth[2] ?? 0)],
    bearing: mix(a.bearing, b.bearing + 360 * Math.round((a.bearing - b.bearing) / 360)),
    head: mix(a.head, b.head),
    grip: a.grip === b.grip ? a.grip : [mix(a.grip[0], b.grip[0]), mix(a.grip[1], b.grip[1]), mix(a.grip[2], b.grip[2])],
  };
}
function exchange(k: Key): Key {
  const [nx, ny, fx, fy] = k.wrists, across = handFar[0] - handNear[0];
  return {
    ...k,
    feet: [k.feet[2], k.feet[3], k.feet[0], k.feet[1]],
    wrists: [fx - across, fy, nx + across, ny],
  };
}
const handProps: Record<string, readonly [x: number, y: number, angle: number]> = {
  axe: [-24, -65, carryBearing], pick: [-22, -67, carryBearing], hammer: [-18, -66, carryBearing],
  club: [-20, -67, carryBearing], maul: [-22, -67, carryBearing], sword: [-18, -66, carryBearing],
  spear: [-12, -62, -24],
  staff: [18, -60, -46], shovel: [-17, -67, 53],
};
const leftProps: typeof handProps = {
  axe: [38, -66, -30], pick: [37, -68, 26], hammer: [36, -65, 55],
  club: [37, -67, 44], maul: [38, -68, 38], sword: [42, -67, 36],
  spear: [38, -67, -14], staff: [37, -68, -49], shovel: [35, -73, 52],
};
export const longGrip = (item: string | null, shield = false): boolean =>
  item === 'pick' || item === 'maul' || item === 'shovel' || (item === 'spear' && !shield);
const wideSwings = new Set(['axe', 'pick', 'hammer', 'cut', 'maul']);
const working = new Set([...wideSwings, 'thrust', 'cast', 'dig', 'take', 'lance', 'parry', 'leap', 'slam', 'uppercut', 'bow-kneel', 'bow-sky', 'stamp', 'call-down']);
const bowRelease = cuePhase('bow');
const axeImpact = cuePhase('axe');

function capeTurn(p: Exposure): number {
  if (p.clip === 'run' || p.clip === 'walk' || p.clip === 'carry')
    return (p.clip === 'run' ? 11 : 5) + 3 * Math.cos((p.phase - .16) * Math.PI * 2);
  if (p.clip === 'hop') return 17 * Math.sin(Math.PI * Math.max(0, Math.min(1, (p.phase - .09) / .86)));
  if (p.clip === 'struck') return 7 * Math.sin(Math.PI * p.phase);
  return 0;
}

/** How far both feet are off the ground in art units (a hop, a leap), for the ground shadow (`sprout-ground-shadow.ts`). */
export function sproutFeetLift(p: SproutPose, item: string | null, left: boolean, shield: boolean): number {
  let k = sample(p, item, left, shield, false);
  if (p.previous && p.blend < 1) k = blend(sample(p.previous, item, left, shield, false), k, p.blend);
  return Math.max(0, toe - Math.max(k.feet[1], k.feet[3]));
}

function sample(p: Exposure, item: string | null, left: boolean, shield: boolean, giantClub: boolean): Key {
  const gait = p.clip === 'walk' || p.clip === 'run' || p.clip === 'carry';
  const clip = p.clip === 'carry' ? 'walk' : p.clip;
  const keys = giantClub && clip === 'axe' ? giantClubStroke
    : (left ? leftClips[clip] : undefined) ?? clips[clip] ?? skillKeys[clip] ?? clips.idle;
  let i = keys.length - 1;
  while (i && keys[i].at > p.phase) i--;
  const last = i === keys.length - 1;
  let a = keys[i], b = !last ? keys[i + 1] : gait ? exchange(keys[0]) : keys[0];
  if (gait && p.opposite) {
    a = exchange(a);
    b = exchange(b);
  }
  const t = last && !p.loop ? 0 : (p.phase - a.at) / ((last ? 1 : b.at) - a.at || 1);
  let ease = t * t * (3 - 2 * t);
  const impact = clip === 'axe' ? axeImpact : clip === giantStomp.name ? giantStomp.contact : -1;
  if (b.at === impact) ease = t * t;
  else if (a.at === impact) ease = t * (2 - t);
  let k = t === 0 ? a : blend(a, b, ease);
  if (left && shield && clip !== 'brace' && clip !== 'sit' && item !== 'bow' && !longGrip(item, shield)) {
    const [x, y, fx, fy] = k.wrists;
    k = { ...k, wrists: [8 + (x - handNear[0]) * .28, -71 + (y - handNear[1]) * .4, fx, fy] };
  }
  if (working.has(p.clip) || bowClips.has(p.clip) || p.clip === 'sit' || !item) return k;
  const prop = (left ? leftProps : handProps)[item];
  if (prop) {
    const restingAxe = left && item === 'axe' && (clip.startsWith('idle') || clip === 'walk');
    const [px, py, rested] = restingAxe ? [31, -58, 6 - k.body[2]] : prop;
    const [gx, gy, turn] = k.grip, x = px + gx, y = py + gy;
    const [nx, ny, fx, fy] = k.wrists;
    const wrists: Ends = left
      ? [nx, ny, x + (fx - handFar[0]) * .35, y + (fy - handFar[1]) * .3]
      : [x + (nx - handNear[0]) * .35, y + (ny - handNear[1]) * .45, fx, fy];
    return { ...k, wrists, bearing: (giantClub ? giantClubCarry : rested) + turn };
  }
  if (item === 'bow') return { ...k, wrists: [k.wrists[0], k.wrists[1], 47 + k.grip[0], -77 + k.grip[1]], bearing: 2 + k.grip[2] };
  return k;
}

function aim(bones: Skeleton, pose: RigPose, bone: number, restEndY: number, x: number, y: number): void {
  const dx = x - bones.restX[bone], dy = y - bones.restY[bone];
  pose.angle[bone] = Math.atan2(-dx, dy);
  pose.stretch[bone] = Math.max(.12, Math.hypot(dx, dy) / (restEndY - bones.restY[bone]));
}

/** Solve the rigid modules once. A support hand stays on the same haft after easing between actions. */
export class ModularSproutMotion {
  readonly frame = new RigFrame(sproutBones.count);
  readonly cuffs: typeof standardCuffs | typeof compactCuffs;
  private readonly bones: Skeleton;
  private readonly pose = new RigPose(sproutBones.count);
  bowDrawn = false;
  shieldBack = false;

  constructor(readonly primary: SproutHand = gameSproutHand, presentation: 'male' | 'female' = 'male', private readonly giant = false) {
    const compact = presentation === 'female';
    this.bones = compact ? compactBones : sproutBones;
    this.cuffs = compact ? compactCuffs : standardCuffs;
    const y = sproutBones.restY[head];
    if (compact) this.pose.shiftY[head] = compactSproutTorso(0, y)[1] - y;
  }

  sample(p: SproutPose, item: string | null, shield: boolean): void {
    const left = this.primary === 'left', giantClub = this.giant && item === 'club';
    let k = sample(p, item, left, shield, giantClub);
    if (p.previous && p.blend < 1)
      k = blend(sample(p.previous, item, left, shield, giantClub), k, p.blend);
    const giantStride = this.giant && (p.clip === 'walk' || p.clip === 'run');
    const { bones, pose } = this, [x, bob, lean] = k.body;
    const y = giantStride ? 1.4 + bob * .65 : bob;
    const [nearX, nearY, farX, farY] = giantStride ? giantTravel(p) : k.feet;
    let [nx, ny, fx, fy] = k.wrists;
    const restingGiant = this.giant && (giantStride || p.clip === 'idle');
    const sway = giantStride ? 7 * Math.cos(Math.PI * (p.phase + Number(p.opposite))) : 0;
    if (restingGiant && (!item || giantClub)) {
      const lift = Math.abs(sway) * 0.14;
      nx = giantCarryWrists[0] + sway;
      ny = giantCarryWrists[1] - lift;
      fx = giantCarryWrists[2] - sway;
      fy = giantCarryWrists[3] - lift;
    } else if (restingGiant) {
      ny += 4;
      fy += 4;
    }
    if (bones === compactBones && !item && !shield) {
      nx *= .82;
      fx *= .82;
    }
    const blendBelowChin = p.previous && (wideSwings.has(p.clip) || wideSwings.has(p.previous.clip));
    const arc = blendBelowChin ? Math.sin(Math.PI * p.blend) : 0;
    const clearance = 13 * arc;
    if (left) fy += clearance;
    else {
      // The near-hand comparison follows the lower chin during a wide swing.
      const swing = Number(wideSwings.has(p.clip));
      const from = p.previous ? Number(wideSwings.has(p.previous.clip)) : swing;
      const swingWeight = p.previous ? lerp(from, swing, p.blend) : swing;
      ny += clearance + pose.shiftY[head] * Math.max(swingWeight, arc);
    }
    if (left && p.previous && (p.clip === 'dig' || p.previous.clip === 'dig'))
      fx += 17 * Math.sin(Math.PI * p.blend);
    const bearing = k.bearing * rad, bow = item === 'bow';
    const bracing = shield && p.clip === 'brace', twoHanded = longGrip(item, shield);
    if (twoHanded) {
      const previousBrace = shield && p.previous?.clip === 'brace';
      const support = lerp(Number(!previousBrace), Number(!bracing), p.previous ? p.blend : 1);
      const span = item === 'spear' ? 23 : 18;
      const along = Math.cos(bearing) * span, down = Math.sin(bearing) * span;
      if (left) {
        nx = lerp(nx, fx - along, support);
        ny = lerp(ny, fy - down, support);
      } else {
        fx = lerp(fx, nx - along, support);
        fy = lerp(fy, ny - down, support);
      }
    }
    this.shieldBack = shield && !bracing && (twoHanded || bow || p.clip === 'sit');
    this.bowDrawn = bow && bowClips.has(p.clip) && p.phase < bowRelease;
    pose.shiftX[hips] = x;
    pose.shiftY[hips] = y;
    pose.angle[torso] = lean * rad * (giantStride ? 0.68 : 1);
    pose.angle[head] = -pose.angle[torso] * .46 + k.head * rad;
    pose.angle[hem] = k.cloth[0] * rad;
    pose.stretch[hem] = k.cloth[1];
    const clothLag = capeTurn(p);
    const travelCape = p.previous ? lerp(capeTurn(p.previous), clothLag, p.blend) : clothLag;
    pose.angle[cape] = (travelCape + (k.cloth[2] ?? 0)) * rad;
    aim(bones, pose, legN, toe, nearX - x, nearY - y);
    aim(bones, pose, legF, toe, farX - x, farY - y - (this.giant ? giantFootDepth : 0));
    aim(bones, pose, armN, handNear[1], nx, ny);
    aim(bones, pose, armF, handFar[1], fx, fy);
    pose.shiftX[handN] = nx - handNear[0];
    pose.shiftY[handN] = ny - handNear[1];
    const grip = item ? (left ? leftProps : handProps)[item] : undefined;
    const gripAngle = grip ? bearing - (giantClub ? giantClubCarry : grip[2]) * rad : 0;
    const shieldTilt = left && shield && !this.shieldBack ? .22 : .5;
    pose.angle[handN] = !left && grip ? gripAngle : pose.angle[armN] * shieldTilt;
    pose.shiftX[handF] = fx - handFar[0];
    pose.shiftY[handF] = fy - handFar[1];
    pose.angle[handF] = left && grip ? gripAngle : pose.angle[armF] * .5;
    pose.shiftX[tool] = left || bow ? fx : nx;
    pose.shiftY[tool] = left || bow ? fy : ny;
    pose.angle[tool] = bearing;
    solveRig(bones, pose, this.frame);
  }
}
