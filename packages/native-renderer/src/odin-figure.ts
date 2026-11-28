// Odin: the paper doll cut from Codex's kit of sheet 07 (studies/odin-kit). Standing, every layer lies exactly
// where the reviewed drawing has it. The legs turn about their hips by the shared walk clip, the trunk leans and
// bobs over them, the head nods on the neck, and the spear hand carries Gungnir, which turns and slides in it.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Matrix, type Rgb } from './paint';
import { humanoidClips } from './humanoid-rig';
import { clipTurn } from './rig-clip';
import data from './assets/odin.json';
import { affineOf, times, Trace, type Affine, type Draft } from './ghost-trace';

interface Fill {
  ink: string;
  rings: readonly (readonly number[])[];
}
type LayerName =
  | 'farLeg' | 'nearLeg' | 'body' | 'armRest' | 'nearArm' | 'cloak' | 'head' | 'hair' | 'beard' | 'hat' | 'spear' | 'hand' | 'sleeve';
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

function ink(name: string): Rgb {
  const [material, tone] = name.split('.'),
    found = palette[material as MaterialName];
  if (!found) throw new Error(`Odin's kit names an unknown material '${material}'`);
  return tone === 'shade' ? found.shade : found.lit;
}
function layer(name: LayerName): SceneNode {
  const scene = new SceneNode();
  for (const fill of kit.layers[name]) {
    const shape = new ShapeNode().fill(...ink(fill.ink));
    for (const ring of fill.rings) {
      shape.moveTo(ring[0], ring[1]);
      for (let i = 2; i < ring.length; i += 2) shape.lineTo(ring[i], ring[i + 1]);
      shape.close();
    }
    scene.add(shape);
  }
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

/** Everything a pose sets, in the kit's pixels and radians; all zero is the stand of sheet 07. */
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
  /** 1 lays the whole figure on its back. */
  lie: number;
}
export const odinRest = (): OdinPose => ({
  farLeg: 0, nearLeg: 0, bob: 0, lean: 0, nod: 0, cloak: 0, handX: 0, handY: 0, spear: 0, slide: 0, lie: 0,
});

