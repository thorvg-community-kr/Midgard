// Odin wears a brim and a long cloak over a few hand-drawn cubic modules. The cloak moves below a fixed shoulder
// seam and the hidden sleeve follows the spear hand through every pose.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Command, type Matrix, type Rgb } from './paint';
import { humanoidClips } from './humanoid-rig';
import { clipTurn } from './rig-clip';
import data from './assets/odin.json';

interface Fill {
  ink: string;
  commands: Command[];
}
type LayerName = keyof typeof data.layers;
const kit = data as unknown as {
  height: number;
  pivots: Record<'farHip' | 'nearHip' | 'hips' | 'neck' | 'hand' | 'shoulder', readonly [number, number]>;
  layers: Record<LayerName, readonly Fill[]>;
  sleeveLength: number;
};
/** Odin stands this tall from sole to crown in world units: 48 pixels at the usual zoom, three tree children. */
export const odinHeight = 34.3;
const unit = odinHeight / kit.height;
/** How far the spear's point and butt lie from the resting grip along the shaft, in the kit's pixels. */
const spearPoint = 363,
  spearButt = 254;
const cloakSeam = -246, cloakHem = -51;

function ink(name: string): Rgb {
  const [material, tone] = name.split('.'),
    found = palette[material as MaterialName];
  if (!found) throw new Error(`Odin's kit names an unknown material '${material}'`);
  return tone === 'shade' ? found.shade : found.lit;
}
function shape(fill: Fill): ShapeNode {
  const node = new ShapeNode().fill(...ink(fill.ink));
  node.commands = fill.commands;
  return node;
}
function layer(name: 'head' | 'spear'): SceneNode {
  const scene = new SceneNode();
  for (const fill of kit.layers[name]) scene.add(shape(fill));
  return scene;
}
const turned = (angle: number, x: number, y: number): Matrix => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [c, -s, x, s, c, y, 0, 0, 1];
};
const about = (angle: number, x: number, y: number, dx = 0, dy = 0): Matrix => {
  const c = Math.cos(angle),
    s = Math.sin(angle);
  return [c, -s, x - c * x + s * y + dx, s, c, y - s * x - c * y + dy, 0, 0, 1];
};

/** Keep the bottom of each boot on the ground as the legs turn forward under the robe. */
function plantedLeg(angle: number, hip: readonly [number, number], path: readonly Command[], seat: number): Matrix {
  if (seat === 0) return turned(angle, ...hip);
  const s = Math.sin(angle), c = Math.cos(angle);
  let bottom = 0;
  for (const [, ...points] of path)
    for (let i = 0; i < points.length; i += 2)
      bottom = Math.max(bottom, points[i] * s + points[i + 1] * c);
  return turned(angle, hip[0], hip[1] - (bottom + hip[1]) * seat);
}

/** Everything a pose sets, in the kit's pixels and radians. All zero is the standing pose. */
export interface OdinPose {
  /** Each leg's turn about its hip; positive swings the foot back. */
  farLeg: number;
  nearLeg: number;
  /** The trunk's drop over the legs and its lean about the hips, positive toward the way he faces. */
  bob: number;
  lean: number;
  nod: number;
  /** The cloak's swing about the shoulders, positive trailing behind. */
  cloak: number;
  /** The spear hand from its rest. */
  handX: number;
  handY: number;
  /** Gungnir's turn from upright (positive tips the point forward) and its slide through the hand toward the point. */
  spear: number;
  slide: number;
  /** 1 folds the lower robe and plants the forward feet for sitting. */
  seat: number;
  /** 1 lays the whole figure on its back. */
  lie: number;
}
export const odinRest = (): OdinPose => ({
  farLeg: 0, nearLeg: 0, bob: 0, lean: 0, nod: 0, cloak: 0, handX: 0, handY: 0, spear: 0, slide: 0, seat: 0, lie: 0,
});

