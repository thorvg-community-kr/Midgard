// The World Tree at the founding shore. Midgard lies in the tree's crown, as the old picture of the world held in
// its branches has it, so what the player sees is never the trunk: one mighty branch surges up out of the dark
// tarn off the beach, climbs and spreads to the right out of view, with a great fork and sprays of leaves. The land's
// meter is on it: the first tree child's hanging gold leaf and one spray of gold for each place purified; round the
// coasts the wreath (world-wreath.ts) carries the rest. The limbs are drawn by branch-shape.ts in the proportions of
// Codex's crown branch kit (round 4, sheet G), and so is the small wood that carries the leaves; the leaves themselves
// are traced from that kit by studies/world-tree/bake-wreath.py. No bare twig is drawn.
import { palette } from '../../content/src/midgard-palette';
import { point, project, type Point } from '../../engine/src/geometry';
import { isWater, Terrain } from '../../engine/src/world-types';
import { playArea } from '../../engine/src/play-area';
import type { WorldMap } from '../../engine/src/world-map';
import { f32, hash01 } from '../../engine/src/numeric';
import { boughSprays, worldTreeFoot, type BoughGrowth } from '../../engine/src/world-tree-bough';
import { browOf } from '../../engine/src/brow-shape';
/** How much larger the branch is drawn where it rises beyond Ymir's brow. */
export const browTreeGrand = 1.35, browTreeNarrow = 0.5;
/** Map 2's branch (the user, 2026-12-05: "Yes, make it smaller."), so the whole of it reads as a backdrop from the right end. */
export const sideTreeGrand = 0.8;
/** How much larger than the wood Map 2's leaves are drawn, so they stay legible on the smaller branch. */
const sideLeaves = 1.5;
import { SceneNode, ShapeNode, type PaintNode } from './paint';
import { bakedShapes, stirBough, type BoughLeaf } from './world-tree-bough';
import { crotch, inLimb, paintLimb, paintTwigs, sampleSpine, throughKnots, type SpineSample, type Twig } from './branch-shape';
import { sprayDrop, sprayKept, sprayPaths, spraySize, stalksOf, type LeafPart } from './world-tree-bough';
import kit from './assets/world-wreath.json';
import type { Town } from '../../engine/src/town';
import { particlesOf } from './particles/particle-system';
import type { WorldRendererState } from './world-renderer-state';

/** How far the branch reaches above where it rises from the sea: past the top of any view of the map. */
export const worldTreeHeight = 2800;
/** How far the branch reaches to either side of where it rises, and below it. */
const reach = { left: 400, right: 1500, below: 200 };
/**
 * Like a roof lifted over a figure who walks under it: while Odin stands behind the branch, all of it is a flat
 * see-through silhouette, so what stands behind it can be seen and pointed at.
 */
export const veilRules = {
  /** How far round the branch's outline, on the screen, Odin still counts as behind it. */
  margin: 28,
  /** The silhouette's opacity of 255. */
  opacity: 64,
  /** Seconds to change. */
  ease: 0.33,
  /** Map 2: how much of its main limb, from the water, can stand in front of Odin. */
  rising: 0.3,
};
interface Limb {
  chain: Point[];
  width: (u: number) => number;
  fissures: number;
}
const P = point;
/**
 * The branch about the middle of the dark tarn it rises from (world pixels, y down). The user, 2026-11-29: "At the
 * very start area, in that part of the sea, there is a part that looks like a big hole... leaving some room, about
 * that size, I want the feeling of the branch surging up from there. But the branch should be one that spreads to the
 * right, so that it does not get in the way in the game." So the limb comes up out of the deep and climbs up and to
 * the right out of view; a great fork leaves it low, runs right over the sea and climbs out of view farther east; the
 * leaves hang over the water, never over the beach or the meadow.
 */
/**
 * The water round the limb where it rises: the near curve of its surface cuts the wood, so the limb comes up out of the
 * deep with nothing round it. The user had the ring of foam that lay round it removed on 2026-11-29: "There's something
 * like a circular band around Yggdrasil; remove it."
 */
const surface = { rx: 219, ry: 73.5 },
  /** Map 2's: narrower, so the water's curve round the slimmer limb reads as a curve, never a sawn edge. */
  leftSurface = { rx: 175, ry: 52 };
/** The ground the foot is taken to cover, with room to spare (`branchCovers`). */
const footRoom = { rx: 240, ry: 84 };
/**
 * The branch's layout for a lift: 1 is its full climb; less draws the stretch over the bay flatter (only the first
 * 600 px above the water are pressed down), for a shore whose far side lies close, so it never lies over that land.
 */
