// Ymir's brow (experiment, switch `arena`): the founding shore as a piece of the continent's coast under a range of
// mountains. The user wrote on 2026-12-01, "In the direction that we are at the bottom and the enemies come from above",
// then, of a laid-out battlefield and of plugged ways, "too contrived a design... I want a design that is a bit like a
// real map and seems to have freedom, but is well designed", and "this has to be kept: in Norse mythology it says that,
// to protect [it] from the giants, they surrounded [it] with a part of the body, as mountains" (Midgard walled with
// Ymir's brows: Gylfaginning 8, Grímnismál 41), and of the ring first shown: "There is no need to put a mountain range
// on the sea side", "the terrain seems too round. So refine it well into a shape more like a continent, naturally."
// So the brow is a main ridge across the top of the screen that runs on beyond the play area to both sides, with a
// spur coming down on the left into foothills and a short spur on the right diving into the sea; the valley between
// them is the old bay silted up, open to the sea on its right, where the coast runs with a headland and the World
// Tree's deep cove at the lower right. The ridge is worn through at a wide saddle straight above the start, where the
// horde comes down a glen out of country beyond that no view shows. Every line is moved by the generator's own
// noise at three scales and by the world's seed, so no two shores are the same. This file is the shape, in the
// screen's own measure (`u` tiles across, `v` tiles down the screen from the starting point); `brow-shaping.ts` lays it
// into the generator's fields.
import { point, type Point } from './geometry';
import { fractalNoise, noiseLine } from './world-map';