export class OdinDoll {
  /** Feet at the origin, facing +x, in world units. */
  readonly root = new SceneNode();
  readonly shadow = new ShapeNode().appendCircle(0, 0, 8, 2.9).fill(0, 0, 0, 96);
  /** The whole figure, turned as one when he lies down. */
  readonly figure = new SceneNode();
  private readonly legs = [shape(kit.layers.farLeg[0]), shape(kit.layers.nearLeg[0])];
  private readonly trunk = new SceneNode();
  private readonly robe = shape(kit.layers.robe[0]);
  private readonly sleeve = shape(kit.layers.sleeve[0]);
  private readonly cloak = kit.layers.cloak.map(shape);
  private readonly head = layer('head');
  private readonly spear = layer('spear');
  private readonly hand = shape(kit.layers.hand[0]);
  private cloakAngle = 0;
  private clothLift = 0;
  private levelled: boolean | null = null;
  private last = '';
  constructor() {
    this.figure.add(this.legs[0]).add(this.legs[1]).add(this.trunk);
    this.root.add(this.shadow).add(this.figure);
    this.pose(odinRest());
  }
  /** Sets every joint. A pose equal to the last one touches nothing. */
  pose(p: OdinPose): void {
    const key = `${p.farLeg}|${p.nearLeg}|${p.bob}|${p.lean}|${p.nod}|${p.cloak}|${p.handX}|${p.handY}|${p.spear}|${p.slide}|${p.seat}|${p.lie}`;
    if (key === this.last) return;
    this.last = key;
    const { farHip, nearHip, hips, neck, hand, shoulder } = kit.pivots,
      lie = -1.5 * p.lie;
    this.figure.transform([
      unit * Math.cos(lie), -unit * Math.sin(lie), 0, unit * Math.sin(lie), unit * Math.cos(lie), -2.4 * p.lie, 0, 0, 1,
    ]);
    this.shadow.transform([1 + 1.1 * p.lie, 0, -11 * p.lie, 0, 1, 0, 0, 0, 1]);
    this.legs[0].transform(plantedLeg(p.farLeg, farHip, kit.layers.farLeg[0].commands, p.seat));
    this.legs[1].transform(plantedLeg(p.nearLeg, nearHip, kit.layers.nearLeg[0].commands, p.seat));
    this.trunk.transform(about(p.lean, hips[0], hips[1], 0, p.bob));
    this.head.transform(about(p.nod, neck[0], neck[1]));
    this.drape(p.cloak, 106 * p.seat);
    const hx = hand[0] + p.handX,
      hy = hand[1] + p.handY,
      level = Math.abs(p.spear) > 0.5;
    // The rest sleeve lies along negative y from the grip. Aim that axis exactly at the shoulder.
    const across = shoulder[0] - hx, rise = hy - shoulder[1];
    const reach = Math.hypot(across, rise) || 1;
    this.sleeve.transform([rise / reach, -across / kit.sleeveLength, hx,
      across / reach, rise / kit.sleeveLength, hy, 0, 0, 1]);
    // Upright, Gungnir stands before the hat as drawn; levelled, its butt passes behind the cloak.
    if (level !== this.levelled) {
      this.levelled = level;
      this.trunk.children = level
        ? [this.sleeve, this.spear, this.robe, ...this.cloak, this.head, this.hand]
        : [this.sleeve, this.robe, ...this.cloak, this.head, this.spear, this.hand];
      this.trunk.version++;
    }
    const c = Math.cos(p.spear),
      s = Math.sin(p.spear);
    // The shaft runs up from the grip: sliding it toward the point moves it along its own line.
    this.spear.transform([c, -s, hx + s * p.slide, s, c, hy - c * p.slide, 0, 0, 1]);
    this.hand.transform([1, 0, hx, 0, 1, hy, 0, 0, 1]);
  }
  private drape(angle: number, lift: number): void {
    if (angle === this.cloakAngle && lift === this.clothLift) return;
    if (lift !== this.clothLift) this.robe.reset().commands = foldCloth(kit.layers.robe[0].commands, 0, lift);
    this.cloakAngle = angle;
    this.clothLift = lift;
    this.cloak[0].reset().commands = foldCloth(kit.layers.cloak[0].commands, angle, lift);
  }
  /** How many paint nodes the doll is made of. */
  get nodes(): number {
    const count = (node: SceneNode | ShapeNode): number =>
      node instanceof SceneNode ? 1 + node.children.reduce((sum, child) => sum + count(child as SceneNode | ShapeNode), 0) : 1;
    return count(this.root);
  }
}

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
/** The collar keeps the same path while the lower cloth follows the feet into the seated pose. */
function foldCloth(commands: Command[], angle: number, lift: number): Command[] {
  if (angle === 0 && lift === 0) return commands;
  const [x, y] = kit.pivots.shoulder;
  const [a, b, tx, c, d, ty] = about(angle, x - 60, y);
  return commands.map(([op, ...points]) => {
    for (let i = 0; i < points.length; i += 2) {
      const px = points[i], py = points[i + 1], weight = smooth((py - cloakSeam) / (cloakHem - cloakSeam));
      points[i] += (a * px + b * py + tx - px) * weight;
      points[i + 1] += (c * px + d * py + ty - py - lift) * weight;
    }
    return [op, ...points] as Command;
  });
}

/** Gungnir raised high over the hat in victory (the ending's cheer, `world-odin.ts`): the hand up, the shaft slid
 * up through the grip and tipped a little forward, his head lifted. */