/** A spray's socket: where its stalk is set, mirrored or not, its turn, and on Map 2 the way its stalk runs. */
interface Spray {
  at: Point;
  mirror?: boolean;
  turn: number;
  dir?: Point;
}
/** How far off its limb's growth a Map 2 spray is turned, in radians. */
const twigLean = 0.6;
function layoutFor(lift: number, narrow = 1, upright = false, left = false): {
  main: Limb; fork: Limb; low: Limb; sprays: Spray[]; pendantAt: Point; pendant?: Spray; upright: boolean; left: boolean;
} {
  if (left) return leftLayout();
  if (upright) return uprightLayout();
  // Narrowed, the arc runs out less far over the water before it climbs: it surges up nearer its foot.
  const P = (x: number, y: number) => point(x > 0 ? x * narrow : x, y >= 0 ? y : y > -600 ? y * lift : y + 600 * (1 - lift));
  const main: Limb = {
      chain: [
        P(-110, 110), P(-30, -60), P(120, -190), P(330, -230),
        P(540, -270), P(780, -260), P(960, -300),
        P(1100, -330), P(1180, -900), P(1300, -2800),
      ],
      // Thickest where it breaks out of the sea; it swells and narrows a little along its length, as grown wood does.
      width: (u) => (u < 0.2 ? 260 - 130 * (u / 0.2) ** 0.7 : 130 - 30 * ((u - 0.2) / 0.8)) * (1 + 0.06 * Math.sin(u * 29) + 0.04 * Math.sin(u * 53 + 1)),
      fissures: 14,
    },
    /** The fork: it leaves the arc over the open sea to the east and climbs out of view. */
    fork: Limb = {
      chain: [P(760, -280), P(860, -420), P(1000, -520), P(1080, -700), P(1160, -900), P(1080, -1800), P(1150, -2800)],
      width: (u) => (120 - 50 * u) * (1 + 0.07 * Math.sin(u * 23)),
      fissures: 6,
    },
    /** A low limb that leaves the foot and runs out to the right just over the water, carrying the meter's leaves. */
    low: Limb = {
      chain: [P(60, -60), P(200, -50), P(320, -40), P(480, -36), P(620, -40), P(720, -70), P(840, -110)],
      width: (u) => (78 - 58 * u) * (1 + 0.08 * Math.sin(u * 17)),
      fissures: 4,
    };
  /**
   * Where the leaves hang: the first tree child's leaf from the low limb over open water in front of the rising wood,
   * then eight sprays along the low limb (one a place purified), then eight higher on the arc and the fork for the
   * second half of the game.
   */
  const pendantAt = P(150, -30);
  const sprays: Spray[] = [
    { at: P(200, -40), turn: 0.5 },
    { at: P(-110, -40), turn: 0.5 },
    { at: P(120, -150), turn: -0.45 },
    { at: P(300, -35), turn: 0.5 },
    { at: P(-90, -170), turn: -0.4 },
    { at: P(240, -90), turn: -0.35 },
    { at: P(420, -30), turn: 0.45 },
    { at: P(-60, -10), turn: 0.3 },
    // Higher on the arc and the fork, two a place in the second half of the game.
    { at: P(450, -250), turn: 0.4 },
    { at: P(620, -270), turn: 0.45 },
    { at: P(800, -280), turn: 0.4 },
    { at: P(940, -300), turn: -0.4 },
    { at: P(1060, -560), turn: -0.3 },
    { at: P(1100, -800), turn: -0.4 },
    { at: P(880, -380), turn: -0.3 },
    { at: P(1180, -1000), turn: -0.5 },
  ];
  return { main, fork, low, sprays, pendantAt, upright: false, left: false };
}
/**
 * The same branch where it rises alone in the open sea beyond Ymir's brow: in the same wood, widths and sprays, it
 * climbs up and to the right from the water at once, where pressed down over the bay it lay as a flat slab with
 * every spray piled on its edge. The arching limb leaves it over the sea and the low limb runs out over the water.
 */
function uprightLayout() {
  const P = point,
    earlier = layoutFor(1),
    main: Limb = {
      ...earlier.main,
      chain: [P(20, 110), P(30, -60), P(90, -190), P(200, -290), P(310, -385), P(390, -520), P(430, -760), P(470, -1100), P(560, -1800), P(680, -2800)],
    },
    fork: Limb = { ...earlier.fork, chain: [P(270, -360), P(400, -440), P(560, -470), P(700, -460), P(840, -440), P(960, -400), P(1090, -440)] },
    low: Limb = earlier.low;
  // Along the low limb, the arching limb and the leader, never to the left of the foot, where the shore lies.
  const sprays: Spray[] = [
    { at: P(230, -50), turn: 0.5 },
    { at: P(150, -260), turn: -0.45 },
    { at: P(330, -45), turn: 0.5 },
    { at: P(480, -40), turn: 0.45 },
    { at: P(250, -340), turn: -0.4 },
    { at: P(600, -45), turn: 0.5 },
    { at: P(720, -75), turn: 0.45 },
    { at: P(80, -120), turn: 0.3 },
    { at: P(430, -440), turn: 0.4 },
    { at: P(600, -470), turn: 0.45 },
    { at: P(780, -455), turn: 0.4 },
    { at: P(900, -430), turn: -0.4 },
    { at: P(420, -680), turn: -0.3 },
    { at: P(450, -940), turn: -0.4 },
    { at: P(1020, -420), turn: 0.4 },
    { at: P(500, -1250), turn: -0.5 },
  ];
  return { main, fork, low, sprays, pendantAt: P(150, -30), upright: true, left: false };
}
/**
 * Map 2's branch (the user, 2026-12-05: "this time they stretch to the LEFT, so that it shows as a background"): it
 * climbs from the cove up the strip of sea beside the shore, leaning toward it, and over the range above the valley's
 * right end it sweeps left; the fork climbs out of view from that sweep and the low limb reaches left toward the beach.
 * Only the wood is laid the other way: its lit side and shade are worked out from the curve, so the light still comes
 * from the left. The sprays over the strip of sea hang to the right, those on the sweep to the left.
 */