const S = Math.SQRT1_2;
export const browRules = {
  /** The share of the tiles that grew trees left open (the user, 2026-12-02: "reduce the trees by about 30%"). */
  thin: 0.3,
  /** The main ridge's crest: how high up the screen it runs over the start, and how it leans across. */
  top: -22,
  lean: -0.1,
  /** The inner foot of each ridge below its crest, and the breadth of its outer slope, in tiles. */
  foot: 1.2,
  slope: 4.5,
  /** The left spur: where it leaves the main ridge (`u`) and how far it runs out to the left as it comes down. */
  /** The left range: where it leaves the main ridge (`u`), how far it runs out to the left as it comes down, where
   * (`v`) it dies into the foothills by the lake; and either one range (`range`) or a lower line of hills in front of the
   * range (`hills`), the range standing `behind` tiles farther out. */
  left: { from: -9, out: 0.12, bend: 0.006, dies: 14, range: 'range' as 'range' | 'hills', behind: 4 },
  /** The right spur and the coast below it: its line at the top, its slant, the headland and the bay. */
  right: { from: 8, slant: 0.1, headland: { at: 0, reach: 3.5, half: 4 }, bay: { at: 7, reach: 2, half: 3 } },
  /** Where the right spur ends in the sea, in `v`. */
  spurEnd: -12,
  /** The south coast: the play area runs down to the water's edge there (the user, 2026-12-01: "it seems one cannot
   * move in the lower part... fix this part"). */
  bottom: 13,
  /** The sea along the south, from that coast out: how broad before the land beyond comes up again, in tiles. */
  southSea: 7,
  /** The saddle: along the main ridge (`u`) straight above the start, and its half breadth, a low wide pass the horde
   * comes through several abreast (the user, 2026-12-01: "Can't they come down vertically? Right now they come at a
   * slant, so they catch on the mountains"). */
  saddle: { at: 0, half: 4 },
  /** The country beyond the saddle: a glen running straight up the screen between walls of ridge (so the horde walks
   * straight down it), how far out, its half breadth at the saddle, how it widens and at most, and its walls' breadth. */
  country: { far: 40, from: 4.5, grow: 0.08, most: 7, wall: 2.4 },
  /** The lake at the lower left of the valley, where the left range's foothills meet the meadow: how far down the screen
   * (`v`), how far in from the range (`off`), its half length and breadth, its turn, how much narrower its upper end is,
   * and how much the noise roughens its shore. */
  lake: { v: 2, off: 6.5, long: 4.8, broad: 2.7, turn: 0.55, taper: 0.35, rough: 0.06 },
  /** The woods: how far up from the ridges' feet the slope woods reach, the open lane from the saddle and the open ground
   * about the start (tiles), a single old tree's chance on open ground (more just short of a wood's edge), and how much
   * shallower the woods are under the main ridge than under the spurs (its distance counts this many times), so the
   * horde's way down from the saddle runs through a thin wood; `base` is how wooded the floor is everywhere. */
  woods: { slope: 6, lane: 3.2, home: 5, single: 0.025, edge: 0.3, under: 1.7, base: 0.6 },
  /** Where the World Tree rises out of the open sea off the coast at the lower right, and the deep water round it. */
  tree: { u: 18, v: 8, cove: 5 },
  /** Heaps of stone (the user, 2026-12-01: "there seems to be too little stone. I'd like a few heaps of stone above the
   * lake and to the right of the range"): on the slope above the lake's upper end (from the lake's middle) and at the
   * foot of the range's right flank (in from its line, down the screen), each a patch of this radius in which the
   * noise lifts a few clusters of outcrops: its `grain` and `octaves`, the `cut` it rises over and how `soft`ly, and how
   * far in from the rim of play (`rim`) they begin, over `rimSoft` tiles. */
  stone: {
    lake: { du: 0.5, dv: -5, r: 4.6 }, right: { v: -9, in: 3, r: 4.6 }, left: { v: 2, in: 3, r: 3.6 },
    grain: 0.4, octaves: 2, cut: 0.1, soft: 0.3, rim: 0.2, rimSoft: 0.6,
  },
  /** Map 2 (`Brow.side`): the one way in is a pass through the left range level with the start (`at` in `v`, half
   * breadth), the top ridge closed; the lake lies at the upper left and the left heap of stone below the lane. */
  side: { pass: { at: 0, half: 4.5 }, lake: { v: -11, off: 7.5 }, stoneLeft: 9, deepest: -0.46, longer: 5 },
  /** Map 3 (`Brow.long`), the long shore: a band running across the screen from the pass at its left end (`left`, in
   * `u`) to the World Tree's shore at its right (`right`), between the mountain wall's foot above (`top`, in `v`) and
   * the beach below (`bottom`); how much the noise moves each line (`wander`), the warp of the ground under them, the
   * pass's half breadth, the wall's breadth and the taller range behind it (`behind` tiles back), the woods' depth
   * under the wall, the heaps of stone along its foot (one every `stoneEvery` tiles), and the tree's foot in the sea past the right end with its deepest water (the mark a save is known by). */
  long: {
    left: -51, right: 34, top: -6, bottom: 6, wander: { top: 3.4, bottom: 3, left: 1.8, right: 2.2 },
    warp: { u: 3.5, v: 1.4 }, pass: { half: 4.6 }, wall: 6.5, behind: 4.5, woods: 2.8,
    stoneEvery: 13, stoneR: 2.6, tree: { u: 36, v: -6.5, cove: 5 }, deepest: -0.47,
  } as LongRules,
  /** Map 4 (`Brow.stage`), the stage: Map 3's long shore narrowed to a straight lane that, at the desktop's widest view,
   * fills about half the screen's height, the wall always seen above it and the sea below. Beside Map 3's numbers: the
   * woods standing behind the rim at the wall's foot (`skirt` tiles deep, outside play), the worn track along the lane's
   * middle (`track`: its half breadth and how much it wanders), and the rib beds kept off the lane. */
  stage: {
    left: -23, right: 44, top: -3.3, bottom: 3.7, wander: { top: 0.9, bottom: 0.8, left: 1.4, right: 1.6 },
    warp: { u: 3.5, v: 0.45 }, pass: { half: 4.2 }, wall: 6.5, behind: 4, woods: 1.5,
    stoneEvery: 6, stoneR: 1.9, tree: { u: 47.5, v: 0, cove: 4 }, deepest: -0.48,
    skirt: 1.8, spurEvery: 7, track: { half: 0.55, wander: 0.8 },
  } as LongRules,
  /** How softly the play area's sides meet, in tiles. */
  soft: 1.6,
  /** How far the generator's noise moves the ground under the lines, in tiles. */
  warp: 5,
};
/** The numbers of a long band (`browRules.long`, `browRules.stage`). */
export interface LongRules {
  left: number; right: number; top: number; bottom: number; wander: { top: number; bottom: number; left: number; right: number };
  warp: { u: number; v: number }; pass: { half: number }; wall: number; behind: number; woods: number;
  stoneEvery: number; stoneR: number; tree: { u: number; v: number; cove: number }; deepest: number;
  skirt?: number; spurEvery?: number; track?: { half: number; wander: number };
}
/** The band's numbers for a long brow: Map 4's stage or Map 3's long shore. */
export const longRulesOf = (brow: Brow): LongRules => (brow.stage ? browRules.stage : browRules.long);
/** The land laid on a map, with what the seed made of its lines. */
export interface Brow {
  camp: Point;
  seed: number;
  /** Where the way in lies: the saddle along the main ridge (`u`), or with `side` the pass along the left range (`v`). */
  saddle: number;
  /** Map 2: the way in is a pass through the left range, level with the start; the top ridge is closed. */
  side?: boolean;
  /** Map 3: the long shore, a band across the screen with its way in at the left end (`browRules.long`). */
  long?: boolean;
  /** Map 4: the stage, a narrower long shore (`browRules.stage`); `long` is set with it. */
  stage?: boolean;
  /** Exact samples on the half-tile grid, prepared with the terrain and restored with a prepared map. */
  samples?: ShoreSamples;
}
interface ShoreSamples {
  width: number;
  height: number;
  values: Float64Array;
  lines: Map<number, (at: number) => number>;
}
/** Moving units share a bounded cache without displacing the prepared terrain samples. */
const movingSamples = new WeakMap<ShoreSamples, Float64Array>();
const movingBuckets = 2048;
const brows = new WeakMap<object, Brow>();
/** The brow a map has been laid out with, or undefined: the map keeps the shore it was generated with. */
export const browOf = (map: object | undefined): Brow | undefined => (map ? brows.get(map) : undefined);
export function setBrow(map: { width(): number; height(): number }, brow: Brow): void {
  const width = map.width() * 2 + 1, height = map.height() * 2 + 1,
    was = brows.get(map);
  // Laid again on the same map (a load, `ensureOdin`), the same brow keeps the samples already read.
  if (was?.samples && was.samples.width === width && was.samples.height === height &&
      was.seed === brow.seed && !!was.side === !!brow.side && !!was.long === !!brow.long && !!was.stage === !!brow.stage && was.saddle === brow.saddle && was.camp.x === brow.camp.x && was.camp.y === brow.camp.y) {
    brow.samples = was.samples;
    brows.set(map, brow);
    return;
  }
  brow.samples = { width, height, values: new Float64Array(width * height * 3).fill(NaN), lines: new Map() };
  brows.set(map, brow);
}