export function odinRaise(p: OdinPose, amount: number): OdinPose {
  const a = smooth(amount);
  p.handX += (24 - p.handX) * a;
  p.handY += (-250 - p.handY) * a;
  p.spear += (-.12 - p.spear) * a;
  p.slide += (110 - p.slide) * a;
  p.nod += (-.08 - p.nod) * a;
  p.lean += (-.03 - p.lean) * a;
  return p;
}
/** Lower Odin to the ground and let Gungnir slide in his grip as its butt stays beside him. */
export function odinSeat(p: OdinPose, amount: number): OdinPose {
  const a = smooth(amount);
  p.seat = a;
  p.farLeg += (-1.32 - p.farLeg) * a;
  p.nearLeg += (-1.45 - p.nearLeg) * a;
  p.bob = p.bob * (1 - .6 * a) + 104 * a;
  p.lean += (.035 - p.lean) * a;
  p.nod += (.10 - p.nod) * a;
  p.cloak += (-.045 - p.cloak) * a;
  p.handX += (15 - p.handX) * a;
  p.handY += (22 - p.handY) * a;
  p.spear += (.12 - p.spear) * a;
  p.slide += (126 - p.slide) * a;
  return p;
}
/** A resting breath, in eight steps a second so a standing Odin is not redrawn every frame. */
export function odinIdle(p: OdinPose, seconds: number): OdinPose {
  p.bob = Math.round(Math.sin((Math.floor(seconds * 8) / 8) * 1.6) * 2) * 1.2;
  return p;
}
/** Walking: the hips turn by the shared walk clip; `stride` runs a full cycle every two pi. */
export function odinStride(p: OdinPose, stride: number): OdinPose {
  const clip = humanoidClips.walk,
    frame = (stride / (2 * Math.PI) + 0.25) * clip.frames;
  p.farLeg = -clipTurn(clip, 'leg.l.1', frame) * 0.9;
  p.nearLeg = -clipTurn(clip, 'leg.r.1', frame) * 0.9;
  p.bob = -6 * (1 - Math.cos(2 * stride)) + 4;
  p.lean = 0.035;
  p.nod = 0.02 * Math.sin(2 * stride);
  p.cloak = 0.03 + 0.035 * Math.sin(2 * stride + 0.8);
  p.handY = -3 * Math.sin(2 * stride);
  p.handX = 0.01;
  return p;
}
/**
 * Gungnir levelled at a point `reach` pixels ahead of the resting hand and `drop` below it (kit pixels), by
 * `amount`: the hand goes out, the shaft comes down to the line and slides so the point arrives there.
 */
export function odinLevel(p: OdinPose, amount: number, reach: number, drop: number, thrust = 0): OdinPose {
  const a = smooth(amount),
    handX = 30 * a + thrust,
    handY = 6 * a,
    dx = reach - handX,
    dy = drop - handY,
    // From upright to the line from hand to target.
    line = Math.atan2(dx, -dy),
    far = Math.hypot(dx, dy);
  p.handX = handX;
  p.handY = handY;
  p.spear = line * a;
  p.slide = Math.min(190, Math.max(-110, far - spearPoint)) * a;
  p.lean += 0.07 * a;
  p.nod += 0.05 * a;
  return p;
}
/**
 * A spear thrust: `phase` runs 0 to 1 over one attack and lands at `contact`. Drawn back, driven out to the
 * target, held a moment and recovered.
 */
export function odinThrust(p: OdinPose, phase: number, contact: number, reach: number, drop: number): OdinPose {
  const wind = phase < contact ? smooth(phase / (contact * 0.75)) : 0,
    drive = phase < contact ? smooth((phase - contact * 0.75) / (contact * 0.25)) : 1 - smooth((phase - contact) / ((1 - contact) * 0.8) - 0.15),
    level = Math.max(wind, drive);
  odinLevel(p, level, reach, drop, -34 * wind * (1 - drive) + 26 * drive);
  // Until the drive the point is held short of the target.
  p.slide -= 95 * wind * (1 - drive);
  p.lean += -0.05 * wind * (1 - drive) + 0.09 * drive;
  p.farLeg += 0.25 * drive;
  p.nearLeg -= 0.3 * drive;
  p.bob += 5 * drive;
  return p;
}
/** Kneeling low over someone or something at his feet: `amount` 0 to 1. */
export function odinStoop(p: OdinPose, amount: number): OdinPose {
  const a = smooth(amount);
  p.lean += 0.3 * a;
  p.bob += 16 * a;
  p.nod += 0.12 * a;
  p.farLeg += 0.5 * a;
  p.nearLeg -= 0.35 * a;
  return p;
}
export const odinSpear = { point: spearPoint, butt: spearButt, unit };