function leftLayout() {
  const P = point,
    earlier = layoutFor(1),
    main: Limb = {
      ...earlier.main,
      // Slimmer than the kit where it rises, so it is no wider at the water than the limb above it.
      width: (u) => earlier.main.width(u) * (0.62 + 0.38 * Math.min(1, u / 0.3)),
      // Knots the limb passes through (`throughKnots`), not a chain of cubics' control points. It leans left all the way
      // from the water, never straight up or to the right, so its shaded side (`under`, the side facing down the screen)
      // never swaps edges on the way: a swap was the seam that cut the foot from the stem.
      chain: throughKnots([P(62, 110), P(48, -60), P(25, -200), P(-5, -340), P(-45, -480), P(-110, -620), P(-200, -730), P(-330, -810), P(-500, -870), P(-690, -970), P(-860, -1180), P(-990, -1600), P(-1100, -2800)]),
    },
    fork: Limb = { ...earlier.fork, chain: throughKnots([P(-330, -810), P(-355, -950), P(-380, -1150), P(-410, -1400), P(-450, -1900), P(-490, -2800)]) },
    low: Limb = { ...earlier.low, chain: throughKnots([P(10, -50), P(-30, -46), P(-65, -54), P(-92, -74)]), width: (u) => (60 - 52 * u) * (1 + 0.08 * Math.sin(u * 17)) };
  // Each spray leaves its limb forward (the user, 2026-12-05: "The branches I mean are the SMALL TWIGS" growing the
  // reverse way): turned `twigLean` off the limb's growth at its socket, to the side `side` (1 up and outward on the
  // rise and the sweep, -1 down), and the kit laid mirrored or not so its side stalks fan to the upper side.
  const along = (limb: Limb, near: Point, side: number): Spray => {
    const s = sampleSpine(limb.chain, 14).reduce((a, b) => (Math.hypot(b.at.x - near.x, b.at.y - near.y) < Math.hypot(a.at.x - near.x, a.at.y - near.y) ? b : a)),
      k = side * twigLean, d = P(s.dir.x * Math.cos(k) - s.dir.y * Math.sin(k), s.dir.x * Math.sin(k) + s.dir.y * Math.cos(k));
    return d.x >= 0 ? { at: s.at, turn: Math.atan2(d.y, d.x), dir: d } : { at: s.at, mirror: true, turn: -Math.atan2(-d.y, -d.x), dir: d };
  };
  const sprays: Spray[] = [
    along(main, P(40, -150), 1), along(main, P(25, -260), 1), along(main, P(45, -90), 1), along(main, P(-10, -380), 1),
    along(main, P(30, -200), 1), along(main, P(-60, -520), 1), along(main, P(35, -120), 1), along(main, P(-30, -450), 1),
    along(main, P(-260, -780), 1), along(main, P(-450, -860), -1), along(main, P(-600, -910), 1), along(main, P(-760, -1030), -1),
    along(fork, P(-360, -1050), -1), along(fork, P(-390, -1300), 1), along(main, P(-900, -1250), 1), along(main, P(-990, -1600), -1),
  ];
  // The first leaf hangs forward off the low limb's tip end.
  const pendant = along(low, P(-25, -48), -1);
  return { main, fork, low, sprays, pendantAt: pendant.at, pendant, upright: true, left: true };
}
/** How a map has the branch drawn: how far its stretch over the bay climbs, and which sprays are turned up. */
export interface BranchPlan {
  lift: number;
  /**
   * One bit a spray slot: that spray is flipped (stands up instead of hanging, or the other way), to keep off land;
   * bit 16 hangs the first leaf nearer the rising wood.
   */
  raised: number;
  /** How much larger than its kit the whole branch is drawn about its foot: 1, or more where it stands alone in the
   * open sea beyond Ymir's brow (the user, 2026-12-01: "make it more magnificent"). */
  grand?: number;
  /** How far the arc runs out to the right before it climbs, a share of the kit's: less beside Ymir's brow, so its
   * climb stands in view of the shore it rises off. */
  narrow?: number;
  /** Risen straight up from the water at once (`uprightLayout`), beyond Ymir's brow. */
  upright?: boolean;
  /** Map 2: its crown spreads to the left over the range above the valley's right end (`leftLayout`). */
  left?: boolean;
}
type Layout = ReturnType<typeof layoutFor> & { about: { limb: Limb; samples: SpineSample[] }[] };
const layouts = new Map<string, Layout>();
/** The layout for a plan, with every limb's samples about (0, 0) for telling what lies behind or under it. */
function layout(plan: BranchPlan): Layout {
  const key = `${plan.lift}:${plan.raised}:${plan.narrow ?? 1}:${!!plan.upright}${plan.left ? ':left' : ''}`;
  let found = layouts.get(key);
  if (!found) {
    const made = layoutFor(plan.lift, plan.narrow ?? 1, plan.upright, plan.left),
      sprays = made.sprays.map((spray, i) =>
        // A flipped spray hangs where it stood or stands where it hung.
        plan.raised & (1 << i) && !spray.dir
          ? spray.turn < 0
            ? { ...spray, at: P(spray.at.x, spray.at.y + 40), turn: 0.5 }
            : { ...spray, at: P(spray.at.x, spray.at.y - 70), turn: -0.55 }
          : spray,
      );
    // Bit 16 hangs the first leaf nearer the rising wood, where its own place would reach land.
    const pendantAt = plan.raised & (1 << 16) ? P(-60, made.pendantAt.y - 20) : made.pendantAt;
    found = { ...made, sprays, pendantAt, about: [made.main, made.fork, made.low].map((limb) => ({ limb, samples: placed(P(0, 0), limb) })) };
    layouts.set(key, found);
  }
  return found;
}
const fullPlan: BranchPlan = { lift: 1, raised: 0 };
/** The limbs (samples about the foot) and sprays a plan draws, and the stalks of each spray: for the studies. */
export function branchTwigs(plan: BranchPlan): { limbs: SpineSample[][]; sprays: { slot: number; at: Point; stalks: Twig[] }[] } {
  const shape = layout(plan);
  return {
    limbs: shape.about.map((a) => a.samples),
    sprays: shape.sprays.map((spray, slot) => {
      const size = leafSize * spraySize(slot) * (plan.left ? sideLeaves : 1), set = { wide: size * (spray.mirror ? -1 : 1), high: size, turn: spray.mirror ? -spray.turn : spray.turn };
      return { slot, at: spray.at, stalks: stalksOf('spray-gold', spray.at, set, sprayDrop(slot)) };
    }),
  };
}
/** How big the kit's sprays and hanging leaf are drawn against the branch. */
const leafSize = 0.45;
const half = boughSprays / 2;
/** Which leaves are out for a growth: the hanging leaf, and the sprays in their order of opening. */
function wornSprays(growth: BoughGrowth): { slot: number; leaf: number }[] {
  const near = Math.min(boughSprays, growth.sprays),
    far = Math.max(0, Math.min(boughSprays, (growth.sprays - half) * 2)),
    out: { slot: number; leaf: number }[] = [];
  for (let i = 0; i < near; ++i) out.push({ slot: i, leaf: 1 + i });
  for (let i = 0; i < far; ++i) out.push({ slot: boughSprays + i, leaf: 1 + half + Math.floor(i / 2) });
  // Only some of them, and those sparsely leaved (`sprayDensity`).
  return out.filter(({ slot }) => sprayKept(slot));
}
/** A golden leaf adrift: where it falls, how long one fall and the wait before the next take. */
interface Drift {
  x: number;
  from: number;
  fall: number;
  every: number;
  phase: number;
}
export interface WorldTree {
  /** All of it, shown only while it is in the view. */
  body: SceneNode;
  /** The branch as painted, and its flat silhouette for when Odin is behind it. */
  upper: SceneNode;
  veil: SceneNode;
  /** What of it can be pointed at while it is solid. */
  solid: SceneNode[];
  /** Where it rises out of the sea: the middle of the dark tarn off the founding shore. */
  base: Point;
  /** How it is drawn on this map (`branchPlan`). */
  plan: BranchPlan;
  leaves: BoughLeaf[];
  drifts: Drift[];
  /** 0 solid, 1 see-through, and when it was last eased. */
  lifted: number;
  stirred: number;
  /** Whether it was in the view when last stirred. */
  seen: boolean;
  /** Its pieces with the world box each is drawn in: one off the screen is left out of the scene. */
  parts?: TreePart[];
}
interface TreePart {
  node: PaintNode;
  left: number;
  top: number;
  right: number;
  bottom: number;
}
/** How far a leaf is drawn from its outline as it opens and swings in the wind. */
const leafSwing = 40;
/** The box of every point of a node's outlines, transforms aside: a cubic lies within its control points. */
function outlineBox(node: PaintNode, box: TreePart): void {
  if (node instanceof SceneNode) for (const child of node.children) outlineBox(child, box);
  else if (node instanceof ShapeNode)
    for (const command of node.commands)
      for (let i = 1; i + 1 < command.length && command[0] !== 'R' && command[0] !== 'E'; i += 2) {
        const x = command[i] as number,
          y = command[i + 1] as number;
        box.left = Math.min(box.left, x);
        box.right = Math.max(box.right, x);
        box.top = Math.min(box.top, y);
        box.bottom = Math.max(box.bottom, y);
      }
}
/** Every outline of the branch as its own part, and each leaf whole with room for its swing. */
function treeParts(body: SceneNode, leaves: readonly BoughLeaf[]): TreePart[] {
  const parts: TreePart[] = [],
    swinging = new Set<PaintNode>(leaves.map((leaf) => leaf.node));
  const visit = (node: PaintNode) => {
    const leaf = swinging.has(node);
    if (node instanceof SceneNode && !leaf) {
      // Only an untransformed group is looked into: its outlines are drawn where they are written.
      if (node.matrix.every((v, i) => v === (i % 4 === 0 ? 1 : 0))) for (const child of node.children) visit(child);
      return;
    }
    const part: TreePart = { node, left: Infinity, top: Infinity, right: -Infinity, bottom: -Infinity };
    outlineBox(node, part);
    if (!(part.left <= part.right)) return;
    if (leaf) {
      part.left -= leafSwing;
      part.right += leafSwing;
      part.top -= leafSwing;
      part.bottom += leafSwing;
    }
    parts.push(part);
  };
  for (const child of body.children) visit(child);
  return parts;
}
const placed = (base: Point, limb: Limb): SpineSample[] =>
  sampleSpine(
    limb.chain.map((p) => P(base.x + p.x, base.y + p.y)),
    14,
  );