/** A tile point's place in the screen's measure round the starting point. */
export function browUV(brow: Brow, x: number, y: number): { u: number; v: number } {
  const dx = x - brow.camp.x, dy = y - brow.camp.y;
  return { u: (dx - dy) * S, v: (dx + dy) * S };
}
/** A tile point from the screen's measure. */
export function browPoint(brow: Brow, u: number, v: number): Point {
  return point(brow.camp.x + (u + v) * S, brow.camp.y + (v - u) * S);
}
/** The generator's noise along a line, from -1 to 1. */
function wave(brow: Brow, salt: number, at: number): number {
  const seed = (brow.seed + salt) >>> 0, lines = brow.samples?.lines;
  if (!lines) return (fractalNoise(seed, at, 3.7) - 0.5) * 2;
  let line = lines.get(seed);
  if (!line) {
    line = noiseLine(seed, 3.7);
    lines.set(seed, line);
  }
  return (line(at) - 0.5) * 2;
}
/** Three scales of it: a large lean, medium lobes and small roughness, in tiles. */
const rough = (brow: Brow, salt: number, at: number, size: number): number =>
  size * (wave(brow, salt, at * 0.035) + 0.45 * wave(brow, salt + 7, at * 0.11) + 0.15 * wave(brow, salt + 13, at * 0.35));
/** The main ridge's crest at `u`, in `v`. */
export const crestAt = (brow: Brow, u: number): number => browRules.top + browRules.lean * u + rough(brow, 9401, u, 4.2);
/** The left spur's crest at `v`, in `u`. */
export const leftAt = (brow: Brow, v: number): number =>
  browRules.left.from - browRules.left.out * Math.max(0, v - browRules.top) - browRules.left.bend * Math.max(0, v - browRules.top) ** 2 + rough(brow, 9411, v, 3.6);
