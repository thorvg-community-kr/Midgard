import { RigFrame, RigPose, Skeleton, solveRig, type BoneSpec } from './rig-skeleton';
import type { Matrix } from './paint';
import { rig, cuePhase, type Exposure, type SproutPose } from './sprout-skeleton';

const shoulderNear = [-29, -102] as const;
const shoulderFar = [26, -101] as const;
const handNear = [-29, -62] as const;
const handFar = [26, -63] as const;
const hipNear = [-17, -63] as const;
const hipFar = [14, -63] as const;
const toe = -5;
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
interface Key {
  at: number;
  body: Body;
  feet: Ends;
  wrists: Ends;
  cloth: Cloth;
  bearing: number;
}
const stance: Ends = [hipNear[0], toe, hipFar[0], toe];
const arms: Ends = [...handNear, ...handFar];
const key = (
  at: keyof typeof rig.keys | number,
  body: Body = [0, 0, 0],
  feet: Ends = stance,
  wrists: Ends = arms,
  cloth: Cloth = [0, 1],
  bearing = 24,
): Key => ({ at: typeof at === 'number' ? at : rig.keys[at].phase, body, feet, wrists, cloth, bearing });
const rest = key(0);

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
const clips: Record<string, readonly Key[]> = {
  idle: [rest, key('breathe-in', [0, -1, 1], stance, [-29, -62, 26, -63], [-1, 1])],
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
const working = new Set([...wideSwings, 'thrust', 'cast', 'dig', 'take']);
const bowRelease = cuePhase('bow');
const axeImpact = cuePhase('axe');

function capeTurn(p: Exposure): number {
  if (p.clip === 'run' || p.clip === 'walk' || p.clip === 'carry')
    return (p.clip === 'run' ? 11 : 5) + 3 * Math.cos((p.phase - .16) * Math.PI * 2);
  if (p.clip === 'hop') return 17 * Math.sin(Math.PI * Math.max(0, Math.min(1, (p.phase - .09) / .86)));
  if (p.clip === 'struck') return 7 * Math.sin(Math.PI * p.phase);
  return 0;
}

function sample(p: Exposure, item: string | null, left: boolean, shield: boolean): Key {
  const gait = p.clip === 'walk' || p.clip === 'run' || p.clip === 'carry';
  const clip = p.clip === 'carry' ? 'walk' : p.clip;
  const keys = (left ? leftClips[clip] : undefined) ?? clips[clip] ?? clips.idle;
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
  if (p.clip === 'axe') {
    if (b.at === axeImpact) ease = t * t;
    else if (a.at === axeImpact) ease = t * (2 - t);
  }
  let k = t === 0 ? a : blend(a, b, ease);
  if (left && shield && clip !== 'brace' && clip !== 'sit' && item !== 'bow' && !longGrip(item, shield)) {
    const [x, y, fx, fy] = k.wrists;
    k = { ...k, wrists: [8 + (x - handNear[0]) * .28, -71 + (y - handNear[1]) * .4, fx, fy] };
  }
  if (working.has(p.clip) || p.clip === 'bow' || p.clip === 'sit' || !item) return k;
  const prop = (left ? leftProps : handProps)[item];
  if (prop) {
    const restingAxe = left && item === 'axe' && (clip === 'idle' || clip === 'walk');
    const [x, y, bearing] = restingAxe ? [31, -58, 6 - k.body[2]] : prop;
    const [nx, ny, fx, fy] = k.wrists;
    const wrists: Ends = left
      ? [nx, ny, x + (fx - handFar[0]) * .35, y + (fy - handFar[1]) * .3]
      : [x + (nx - handNear[0]) * .35, y + (ny - handNear[1]) * .45, fx, fy];
    return { ...k, wrists, bearing };
  }
  if (item === 'bow') return { ...k, wrists: [k.wrists[0], k.wrists[1], 47, -77], bearing: 2 };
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

  constructor(readonly primary: SproutHand = gameSproutHand, presentation: 'male' | 'female' = 'male') {
    const compact = presentation === 'female';
    this.bones = compact ? compactBones : sproutBones;
    this.cuffs = compact ? compactCuffs : standardCuffs;
    const y = sproutBones.restY[head];
    if (compact) this.pose.shiftY[head] = compactSproutTorso(0, y)[1] - y;
  }

  sample(p: SproutPose, item: string | null, shield: boolean): void {
    const left = this.primary === 'left';
    let k = sample(p, item, left, shield);
    if (p.previous && p.blend < 1)
      k = blend(sample(p.previous, item, left, shield), k, p.blend);
    const { bones, pose } = this;
    const [x, y, lean] = k.body, [nearX, nearY, farX, farY] = k.feet;
    let [nx, ny, fx, fy] = k.wrists;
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
    this.bowDrawn = bow && p.clip === 'bow' && p.phase < bowRelease;
    pose.shiftX[hips] = x;
    pose.shiftY[hips] = y;
    pose.angle[torso] = lean * rad;
    pose.angle[head] = -pose.angle[torso] * .46;
    pose.angle[hem] = k.cloth[0] * rad;
    pose.stretch[hem] = k.cloth[1];
    const clothLag = capeTurn(p);
    const travelCape = p.previous ? lerp(capeTurn(p.previous), clothLag, p.blend) : clothLag;
    pose.angle[cape] = (travelCape + (k.cloth[2] ?? 0)) * rad;
    aim(bones, pose, legN, toe, nearX - x, nearY - y);
    aim(bones, pose, legF, toe, farX - x, farY - y);
    aim(bones, pose, armN, handNear[1], nx, ny);
    aim(bones, pose, armF, handFar[1], fx, fy);
    pose.shiftX[handN] = nx - handNear[0];
    pose.shiftY[handN] = ny - handNear[1];
    const grip = item ? (left ? leftProps : handProps)[item] : undefined;
    const gripAngle = grip ? bearing - grip[2] * rad : 0;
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