/**
 * Where the wood shows above the sea: everything above the water's surface round the foot, so the rising limb is cut
 * by the water's own curve and seems to come up out of the deep. Toward the limb's left edge the water line bends up
 * to meet that edge along it (`rising` is the limb's lit edge from the foot up), so no point of wood is left there.
 */
function aboveSea(base: Point, rising: readonly Point[], { rx, ry } = surface): ShapeNode {
  const cx = base.x,
    cy = base.y,
    k = 0.5523,
    shape = new ShapeNode().fill(255, 255, 255, 255),
    kept = (p: Point) => p.y < cy || ((p.x - cx) / rx) ** 2 + ((p.y - cy) / ry) ** 2 < 1,
    out = rising.findIndex((p, i) => i > 0 && kept(p) && !kept(rising[i - 1]));
  shape.moveTo(f32(cx - 4000), f32(cy - 6000)).lineTo(f32(cx + 4000), f32(cy - 6000)).lineTo(f32(cx + 4000), f32(cy));
  shape.lineTo(f32(cx + rx), f32(cy));
  // The near half of the water's ellipse, right to left.
  shape.cubicTo(f32(cx + rx), f32(cy + ry * k), f32(cx + rx * k), f32(cy + ry), f32(cx), f32(cy + ry));
  if (out < 0) {
    shape.cubicTo(f32(cx - rx * k), f32(cy + ry), f32(cx - rx), f32(cy + ry * k), f32(cx - rx), f32(cy));
    return shape.lineTo(f32(cx - 4000), f32(cy)).close();
  }
  // From the bottom of the curve to a point a little up the left edge, arriving along the edge.
  let i = out,
    up = 0;
  while (i + 1 < rising.length && up < waterRound) up += Math.hypot(rising[i + 1].x - rising[i].x, rising[i + 1].y - rising[i].y), ++i;
  const meet = rising[i],
    along = Math.hypot(rising[i].x - rising[i - 1].x, rising[i].y - rising[i - 1].y) || 1,
    dx = (rising[i].x - rising[i - 1].x) / along,
    dy = (rising[i].y - rising[i - 1].y) / along,
    span = Math.hypot(meet.x - cx, meet.y - cy - ry) * 0.5;
  shape.cubicTo(f32(cx - rx * k * 0.8), f32(cy + ry), f32(meet.x - dx * span), f32(meet.y - dy * span), f32(meet.x), f32(meet.y));
  return shape.lineTo(f32(cx - 4000), f32(meet.y)).lineTo(f32(cx - 4000), f32(cy - 6000)).close();
}
/** How far up the rising limb's left edge the water line comes to meet it, in world pixels. */
const waterRound = 28;
/**
 * The limbs, back to front: the fork and the low limb under the rising sweep, whose outline is filled out where they
 * leave it so the three are one grown form. With `tone`, flat.
 */