export class OdinDoll {
  /** Feet at the origin, facing +x, in world units. */
  readonly root = new SceneNode();
  readonly shadow = new ShapeNode().appendCircle(0, 0, 8, 2.9).fill(0, 0, 0, 96);
  /** The whole figure, turned as one when he lies down. */
  readonly figure = new SceneNode();
  private readonly legs = [layer('farLeg'), layer('nearLeg')];
  private readonly trunk = new SceneNode();
  private readonly body = layer('body');
  private readonly armRest = layer('armRest');
  private readonly sleeve = layer('sleeve');
  private readonly nearArm = layer('nearArm');
  private readonly cloak = layer('cloak');
  private readonly head = new SceneNode();
  private readonly spear = layer('spear');
  private readonly hand = layer('hand');
  private levelled: boolean | null = null;
  private last = '';
  private away = false;
  constructor() {
    this.head.add(layer('head')).add(layer('hair')).add(layer('beard')).add(layer('hat'));
    this.figure.add(this.legs[0]).add(this.legs[1]).add(this.trunk);
    this.root.add(this.shadow).add(this.figure);
    this.pose(odinRest());
  }
  /** Gungnir out of his hand while it flies, and back in it on its return. */
  spearAway(away: boolean): void {
    if (away === this.away) return;
    this.away = away;
    this.spear.opacity(away ? 0 : 255);
  }
  /** Sets every joint. A pose equal to the last one touches nothing. */
  pose(p: OdinPose): void {
    const key = `${p.farLeg}|${p.nearLeg}|${p.bob}|${p.lean}|${p.nod}|${p.cloak}|${p.handX}|${p.handY}|${p.spear}|${p.slide}|${p.lie}`;
    if (key === this.last) return;
    this.last = key;
    const { farHip, nearHip, hips, neck, hand, shoulder } = kit.pivots,
      lie = -1.5 * p.lie;
    this.figure.transform([
      unit * Math.cos(lie), -unit * Math.sin(lie), 0, unit * Math.sin(lie), unit * Math.cos(lie), -2.4 * p.lie, 0, 0, 1,
    ]);
    this.shadow.transform([1 + 1.1 * p.lie, 0, -11 * p.lie, 0, 1, 0, 0, 0, 1]);
    this.legs[0].transform(turned(p.farLeg, farHip[0], farHip[1]));
    this.legs[1].transform(turned(p.nearLeg, nearHip[0], nearHip[1]));
    this.trunk.transform(about(p.lean, hips[0], hips[1], 0, p.bob));
    this.head.transform(about(p.nod, neck[0], neck[1]));
    this.cloak.transform(about(p.cloak, shoulder[0] - 60, shoulder[1]));
    // At rest the standing drawing's own sleeve; once the hand moves, the kit's whole sleeve from hand to shoulder.
    const moved = p.handX !== 0 || p.handY !== 0,
      hx = hand[0] + p.handX,
      hy = hand[1] + p.handY,
      level = Math.abs(p.spear) > 0.5;
    if (this.armRest.alpha !== (moved ? 0 : 255)) this.armRest.opacity(moved ? 0 : 255);
    if (this.sleeve.alpha !== (moved ? 255 : 0)) this.sleeve.opacity(moved ? 255 : 0);
    if (moved) this.sleeve.transform(turned(Math.atan2(shoulder[0] - hx, hy - shoulder[1]), hx, hy));
    // Upright, Gungnir stands before the hat as drawn; levelled, its butt passes behind the cloak.
    if (level !== this.levelled) {
      this.levelled = level;
      this.trunk.children = level
        ? [this.body, this.sleeve, this.armRest, this.nearArm, this.spear, this.cloak, this.head, this.hand]
        : [this.body, this.sleeve, this.armRest, this.nearArm, this.cloak, this.head, this.spear, this.hand];
      this.trunk.version++;
    }
    const c = Math.cos(p.spear),
      s = Math.sin(p.spear);
    // The shaft runs up from the grip: sliding it toward the point moves it along its own line.
    this.spear.transform([c, -s, hx + s * p.slide, s, c, hy - c * p.slide, 0, 0, 1]);
    this.hand.transform([1, 0, hx, 0, 1, hy, 0, 0, 1]);
  }
  /**
   * His outline as posed, for the ghost behind trees and peaks: hat, cloaked body and beard as one shape, two legs
   * and, while it is in his hand, Gungnir. `place` is the root's place on the screen. Returns the head's disc.
   */
  ghost(draft: Draft, place: Affine): { x: number; y: number; r: number } {
    const base = times(place, affineOf(this.figure.matrix)),
      trunk = times(base, affineOf(this.trunk.matrix));
    draft.trace(ghostBody, trunk);
    for (const leg of this.legs) draft.trace(ghostLeg, times(base, affineOf(leg.matrix)));
    if (!this.away) draft.trace(ghostSpear, times(trunk, affineOf(this.spear.matrix)));
    const [hx, hy] = ghostHead;
    return { x: trunk[0] * hx + trunk[1] * hy + trunk[2], y: trunk[3] * hx + trunk[4] * hy + trunk[5], r: 62 * Math.hypot(trunk[0], trunk[3]) };
  }
  /** How many paint nodes the doll is made of. */
  get nodes(): number {
    const count = (node: SceneNode | ShapeNode): number =>
      node instanceof SceneNode ? 1 + node.children.reduce((sum, child) => sum + count(child as SceneNode | ShapeNode), 0) : 1;
    return count(this.root);
  }
}

// The ghost's outlines in the kit's pixels: the body in the trunk's space (facing +x, the cloak behind), a leg about
// its hip, the shaft about the grip.
const ghostBody = new Trace()
    .moveTo(-165, -345)
    .cubicTo(-110, -362, -60, -372, -40, -372)
    .cubicTo(-38, -450, -20, -530, 8, -534)
    .cubicTo(40, -530, 52, -450, 56, -372)
    .cubicTo(100, -370, 150, -360, 170, -345)
    .cubicTo(150, -335, 120, -332, 100, -330)
    .cubicTo(110, -280, 116, -150, 108, -42)
    .cubicTo(40, -32, -110, -32, -174, -40)
    .cubicTo(-160, -150, -150, -260, -122, -333)
    .close(),
  ghostLeg = new Trace().moveTo(8, 0).lineTo(14, 138),
  ghostSpear = new Trace().moveTo(0, -spearPoint).lineTo(0, spearButt),
  ghostHead = [16, -400] as const;
const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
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
/** The cast of Gungnir: the empty hand follows through toward the throw and comes back to his side over `age` seconds. */
export const throwSeconds = 0.35;
export function odinThrow(p: OdinPose, age: number): OdinPose {
  const t = Math.min(1, Math.max(0, age / throwSeconds)),
    out = 1 - smooth(t);
  p.handX = 48 * out + 0.01;
  p.handY = -40 * out;
  p.lean += 0.1 * out;
  p.farLeg += 0.25 * out;
  p.nearLeg -= 0.3 * out;
  p.bob += 6 * out;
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