/** The right side at `v`: the spur above `spurEnd`, the coast below it, with its headland and bay, in `u`. */
export function rightAt(brow: Brow, v: number): number {
  const r = browRules.right, bump = (k: { at: number; reach: number; half: number }) => k.reach * Math.exp(-(((v - k.at) / k.half) ** 2));
  return r.from + r.slant * (v - browRules.top) + bump(r.headland) - bump(r.bay) + rough(brow, 9421, v, 2.8);
}
/** The foot of the play area toward the south at `u`, in `v`. */
export const bottomAt = (brow: Brow, u: number): number => browRules.bottom - 0.08 * u + rough(brow, 9431, u, 2.6);
/** How far inside the play area a point lies, in tiles (negative beyond it), and how far inside each side. */
export function browInside(brow: Brow, x: number, y: number): {
  inside: number; top: number; left: number; right: number; bottom: number; u: number; v: number; wu: number; wv: number;
  crest: number; leftLine: number; rightLine: number; southLine: number;
} {
  if (brow.long) return longInside(brow, x, y);
  // The lines are read through the generator's noise warping the ground under them, at two scales, so the outline
  // swells into lobes and bights like a coast and a range do, and no edge runs straight.
  const at = browUV(brow, x, y), r = browRules, w = (salt: number, grain: number) => (fractalNoise((brow.seed + salt) >>> 0, x * grain, y * grain) - 0.5) * 2,
    u = at.u + r.warp * (w(9461, 0.045) + 0.4 * w(9463, 0.14)), v = at.v + r.warp * 0.75 * (w(9471, 0.045) + 0.4 * w(9473, 0.14)),
    // The rim of play lies at the foot of the ridges' steep inner faces, so no strip of ground lies between them.
    crest = crestAt(brow, u), leftLine = leftAt(brow, v), rightLine = rightAt(brow, v), southLine = bottomAt(brow, u),
    top = v - crest - r.foot * 0.45, left = u - leftLine - r.foot * 0.45,
    right = rightLine - u + (v < r.spurEnd ? -r.foot * 0.45 : 0), bottom = southLine + 0.6 - v,
    k = r.soft, sum = Math.exp(-top / k) + Math.exp(-left / k) + Math.exp(-right / k) + Math.exp(-bottom / k);
  return { inside: -k * Math.log(sum), top, left, right, bottom, u: at.u, v: at.v, wu: u, wv: v, crest, leftLine, rightLine, southLine };
}
/** Map 3's lines: the wall's foot above (`crest`), the beach below (`southLine`), the pass's range at the left end and
 * the right end's shore, each moved by the noise at three scales so the band's depth wanders and its ends bend. */