function limbs(into: SceneNode, base: Point, { main, fork, low, left }: Layout, tone?: readonly number[]): void {
  const draw = (target: SceneNode, limb: Limb, seed: number, water = false, rises = false) => {
    const samples = placed(base, limb),
      // A limb that runs out low just over the sea has its shadow and a lip of foam on the water under it.
      lowest = samples.reduce((a, b) => (b.at.y > a.at.y ? b : a)),
      on: [number, number][] = water ? [[Math.max(0, lowest.u - 0.25), Math.min(1, lowest.u + 0.25)]] : [],
      // Map 2's limb surging up from the water has the water's shadow and foam round it where it breaks the surface.
      surface = rises ? samples.find((x) => x.at.y <= base.y + leftSurface.ry * 0.75)?.u : undefined;
    const shapes = paintLimb(samples, limb.width, {
      material: 'bark', fissures: limb.fissures, seed, tone,
      water: (water || surface !== undefined) && !tone ? { on, dips: surface !== undefined ? [surface] : [] } : undefined,
    });
    for (const shape of shapes) target.add(shape);
    return { samples, shapes };
  };
  // The fork and the low limb leave the rising wood: drawn first, their heels lie under it.
  const forked = draw(into, fork, 3),
    lowered = draw(into, low, 5, true),
    rising = new SceneNode(),
    { samples, shapes } = draw(rising, main, 7, false, left),
    // Map 2: the water's shadow and foam round the rising limb lie on the sea under it, not clipped with the wood.
    wet = left && !tone ? shapes.splice(0, 2) : [],
    [lit, shade] = tone ? [shapes[0], shapes[0]] : shapes;
  if (wet.length) {
    rising.children = rising.children.filter((c) => !wet.includes(c as ShapeNode));
    for (const w of wet) into.add(w);
  }
  // The fork leaves the arc's lit upper edge with its own lit side, the low limb its shaded underside with its own.
  crotch(lit, samples, main.width, forked.samples, fork.width, -1, fork.width(0) * 0.4);
  crotch(shade, samples, main.width, lowered.samples, low.width, 1, low.width(0) * 0.4);
  const litEdge = samples.filter((x) => x.u < 0.2).map((x) => {
    const w = main.width(x.u) / 2,
      n = P(-x.dir.y, x.dir.x),
      // The water line meets the limb's left edge: on Map 2's left-leaning limb that is its shaded one.
      down = left ? (n.x > 0 ? 1 : -1) : n.y > 0.05 || (Math.abs(n.y) <= 0.05 && n.x > 0) ? 1 : -1;
    return P(x.at.x - n.x * down * w, x.at.y - n.y * down * w);
  });
  into.add(rising.clip(aboveSea(base, litEdge, left ? leftSurface : surface)));
}
/**
 * One of the kit's sprays or the hanging leaf, its stalk set on `at`, turned and mirrored: the stalks as small limbs
 * (`stalksOf`), then the kit's leaves.
 */
function leafAt(into: SceneNode, part: LeafPart, at: Point, mirror: boolean, turn: number, tone?: readonly number[], slot = -1, boost = 1): SceneNode {
  const node = new SceneNode(),
    size = (slot < 0 ? leafSize : leafSize * spraySize(slot)) * boost,
    drop = slot < 0 || part === 'first-leaf' ? [] : sprayDrop(slot),
    set = { wide: size * (mirror ? -1 : 1), high: size, turn: mirror ? -turn : turn },
    paths = part === 'first-leaf' ? kit[part].leaves : sprayPaths(part, kit[part].leaves, drop);
  for (const shape of paintTwigs(stalksOf(part, at, set, drop), 'bark', tone)) node.add(shape);
  bakedShapes(node, paths, f32(at.x), f32(at.y), set, tone);
  into.add(node);
  return node;
}
/**
 * Paints the branch rising out of the sea at `base` (`worldTreeFoot`). Leaves beyond `shown` (how
 * many the player has seen) open from `seconds` on.
 */
export function paintWorldTree(objects: SceneNode, base: Point, growth: BoughGrowth, shown = -1, seconds = 0, plan = fullPlan): WorldTree {
  const steps = paintWorldTreeSteps(objects, base, growth, shown, seconds, plan);
  for (;;) {
    const step = steps.next();
    if (step.done) return step.value;
  }
}
/** `paintWorldTree` a limb or a spray a step, so a first drawing can be built over several frames. */
export function* paintWorldTreeSteps(objects: SceneNode, base: Point, growth: BoughGrowth, shown = -1, seconds = 0, plan = fullPlan): Generator<void, WorldTree> {
  const body = grown(new SceneNode(), base, plan),
    veil = new SceneNode(),
    upper = new SceneNode(),
    leaves: BoughLeaf[] = [],
    drifts: Drift[] = [],
    at = (p: Point) => P(base.x + p.x, base.y + p.y);
  objects.add(body);
  body.add(veil).add(upper);
  const shape = layout(plan),
    { sprays, pendantAt } = shape,
    boost = shape.left ? sideLeaves : 1;
  limbs(upper, base, shape);
  yield;
  limbs(veil, base, shape, palette.bark.lit);
  yield;
  const open = (index: number, node: SceneNode, pivot: Point, swing: number, mirror: boolean) =>
    leaves.push({ node, pivot, phase: index * 1.9 + (mirror ? 0.8 : 0), swing: mirror ? -swing : swing, opened: shown >= 0 && index >= shown ? seconds : -1 });
  for (const { slot, leaf } of wornSprays(growth)) {
    const socket = sprays[slot],
      p = at(socket.at);
    open(leaf, leafAt(upper, 'spray-gold', p, !!socket.mirror, socket.turn, undefined, slot, boost), p, 1, !!socket.mirror);
    leafAt(veil, 'spray-gold', p, !!socket.mirror, socket.turn, palette.bark.lit, slot, boost);
    yield;
  }
  // The first tree child's leaf hangs on its own stalk from the low bend, against open water.
  if (growth.leaf) {
    const p = at(pendantAt);
    const hang = shape.pendant ?? { mirror: false, turn: 0.2 };
    open(0, leafAt(upper, 'first-leaf', p, !!hang.mirror, hang.turn, undefined, -1, boost), p, 2.2, !!hang.mirror);
    leafAt(veil, 'first-leaf', p, !!hang.mirror, hang.turn, palette.bark.lit, -1, boost);
  }
  veil.opacity(0);
  // A few golden leaves come down past the branch now and then (`driftGoldLeaves`).
  const count = growth.leaf ? 2 + Math.ceil(wornSprays(growth).length / 3) : 0;
  for (let i = 0; i < count; i++)
    drifts.push({
      x: (hash01(i, 11, 3) - 0.35) * 900 * (plan.left ? -1 : 1),
      from: 120 + hash01(i, 5, 7) * 260,
      fall: 16 + hash01(i, 2, 9) * 8,
      every: 38 + hash01(i, 8, 1) * 44,
      phase: hash01(i, 4, 6) * 80,
    });
  return { body, upper, veil, solid: [upper], base, plan, leaves, drifts, lifted: 0, stirred: -1, seen: false };
}
/**
 * The branch's flat silhouette in one tone, as the veil is cut, for its shadow on the water (`branchMatrix` lays it
 * down along the light).
 */
export function paintBranchSilhouette(outer: SceneNode, base: Point, growth: BoughGrowth, plan: BranchPlan, tone: readonly number[]): void {
  const into = grown(new SceneNode(), base, plan),
    shape = layout(plan),
    at = (p: Point) => P(base.x + p.x, base.y + p.y);
  limbs(into, base, shape, tone);
  for (const { slot } of wornSprays(growth)) {
    const socket = shape.sprays[slot];
    leafAt(into, 'spray-gold', at(socket.at), !!socket.mirror, socket.turn, tone, slot, shape.left ? sideLeaves : 1);
  }
  if (growth.leaf) leafAt(into, 'first-leaf', at(shape.pendantAt), !!shape.pendant?.mirror, shape.pendant?.turn ?? 0.2, tone, -1, shape.left ? sideLeaves : 1);
  outer.add(into);
}
/** A node drawn `plan.grand` times its size about the branch's foot. */
function grown(node: SceneNode, base: Point, plan: BranchPlan): SceneNode {
  const g = plan.grand ?? 1;
  return g === 1 ? node : node.transform([g, 0, base.x * (1 - g), 0, g, base.y * (1 - g), 0, 0, 1]);
}
/** A screen point about the foot, in the branch's own measure. */
const about = (base: Point, p: Point, plan: BranchPlan): Point => P((p.x - base.x) / (plan.grand ?? 1), (p.y - base.y) / (plan.grand ?? 1));
/**
 * Whether a figure whose foot is drawn at `at` stands behind the branch: farther off than where it rises from the
 * water, with its body within the outline of a limb.
 */
export function behindWorldTree(base: Point, at: Point, plan = fullPlan): boolean {
  if (at.y >= base.y) return false;
  const body = [about(base, P(at.x, at.y - 8), plan), about(base, P(at.x, at.y - 36), plan)];
  // Map 2: the sweep and the fork arch behind the valley as its backdrop, so only the wood rising from the water beside
  // the shore can stand in front of him, and only once it covers his body.
  if (plan.left) {
    const { main } = layout(plan), rising = layout(plan).about.find((a) => a.limb === main)!.samples.filter((x) => x.u < veilRules.rising);
    return body.every((p) => inLimb(rising, main.width, p, 0));
  }
  return layout(plan).about.some(({ limb, samples }) => body.some((p) => inLimb(samples, limb.width, p, veilRules.margin)));
}
/**
 * The wind in the leaves, the leaves adrift, and the veil: `behind` says that Odin stands behind the branch.
 * Nothing is drawn while the branch is out of `view`.
 */