export const longTop = (brow: Brow, u: number): number => longRulesOf(brow).top + rough(brow, 9481, u, longRulesOf(brow).wander.top);
export const longBottom = (brow: Brow, u: number): number => longRulesOf(brow).bottom + rough(brow, 9483, u, longRulesOf(brow).wander.bottom);
export const longLeft = (brow: Brow, v: number): number => longRulesOf(brow).left + rough(brow, 9485, v, longRulesOf(brow).wander.left);
export const longRight = (brow: Brow, v: number): number => longRulesOf(brow).right + rough(brow, 9487, v, longRulesOf(brow).wander.right);
function longInside(brow: Brow, x: number, y: number): ReturnType<typeof browInside> {
  // A shallow band: the ground is warped far less up and down than along, so its depth stays a band's.
  const at = browUV(brow, x, y), r = browRules, l = longRulesOf(brow), w = (salt: number, grain: number) => (fractalNoise((brow.seed + salt) >>> 0, x * grain, y * grain) - 0.5) * 2,
    u = at.u + l.warp.u * (w(9461, 0.045) + 0.4 * w(9463, 0.14)), v = at.v + l.warp.v * (w(9471, 0.045) + 0.4 * w(9473, 0.14)),
    crest = longTop(brow, u), leftLine = longLeft(brow, v), rightLine = longRight(brow, v), southLine = longBottom(brow, u),
    top = v - crest - r.foot * 0.45, left = u - leftLine - r.foot * 0.45, right = rightLine - u, bottom = southLine + 0.6 - v,
    k = r.soft, sum = Math.exp(-top / k) + Math.exp(-left / k) + Math.exp(-right / k) + Math.exp(-bottom / k);
  return { inside: -k * Math.log(sum), top, left, right, bottom, u: at.u, v: at.v, wu: u, wv: v, crest, leftLine, rightLine, southLine };
}
const measureReach = (brow: Brow, x: number, y: number) => 1.06 - 0.32 / 9 - 0.02 * browInside(brow, x, y).inside;
/** Where the play area lies (`shoreReachOf`): the rim of play where `inside` is 0, as `shoreReach` measures. */
export function browReach(brow: Brow, x: number, y: number): number {
  const grid = brow.samples, gx = x * 2, gy = y * 2, i = Math.floor(gx), j = Math.floor(gy);
  if (!grid || !(i >= 0 && j >= 0 && i < grid.width && j < grid.height))
    return measureReach(brow, x, y);
  let values = grid.values, slot = (j * grid.width + i) * 3;
  if (gx !== i || gy !== j) {
    let moving = movingSamples.get(grid);
    if (!moving) movingSamples.set(grid, (moving = new Float64Array(movingBuckets * 6).fill(NaN)));
    values = moving;
    // Nearby coordinates choose different slots. The hit test still compares the exact coordinates.
    const hash = Math.imul(Math.floor(x * 2048), 0x9e3779b1) ^ Math.imul(Math.floor(y * 2048), 0x85ebca6b);
    slot = ((hash ^ (hash >>> 16)) & (movingBuckets - 1)) * 6;
    if (values[slot] === x && values[slot + 1] === y) return values[slot + 2];
    if (values[slot + 3] === x && values[slot + 4] === y) return values[slot + 5];
    // Keep the preceding sample when two units share this bucket.
    values[slot + 3] = values[slot];
    values[slot + 4] = values[slot + 1];
    values[slot + 5] = values[slot + 2];
  } else if (values[slot] === x && values[slot + 1] === y) {
    return values[slot + 2];
  }
  const reach = measureReach(brow, x, y);
  values[slot] = x;
  values[slot + 1] = y;
  values[slot + 2] = reach;
  return reach;
}
/** The World Tree's foot, in tile coordinates. */
export const browFoot = (brow: Brow): Point => brow.long
  ? browPoint(brow, longRulesOf(brow).tree.u, longRulesOf(brow).tree.v) : browPoint(brow, browRules.tree.u, browRules.tree.v);
/** The saddle for a map: straight above the start, moved a little along the ridge by the seed. */
export function browGapsOf(camp: Point, seed: number, side = false, long = false, stage = false): Brow {
  const probe = { camp, seed, saddle: 0 };
  if (stage) return { ...probe, long: true, stage, saddle: 0.5 * wave(probe, 9447, 1.3) };
  if (long) return { ...probe, long, saddle: 0.8 * wave(probe, 9445, 1.3) };
  if (side) return { ...probe, side, saddle: browRules.side.pass.at + 0.6 * wave(probe, 9443, 1.3) };
  return { ...probe, saddle: browRules.saddle.at + wave(probe, 9441, 1.3) };
}
/** The way in's middle in the screen's measure: the saddle on the main ridge, or Map 2's pass in the left range. */
export const passOf = (brow: Brow): { u: number; v: number } =>
  brow.long ? { u: longLeft(brow, brow.saddle), v: brow.saddle } : brow.side ? { u: leftAt(brow, brow.saddle), v: brow.saddle } : { u: brow.saddle, v: crestAt(brow, brow.saddle) };

/** Maps whose shore keeps its generated shape with every way but the lowest on the screen closed by mountain (the
 * user's proposal, `bottom-way.ts`). */
const bottomWays = new WeakSet<object>();
export const bottomWayOf = (map: object | undefined): boolean => !!map && bottomWays.has(map);
export const setBottomWay = (map: object): void => void bottomWays.add(map);
/** Which shore the `arena` experiment lays: Ymir's brow round a silted valley, or the generated shore with its way below. */
export const shoreDesign = { mode: 'brow' as 'brow' | 'bottom' };
/** The brow's shore a design lays: Map 1 (the saddle above) or Map 2 (the pass on the left). */
export type BrowDesign = 'brow' | 'side';