export function stirWorldTree(
  tree: WorldTree,
  wind: number,
  seconds: number,
  still: boolean,
  view: { x: number; y: number; zoom: number },
  width: number,
  height: number,
  behind = false,
): void {
  const halfWide = width / 2 / view.zoom,
    halfHigh = height / 2 / view.zoom,
    [toLeft, toRight] = tree.plan.left ? [reach.right, reach.left] : [reach.left, reach.right],
    seen =
      view.x + halfWide > tree.base.x - toLeft * (tree.plan.grand ?? 1) &&
      view.x - halfWide < tree.base.x + toRight * (tree.plan.grand ?? 1) &&
      view.y + halfHigh > tree.base.y - worldTreeHeight * (tree.plan.grand ?? 1) &&
      view.y - halfHigh < tree.base.y + reach.below * (tree.plan.grand ?? 1);
  if ((tree.body.alpha !== 0) !== seen) tree.body.opacity(seen ? 255 : 0);
  tree.seen = seen;
  if (seen) {
    // Each piece is in the scene only while it reaches the view (with a margin for what comes in next).
    // The pieces' boxes are in the branch's own measure, about its foot (it is drawn `grand` times that).
    const margin = 64 / view.zoom,
      g = tree.plan.grand ?? 1,
      left = tree.base.x + (view.x - halfWide - margin - tree.base.x) / g,
      right = tree.base.x + (view.x + halfWide + margin - tree.base.x) / g,
      top = tree.base.y + (view.y - halfHigh - margin - tree.base.y) / g,
      bottom = tree.base.y + (view.y + halfHigh + margin - tree.base.y) / g;
    for (const part of (tree.parts ??= treeParts(tree.body, tree.leaves))) {
      const shown = part.right > left && part.left < right && part.bottom > top && part.top < bottom;
      if ((part.node.alpha !== 0) !== shown) part.node.opacity(shown ? 255 : 0);
    }
  }
  const step = tree.stirred < 0 || still ? 1 : Math.max(0, seconds - tree.stirred) / veilRules.ease,
    lifted = behind ? Math.min(1, tree.lifted + step) : Math.max(0, tree.lifted - step);
  tree.stirred = seconds;
  if (lifted !== tree.lifted || (tree.upper.alpha === 0) !== (lifted === 1)) {
    tree.lifted = lifted;
    // The whole branch changes at once: the painted one goes as its one flat tone comes.
    tree.upper.opacity(Math.round(255 * (1 - lifted)));
    tree.veil.opacity(Math.round(veilRules.opacity * lifted));
  }
  if (seen && lifted < 1) stirBough(tree.leaves, wind, seconds, still);
}

/**
 * The golden leaves coming down past the branch while it is in view: each one a stream of `gold-leaf` of its own
 * pace, falling from where it hangs to the water under it.
 */
export function driftGoldLeaves(s: WorldRendererState, town: Town, tree: WorldTree, heart: Point): void {
  if (!tree.seen || s.reducedMotion) return;
  const particles = particlesOf(s, town);
  tree.drifts.forEach((drift, i) =>
    particles.stream(`gold-leaf:${i}`, 'gold-leaf', 1 / drift.every, {
      foot: heart, dx: drift.x, dy: -drift.from, seed: i * 7 + 1, change: { speed: drift.from, life: drift.fall },
    }, s.view.zoom, town.climate().wind, -drift.phase / drift.every),
  );
}

/** The box a spray set on `at` can sweep: hanging ones reach down, standing ones up. */
function leafBox(at: Point, mirror: boolean | undefined, turn: number, margin: number, dir?: Point, first = false) {
  if (dir) {
    // Along the stalk it runs out the kit's length (the first leaf's own, shorter), and its leaves stand off either side.
    const reachOut = (first ? 120 : 390) * leafSize * 1.16 * sideLeaves, side = (first ? 40 : 70) * sideLeaves, ends = [at, P(at.x + dir.x * reachOut, at.y + dir.y * reachOut)],
      pts = ends.flatMap((e) => [P(e.x - dir.y * side, e.y + dir.x * side), P(e.x + dir.y * side, e.y - dir.x * side)]);
    const xs = pts.map((q) => q.x), ys = pts.map((q) => q.y);
    return { x0: Math.min(...xs) - margin, x1: Math.max(...xs) + margin, y0: Math.min(...ys) - margin, y1: Math.max(...ys) + margin };
  }
  const reachOut = 390 * leafSize * 1.16,
    x0 = mirror ? at.x - reachOut : at.x;
  return { x0: x0 - margin, x1: x0 + reachOut + margin, y0: at.y - (turn < 0 ? 130 : 30) - margin, y1: at.y + (turn < 0 ? 40 : 100) + margin };
}
const inBox = (q: Point, b: { x0: number; x1: number; y0: number; y1: number }) => q.x > b.x0 && q.x < b.x1 && q.y > b.y0 && q.y < b.y1;
/** Whether the wood of the branch (limbs, the water round its foot, the first leaf's stalk) covers `q`, about its foot. */
function woodCovers(shape: Layout, q: Point, margin: number): boolean {
  // What lies under the water's surface round the foot is not drawn.
  const shown = (samples: readonly SpineSample[]) => samples.filter((x) => x.at.y < footRoom.ry / 2);
  // The rising limb is cut by the water's near curve: below it nothing of it shows.
  const above = q.y < 0 || (q.x / surface.rx) ** 2 + (q.y / surface.ry) ** 2 < 1;
  if (shape.about.some(({ limb, samples }) => (limb !== shape.main || above) && inLimb(shown(samples), limb.width, q, margin))) return true;
  // Risen upright, nothing lies round its foot but the limb itself (no water is drawn there), so less is kept clear.
  const room = shape.upright ? footRoom.rx * 0.6 : footRoom.rx;
  if ((q.x / (room + margin)) ** 2 + (q.y / (footRoom.ry + margin)) ** 2 < 1) return true;
  return inBox(q, leafBox(shape.pendantAt, false, 0.2, margin, shape.pendant?.dir, true));
}
/**
 * Whether the branch, rising at `base`, covers the screen point `p`: its limbs, the water broken round its foot, and
 * the boxes of every leaf it can carry. What stands on the land must never be under it.
 */
export function branchCovers(base: Point, p: Point, margin = 0, plan = fullPlan): boolean {
  const shape = layout(plan),
    q = about(base, p, plan);
  return woodCovers(shape, q, margin) || shape.sprays.some((spray) => inBox(q, leafBox(spray.at, spray.mirror, spray.turn, margin, spray.dir)));
}
/**
 * How the branch is drawn on this map: the highest lift at which none of its wood lies over the land of the founding
 * shore round where it rises, and each spray that would lie over land flipped. Derived from the map.
 */
export function branchPlan(map: WorldMap): BranchPlan {
  const foot = worldTreeFoot(map);
  if (!foot) return fullPlan;
  // Map 2: its crown spreads left over the range and the land beyond, kept off only the ground walked in play.
  if (browOf(map)?.scale) {
    const grand = sideTreeGrand, base = project(foot.x, foot.y), area = playArea(map), walked: Point[] = [];
    for (let cell = 0; cell < area.inside.length; ++cell) {
      const x = cell % area.width, y = Math.floor(cell / area.width);
      if (!area.inside[cell] || isWater(map.at(x, y).terrain)) continue;
      const at = project(x + 0.5, y + 0.5);
      walked.push(P((at.x - base.x) / grand, (at.y - base.y) / grand));
    }
    const shape = layout({ lift: 1, raised: 0, upright: true, left: true });
    let raised = 0;
    shape.sprays.forEach((spray, i) => {
      if (walked.some((q) => inBox(q, leafBox(spray.at, spray.mirror, spray.turn, 0, spray.dir)))) raised |= 1 << i;
    });
    return { lift: 1, raised, grand, upright: true, left: true };
  }
  // Beyond Ymir's brow it rises alone in the open sea, drawn larger (`grand`); its land is measured at that size.
  const grand = browOf(map) ? browTreeGrand : 1,
    base = project(foot.x, foot.y),
    land = shoreAround(map, foot, 24 * grand).map((t) => {
      const at = project(t.x + 0.5, t.y + 0.5);
      return P((at.x - base.x) / grand, (at.y - base.y) / grand);
    });
  // Beyond the brow it rises upright when that keeps off the land; pressed down over the bay it lay as a flat slab.
  const upright = grand !== 1 && !land.some((q) => woodCovers(layout({ lift: 1, raised: 0, upright: true }), q, 0)),
    lifts = [1, 0.85, 0.7, 0.58, 0.46, 0.36, 0.26, 0.16, 0.08],
    narrow = grand === 1 || upright ? undefined : browTreeNarrow,
    lift = upright ? 1 : (lifts.find((l) => !land.some((q) => woodCovers(layout({ lift: l, raised: 0, narrow }), q, 0))) ?? lifts[lifts.length - 1]),
    shape = layout({ lift, raised: 0, narrow, upright });
  let raised = 0;
  shape.sprays.forEach((spray, i) => {
    if (land.some((q) => inBox(q, leafBox(spray.at, spray.mirror, spray.turn, 0, spray.dir)))) raised |= 1 << i;
  });
  if (land.some((q) => inBox(q, leafBox(shape.pendantAt, false, 0.2, 0)))) raised |= 1 << 16;
  return grand === 1 ? { lift, raised } : upright ? { lift, raised, grand, upright } : { lift, raised, grand, narrow };
}
/**
 * The tiles of the founding shore round `foot` that the branch must keep off: land within 24 tiles that belongs to
 * a stretch of land of a dozen tiles or more (a lone sea stack or the old anchorage's rock may lie under it).
 */
export function shoreAround(map: WorldMap, foot: Point, within = 24): Point[] {
  const w = map.width(),
    h = map.height(),
    land = (x: number, y: number) => x >= 0 && y >= 0 && x < w && y < h && map.at(x, y).terrain !== Terrain.Sea && map.at(x, y).terrain !== Terrain.Mountain,
    seen = new Uint8Array(w * h),
    out: Point[] = [];
  for (let y = Math.floor(foot.y - within); y <= foot.y + within; ++y)
    for (let x = Math.floor(foot.x - within); x <= foot.x + within; ++x) {
      if (!land(x, y) || seen[y * w + x]) continue;
      // One stretch of land, followed a little past the circle so a big shore is known as big.
      const stretch: Point[] = [],
        queue = [P(x, y)];
      seen[y * w + x] = 1;
      while (queue.length && stretch.length < 400) {
        const t = queue.pop()!;
        stretch.push(t);
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = t.x + dx,
            ny = t.y + dy;
          if (land(nx, ny) && !seen[ny * w + nx] && Math.hypot(nx - foot.x, ny - foot.y) <= within + 6) {
            seen[ny * w + nx] = 1;
            queue.push(P(nx, ny));
          }
        }
      }
      if (stretch.length >= 12) for (const t of stretch) if (Math.hypot(t.x + 0.5 - foot.x, t.y + 0.5 - foot.y) <= within) out.push(t);
    }
  return out;
}
