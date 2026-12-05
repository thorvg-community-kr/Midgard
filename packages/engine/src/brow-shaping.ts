// Lays Ymir's brow (`brow-shape.ts`, the `arena` experiment) into a generated map round its starting point, in the
// generator's own fields (land, elevation, moisture, ridge, heat, beach) with the generator's own noise, and then reads
// the tiles again the way the generator does (`terrainAt`, `wildTrees`): so the range is drawn as the map's mountains
// are, the silted bay's meadow, woods and outcrops come out of the same rules as everywhere else, and every edge fades
// into the land round it. Beyond the saddle the bay's far water and the river Élivágar's lower course are land joined to
// the continent (the user: "how about joining the river part above into the continent?"), so the horde walks down out
// of country no view shows; the river now ends in a moor tarn short of it. Nothing new is saved: the fields, tiles and
// the river are what a save keeps. A load finds the work done (`laidAlready`) and changes nothing.
import { f32, hash01 } from './numeric';
import {
  browFoot, browGapsOf, browInside, deepestOf, passHalf, browPoint, browRules, browUV, crestAt, leftAt, passOf, rightAt, setBrow, wave, type Brow,
} from './brow-shape';
import { Layer, Terrain } from './world-types';
import { fractalNoise, wildTrees, type WorldMap } from './world-map';
import { point, type Point } from './geometry';

const clamp01 = (k: number): number => Math.max(0, Math.min(1, k));
const smooth = (k: number): number => { const t = clamp01(k); return t * t * (3 - 2 * t); };
const mix = (a: number, b: number, k: number): number => a + (b - a) * k;
interface Fields { land: number; elevation: number; moisture: number; ridge: number; heat: number; beach: number }
/** A ridge's height across it: `d` tiles beyond its crest (negative toward the valley), steep inside, long outside. */
const across = (d: number, foot: number, slope: number): number =>
  d < -foot ? 0 : d < 0 ? smooth((d + foot) / foot) : 1 - smooth(d / slope);
/** Where along the ridge a gap lies: 1 in it, falling away over two tiles. */
const gap = (u: number, at: number, half: number): number => 1 - smooth((Math.abs(u - at) - half) / 2);
interface Extra {
  /** Where the river now ends, in a moor tarn; null where it does not reach the box. */
  riverEnd: Point | null;
  saddle: { u: number; v: number };
  lake: { u: number; v: number };
  stoneRight: number;
  stoneLeft: number;
  stoneLeftV: number;
}
/** The country beyond the saddle: how much a point lies in it, and how far up from the saddle. */
function countryAt(brow: Brow, u: number, v: number, base = brow.side ? passOf(brow).u : crestAt(brow, brow.saddle)): { country: number; core: number; wall: number; up: number } {
  // On Map 2 the glen runs out to the left of the pass, level with it.
  const r = browRules.country, up = base - (brow.side ? u : v);
  if (up < -1 || up > r.far + 3) return { country: 0, core: 0, wall: 0, up };
  const lateral = Math.abs((brow.side ? v : u) - brow.saddle), breadth = Math.min(r.most, r.from + Math.max(0, up) * r.grow),
    country = (1 - smooth((lateral - breadth - r.wall - 1) / 2)) * (1 - smooth((up - r.far) / 3)),
    // The glen's walls: a ridge either side of its floor, from just past the crest to near its far end.
    wall = (1 - smooth((Math.abs(lateral - breadth - r.wall / 2) - r.wall / 2) / 0.8)) * smooth((up + 1) / 1.5) * (1 - smooth((up - r.far * 0.8) / 4));
  return { country, core: country * (1 - smooth((lateral - breadth + 0.5) / 1)), wall, up };
}
/** How far a point lies from the lane down from the saddle to the start, in tiles. */
function laneGap(s: Extra['saddle'], u: number, v: number): number {
  const k = clamp01((u * s.u + v * s.v) / (s.u * s.u + s.v * s.v));
  return Math.hypot(u - s.u * k, v - s.v * k);
}
/**
 * The lake at the lower left, where the left range's foothills meet the meadow: how deep inside its shore a point lies
 * (1 within, falling to 0 a little past its edge), and how near it lies to the lake (for the woods along it). Its body is
 * a long egg lying along the slope, full in the middle and at its lower end and narrowing softly toward its upper end;
 * the generator's noise only roughens its shore, so it reads as one calm body of water on every map. The user,
 * 2026-12-01: "it is shaped like a tail at the top, and that is not good" (the stream that ran into it is gone) and,
 * of the lake they liked, "too wide at the top".
 */
export function lakeAt(brow: Brow, x: number, y: number, at = lakeMiddle(brow)): { water: number; near: number } {
  const r = browRules.lake, { u, v } = browUV(brow, x, y), seed = brow.seed,
    w = (salt: number, grain: number) => (fractalNoise((seed + salt) >>> 0, x * grain, y * grain) - 0.5) * 2,
    du = u - at.u, dv = v - at.v,
    c = Math.cos(r.turn), sn = Math.sin(r.turn), a = (du * c + dv * sn) / r.long,
    // Narrower toward the upper end (negative `a`, up the screen and toward the range), full below.
    broad = r.broad * (1 - r.taper * smooth(-a)), b = (-du * sn + dv * c) / broad,
    reach = Math.hypot(a, b) * (1 + r.rough * (w(9601, 0.35) + 0.5 * w(9603, 0.8))),
    water = 1 - smooth((reach - 0.92) / 0.16);
  return { water, near: 1 - smooth((reach - 1.1) / 0.7) };
}
/** The lake's middle, in the screen's measure: where the left spur's foothills meet the meadow. */
export const lakeMiddle = (brow: Brow): { u: number; v: number } => {
  // On Map 2 it lies at the upper left, off the horde's lane from the pass.
  const at = brow.side ? browRules.side.lake : browRules.lake;
  return { u: leftAt(brow, at.v) + at.off, v: at.v };
};
/**
 * How wet the ground is on the valley floor, which decides where trees stand (`wildTrees` grows forest above 0.54): woods
 * on the lower slopes under the ridges and along the lake, their edge broken by the generator's noise;
 * copses here and there on the floor, glades between; the lane from the saddle down to the start and the ground about
 * the start kept open. No edge is a line: every term is noise-shaped and they overlap.
 */
function woodsAt(brow: Brow, x: number, y: number, under: number, wet: number, laneDistance: number, homeDistance: number): number {
  const r = browRules.woods, seed = brow.seed, n = (salt: number, grain: number) => fractalNoise((seed + salt) >>> 0, x * grain, y * grain),
    slope = 1 - smooth((under - 1) / r.slope),
    copse = smooth((n(9209, 0.13) - 0.5) / 0.14), glade = smooth((0.4 - n(9213, 0.08)) / 0.12),
    lane = 1 - smooth((laneDistance - r.lane) / 2.5),
    home = 1 - smooth((homeDistance - r.home) / 2),
    woods = r.base + (brow.scale ? browRules.small.woods : 0) + 0.75 * slope + 0.7 * wet + 0.55 * copse - 0.45 * glade - 0.7 * lane - 0.9 * home + 0.25 * (n(9212, 0.4) - 0.5) * 2;
  return clamp01(0.47 + 0.09 * woods);
}
/**
 * How much a point lies in one of the heaps of stone (`browRules.stone`), in play and out of the lake. The fields are
 * read every half tile and their outlines traced through those samples, so the outcrops' noise keeps only octaves a few
 * samples across and rises over a soft step: finer grain or a sharp cut left single samples standing up or sunk, which
 * the ground drew as little rectangles in the rock.
 */
function stoneAt(seed: number, extra: Extra, place: { u: number; v: number; inside: number }, x: number, y: number, water: number): number {
  const r = browRules.stone, lake = extra.lake, rightV = r.right.v,
    patch = Math.max(
      1 - smooth((Math.hypot(place.u - lake.u - r.lake.du, place.v - lake.v - r.lake.dv) - r.lake.r) / 1),
      1 - smooth((Math.hypot(place.u - extra.stoneRight + r.right.in, place.v - rightV) - r.right.r) / 1),
      1 - smooth((Math.hypot(place.u - extra.stoneLeft - r.left.in, place.v - extra.stoneLeftV) - r.left.r) / 1)) *
      smooth((place.inside - r.rim) / r.rimSoft);
  if (patch <= 0) return 0;
  const grain = fractalNoise((seed + 9215) >>> 0, x * r.grain, y * r.grain, r.octaves);
  return patch * smooth((grain - r.cut) / r.soft) * (1 - water);
}
/**
 * Map 2's stone grows out of the ranges (the user, 2026-12-05: "make the stones come out attached to the mountains",
 * then "Isn't there something like a single-blob noise ... so it continues a bit naturally?"): how far a point lies in
 * a mass of stone, falling off with the distance from the wall and swayed by one broad, warped noise, so the masses are
 * a few blobs reaching out of the ranges. Positive inside; `settleStone` cleans and ramps it. None in the lane or about
 * the start.
 */
function stoneMass(brow: Brow, extra: Extra, place: ReturnType<typeof browInside>, x: number, y: number, seaward: boolean): number {
  const r = browRules.small.stone, seed = brow.seed, n = (salt: number, grain: number, px: number, py: number) => fractalNoise((seed + salt) >>> 0, px * grain, py * grain, 2),
    under = Math.min(place.top, place.left, place.right + (seaward ? 99 : 0)),
    wx = x + r.warp * (2 * n(9224, r.warpGrain, x, y) - 1), wy = y + r.warp * (2 * n(9225, r.warpGrain, x, y) - 1),
    blob = 1 - under / r.reach + r.sway * (2 * n(9226, r.grain, wx, wy) - 1),
    lane = 1 - smooth((laneGap(extra.saddle, place.wu, place.wv) - passHalf(brow) - 1) / 1.5),
    home = smooth((Math.hypot(place.u, place.v) - r.home) / 2);
  return blob - 0.5 - 2 * lane - 2 * (1 - home) - 2 * (1 - smooth((place.inside + 0.4) / 0.6));
}
/**
 * The fields at a point, from what the generator laid there (`was`). Returns how much was changed (0 for nothing), so
 * the tiles there are read again.
 */
function shape(brow: Brow, extra: Extra, x: number, y: number, was: Fields): { fields: Fields; touched: number; stone: number } {
  // The lines are read in the ground as the noise has moved it (`wu`, `wv`); the tarn and the tree stay where they are.
  const r = browRules, seed = brow.seed, place = browInside(brow, x, y), u = place.wu, v = place.wv,
    n = (salt: number, grain: number) => fractalNoise((seed + salt) >>> 0, x * grain, y * grain);
  let { land, elevation, moisture, ridge, heat, beach } = was, touched = 0;
  const seaward = v > r.spurEnd - 2;
  // The main ridge across the top, running on beyond the play area to both sides and fading into the generated land.
  // Toward the sea it ends: no range stands on the sea side, it dives into the water past the right spur.
  const crest = place.crest, runs = (1 - smooth((-u - 34) / 8)) * (1 - smooth((u - rightAt(brow, crest) - 1) / 3)),
    mainBreadth = r.slope + 2.5 * (n(9501, 0.05) * 2 - 1),
    // Map 2 since 2026-12-05: a deep range, with a higher range behind it, so no sea shows behind the crest.
    deep = brow.scale ? r.small.wall : undefined,
    main = across(crest - v, r.foot, mainBreadth + (deep ? deep.depth : 0)) * runs,
    back = deep ? across(crest - deep.back + deep.backVary * (n(9512, 0.06) * 2 - 1) - v, r.foot * 2, r.slope + 2) * runs : 0,
    backHeight = deep ? 0.12 + 0.2 * n(9511, 0.08) : 0,
    mainHeight = 0.07 + 0.2 * (0.4 + 0.6 * n(9502, 0.06)) * (1 - 0.35 * smooth((Math.abs(u) - 18) / 12));
  // The left spur, coming down into foothills; the right spur, short, diving into the sea at `spurEnd`.
  // The left range: carried down the valley's left as a real range, peaks stepping down toward the south, and broken
  // into peaks of its own heights by the noise; with `hills`, a lower line of hills in front of it, the range behind.
  const hills = r.left.range === 'hills', leftLine = place.leftLine - (hills ? r.left.behind : 0),
    // On Map 2 the range stays whole to the southern sea, so the pass is its one way through.
    leftDies = 1 - smooth((v - r.left.dies - (brow.side ? r.side.longer : 0)) / 6),
    down = brow.side ? 1 : 1 - 0.55 * clamp01((v - crest) / (r.left.dies - crest)),
    leftSpur = v > crest - 2 ? across(leftLine - u, r.foot, r.slope + 0.5) * leftDies : 0,
    leftHeight = (0.06 + 0.2 * (0.35 + 0.65 * n(9503, 0.09))) * leftDies * down,
    hillLine = place.leftLine, hillRun = hills ? (1 - smooth((v - r.left.dies + 2) / 4)) * smooth((v - crest - 4) / 3) : 0,
    hill = hillRun * across(hillLine - u, r.foot * 0.8, 2.2) * smooth((n(9505, 0.11) - 0.3) / 0.15),
    hillHeight = 0.03 + 0.06 * n(9506, 0.14),
    rightLine = place.rightLine, rightDies = 1 - smooth((v - r.spurEnd + 3) / 4),
    rightSpur = v > crest - 2 ? across(u - rightLine, r.foot, r.slope - 1.5) * rightDies : 0,
    rightHeight = 0.05 + 0.14 * n(9504, 0.07) * rightDies;
  // The way through the range: the saddle in the main ridge, or on Map 2 the pass in the left range (the top closed).
  const saddle = brow.side ? gap(v, brow.saddle, passHalf(brow)) * leftSpur : gap(u, brow.saddle, r.saddle.half) * main;
  const { country, core, wall, up } = countryAt(brow, u, v, brow.side ? extra.saddle.u : extra.saddle.v);
  // Map 2's smaller valley has no room for its lake under the wall: none is laid.
  const lake = brow.scale ? { water: 0, near: 0 } : lakeAt(brow, x, y, extra.lake);
  // The sea on the right below the spur's end: the coast where the right side runs, the headland and bay its own.
  const eastSea = seaward ? smooth((u - rightLine - 0.4) / 1.2) : 0, eastShore = seaward ? smooth((u - rightLine + 1.6) / 1) * (1 - eastSea) : 0;
  // The sea along the south: the land runs down to a beach and the water's edge below the settlement, the left range
  // diving into it, and the land beyond comes up again only past the water.
  const southLine = place.southLine, westOf = smooth((u - place.leftLine + 2) / 2),
    // Map 2 small: the far shore of the southern sea is one long warped line well out past the box's old edge, so the
    // sea is one body and the land beyond rises as one mass, not a strip cut straight where the laying stopped.
    farShore = brow.scale ? southLine + r.small.south.far + r.small.south.vary * (wave(brow, 9441, u * 0.035) + 0.4 * wave(brow, 9447, u * 0.1)) : southLine + r.southSea,
    southSea = smooth((v - southLine - 0.4) / 1.2) * (1 - smooth((v - farShore) / 2)) * westOf,
    southLand = brow.scale ? smooth((v - farShore - 1) / 2) * westOf : 0,
    sea = Math.max(eastSea, southSea),
    shore = Math.max(eastShore, smooth((v - southLine + 1.6) / 1) * (1 - southSea) * westOf * (1 - smooth((v - southLine - 1) / 1)));
  // Land: the valley and the slopes over the old bay, the country beyond the saddle; never where the sea comes in.
  const fill = Math.max(smooth((place.inside + 3) / 2), main, back, leftSpur, rightSpur, country, southLand) * (1 - sea);
  if (fill > 0) {
    land = mix(land, Math.max(land, 0.2 + 0.14 * n(9201, 0.09)), fill);
    const cold = clamp01((up - 6) / 30) * country;
    heat = mix(heat, Math.min(0.6, Math.max(heat, 0.42 - 0.13 * cold + 0.05 * n(9202, 0.05))), fill);
    touched = Math.max(touched, fill);
  }
  if (core > 0) {
    // Open ground down the middle of the country, older ridges and woods standing at its sides.
    const away = smooth((up - 1.5) / 2);
    ridge = mix(ridge, Math.min(ridge, -0.22), core * away);
    elevation = mix(elevation, Math.min(elevation, 0.48 + 0.1 * n(9208, 0.2)), core * away);
    moisture = mix(moisture, Math.min(moisture, 0.5 + 0.08 * n(9211, 0.12)), core);
  }
  // The valley floor: no ridge, low ground; stone at the foot of the ridges; meadow, a copse here and there, woods in
  // patches on the slopes under them.
  const floor = smooth((place.inside + 0.6) / 0.6);
  if (floor > 0) {
    ridge = mix(ridge, Math.min(ridge, -0.25), floor);
    // No stone in the lane down from the saddle: it is open meadow the horde comes down.
    const under = Math.min(place.top, place.left, place.right + (seaward ? 99 : 0)),
      lane = 1 - smooth((laneGap(extra.saddle, u, v) - (brow.side ? passHalf(brow) : r.saddle.half) - 1) / 1.5),
      scree = (1 - smooth((under - 0.6) / 2.4)) * (1 - lane);
    // Map 2 small: the scree stays under the rock's height; its stone is laid as masses after (`settleStone`).
    elevation = mix(elevation, mix(0.42 + 0.08 * n(9203, 0.08), brow.scale ? 0.56 + 0.08 * n(9204, 0.1) : 0.6 + 0.2 * n(9204, 0.25), scree), floor);
    const underWoods = Math.min(place.top * r.woods.under, place.left, place.right + (seaward ? 99 : 0));
    moisture = mix(moisture, woodsAt(brow, x, y, underWoods, lake.near, laneGap(extra.saddle, place.u, place.v), Math.hypot(place.u, place.v)), floor);
    touched = Math.max(touched, floor);
  }
  // Heaps of stone above the lake and at the right flank's foot: clusters of outcrops the noise lifts out of the patch.
  const stone = brow.scale && floor > 0 ? stoneMass(brow, extra, place, x, y, seaward) : -1,
    heap = brow.scale ? 0 : stoneAt(seed, extra, place, x, y, lake.water);
  if (heap > 0) {
    elevation = mix(elevation, Math.max(elevation, 0.76 + 0.06 * n(9216, 0.3)), heap);
    touched = Math.max(touched, heap);
  }
  // Toward the south the land runs on into worn foothills: nothing tall stands in front of the settlement.
  const worn = (1 - smooth((-place.bottom - 4) / 2)) * smooth((-place.bottom + 1) / 1.5) * (1 - sea);
  if (worn > 0) {
    ridge = mix(ridge, Math.min(ridge, -0.08), worn);
    touched = Math.max(touched, worn);
  }
  // The range itself, worn through at the saddle; and the glen's walls.
  const glenWall = wall * (0.06 + 0.12 * n(9507, 0.1)),
    highest = Math.max(main * mainHeight, back * backHeight, leftSpur * leftHeight, rightSpur * rightHeight, hill * hillHeight, glenWall);
  if (highest > 0) {
    const profile = Math.max(main, back, leftSpur, rightSpur, hill, wall);
    let target = Math.max(ridge, -0.15 + 0.15 * profile + highest);
    target = mix(target, Math.min(target, -0.3), saddle * (1 - wall));
    ridge = mix(ridge, target, profile);
    elevation = mix(elevation, Math.max(elevation, 0.5 + 0.3 * profile), profile * (1 - saddle));
    land = Math.max(land, 0.2 * profile * (1 - sea));
    touched = Math.max(touched, profile);
  }
  // Map 2: the pass and the lane from it to the start are open dry ground, so no pond of the old land pinches them.
  if (brow.side) {
    const open = 1 - smooth((laneGap(extra.saddle, u, v) - passHalf(brow)) / 1.5);
    if (open > 0) {
      elevation = mix(elevation, Math.max(elevation, 0.44 + 0.04 * n(9217, 0.2)), open);
      ridge = mix(ridge, Math.min(ridge, -0.2), open * (1 - wall));
      touched = Math.max(touched, open);
    }
  }
  // The open shore toward the sea: a beach where the sea closes the play area.
  if (shore > 0) {
    land = mix(land, Math.min(land, 0.04), shore);
    ridge = mix(ridge, -0.3, shore);
    beach = Math.max(beach, 0.6 * shore);
    touched = Math.max(touched, shore);
  }
  // The lake at the lower left.
  if (lake.water > 0) {
    elevation = mix(elevation, 0.1, lake.water);
    land = Math.max(land, 0.3 * lake.water);
    ridge = mix(ridge, -0.5, lake.water);
    touched = Math.max(touched, lake.water);
  }
  // Where the river now ends: a small moor tarn it sinks into.
  if (extra.riverEnd) {
    const sink = Math.hypot(x - extra.riverEnd.x, y - extra.riverEnd.y), pool = 1 - smooth((sink - 1.8) / 0.8);
    if (pool > 0) {
      land = Math.max(land, 0.3 * pool);
      elevation = mix(elevation, 0.12, pool);
      ridge = mix(ridge, -0.4, pool);
      touched = Math.max(touched, pool);
    }
  }
  // The sea, and the World Tree's deep cove at the lower right.
  const tree = Math.hypot(place.u - r.tree.u, place.v - r.tree.v);
  if (sea > 0 || tree < r.tree.cove + 2) {
    const deep = tree < r.tree.cove ? deepestOf(brow) + 0.15 * (tree / r.tree.cove) : -0.3 + 0.6 * clamp01((tree - r.tree.cove) / 2);
    land = Math.min(land, mix(land, -0.3, sea), deep);
    touched = Math.max(touched, Math.max(sea, tree < r.tree.cove + 2 ? 1 : 0));
  }
  return { fields: { land, elevation, moisture, ridge, heat, beach }, touched, stone: stone * floor * (1 - sea) - (1 - floor * (1 - sea)) };
}
const order = [Layer.Land, Layer.Elevation, Layer.Moisture, Layer.Ridge, Layer.Heat, Layer.Beach] as const;
/** The box of tiles it may change. */
function box(map: WorldMap, brow: Brow): { left: number; top: number; right: number; bottom: number } {
  const r = browRules, far = r.top - r.country.far - 8, west = brow.side ? -70 : -44,
    corners = [browPoint(brow, west, far), browPoint(brow, 44, far), browPoint(brow, west, brow.scale ? r.small.south.box : 16), browPoint(brow, 44, brow.scale ? r.small.south.box : 16)];
  return {
    left: Math.max(0, Math.floor(Math.min(...corners.map((c) => c.x)))), right: Math.min(map.width() - 1, Math.ceil(Math.max(...corners.map((c) => c.x)))),
    top: Math.max(0, Math.floor(Math.min(...corners.map((c) => c.y)))), bottom: Math.min(map.height() - 1, Math.ceil(Math.max(...corners.map((c) => c.y)))),
  };
}
/** True when the map was laid out already: the deepest of the tree's water holds exactly the value laying it gives. */
function laidAlready(map: WorldMap, brow: Brow): boolean {
  const stride = map.width() * 2 + 1, foot = browFoot(brow), i = Math.round(foot.x * 2), j = Math.round(foot.y * 2),
    { u, v } = browUV(brow, i / 2, j / 2), tree = Math.hypot(u - browRules.tree.u, v - browRules.tree.v);
  return map.layers[Layer.Land][j * stride + i] === f32(deepestOf(brow) + 0.15 * (tree / browRules.tree.cove));
}
/** The saddle for this map. */
export const browGaps = (map: WorldMap, side = false, small = false): Brow => browGapsOf(map.camp(), map.seed(), side, small);
/** True where the river's course may not run: over the valley, the range over it and the country beyond the saddle. */
function riverless(brow: Brow, p: Point): boolean {
  const { wu: u, wv: v } = browInside(brow, p.x, p.y);
  if (Math.abs(u) < 40 && v > crestAt(brow, u) - 10 && v < 14) return true;
  const du = brow.side ? 0 : 6, dv = brow.side ? 6 : 0;
  return countryAt(brow, u, v).country > 0.05 || countryAt(brow, u + du, v + dv).country > 0.05 || countryAt(brow, u - du, v - dv).country > 0.05;
}
/**
 * The river's lower course where it crosses the country beyond the range is gone: the path is cut where it first comes
 * there, the longer course kept, and the river ends in a moor tarn. Cutting again finds nothing to cut.
 */
function cutRiver(map: WorldMap, brow: Brow): void {
  const river = map.river(), near = (p: Point) => riverless(brow, p), first = river.path.findIndex(near);
  if (first < 0) return;
  const last = river.path.length - 1 - [...river.path].reverse().findIndex(near);
  if (first >= river.path.length - 1 - last) { river.path.length = first; river.width.length = first; }
  else { river.path.splice(0, last + 1); river.width.splice(0, last + 1); }
}
/** Where the river ends now: the end of its course nearest the range, or null. */
function riverEnd(map: WorldMap, brow: Brow): Point | null {
  const river = map.river();
  if (!river.path.length) return null;
  const a = river.path[0], b = river.path[river.path.length - 1], gapTo = (p: Point) => {
    const { u, v } = browUV(brow, p.x, p.y), pass = passOf(brow);
    return Math.hypot(u - pass.u, v - pass.v);
  };
  const end = gapTo(a) < gapTo(b) ? a : b;
  return gapTo(end) < 60 ? end : null;
}
/** Lays the brow round the map's starting point and marks the map for everyone who reads its shape. */
export function layBrow(map: WorldMap, design: 'brow' | 'side' | 'side-wide' = 'brow'): void {
  // A map laid already keeps the brow it was laid with, whichever is asked for now: a loaded Map 2 stays Map 2, and a
  // Map 2 laid before 2026-12-05 keeps its wider valley.
  const asked = browGaps(map, design !== 'brow', design === 'side'),
    others = [browGaps(map), browGaps(map, true), browGaps(map, true, true)],
    laid = others.find((brow) => laidAlready(map, brow)), brow = laid ?? asked;
  setBrow(map, brow);
  if (laid) return;
  cutRiver(map, brow);
  const extra: Extra = {
    riverEnd: riverEnd(map, brow),
    saddle: passOf(brow),
    lake: lakeMiddle(brow),
    stoneRight: rightAt(brow, browRules.stone.right.v),
    stoneLeft: leftAt(brow, brow.side ? browRules.side.stoneLeft : browRules.stone.left.v),
    stoneLeftV: brow.side ? browRules.side.stoneLeft : browRules.stone.left.v,
  };
  const { left, top, right, bottom } = box(map, brow), stride = map.width() * 2 + 1,
    touched = new Float32Array(map.width() * map.height()), stones = brow.scale ? new Float32Array(stride * (map.height() * 2 + 1)).fill(-1) : undefined;
  for (let j = top * 2; j <= bottom * 2 + 2 && j <= map.height() * 2; ++j)
    for (let i = left * 2; i <= right * 2 + 2 && i < stride; ++i) {
      const k = j * stride + i, was = {
        land: map.layers[Layer.Land][k], elevation: map.layers[Layer.Elevation][k], moisture: map.layers[Layer.Moisture][k],
        ridge: map.layers[Layer.Ridge][k], heat: map.layers[Layer.Heat][k], beach: map.layers[Layer.Beach][k],
      };
      const laid = shape(brow, extra, i / 2, j / 2, was);
      if (stones) stones[k] = laid.stone;
      if (!laid.touched) continue;
      const values = [laid.fields.land, laid.fields.elevation, laid.fields.moisture, laid.fields.ridge, laid.fields.heat, laid.fields.beach];
      order.forEach((layer, n) => void (map.layers[layer][k] = values[n]));
      const x = Math.min(map.width() - 1, Math.floor(i / 2)), y = Math.min(map.height() - 1, Math.floor(j / 2));
      touched[y * map.width() + x] = Math.max(touched[y * map.width() + x], laid.touched);
    }
  // The tiles read again as the generator reads them; the old anchorage rock, now under the valley's meadow, is ground.
  if (stones) settleStone(map, stones, touched, { left, top, right, bottom });
  const giant = map.giant();
  for (let y = top; y <= bottom; ++y)
    for (let x = left; x <= right; ++x) {
      if (!touched[y * map.width() + x]) continue;
      const tile = map.at(x, y), middle = point(x + 0.5, y + 0.5);
      tile.terrain = giant?.covers(middle) && map.value(Layer.Land, middle) > 0.1 && map.value(Layer.Ridge, middle) < 0
        ? Terrain.Grass : map.terrainAt(middle);
      tile.trees = tile.wild = wildTrees(map, x, y);
      tile.quarried = false;
      // Single old trees on open ground, more of them just short of a wood's edge, so a wood thins out into the meadow.
      if (!tile.trees && (tile.terrain === Terrain.Grass || tile.terrain === Terrain.Meadow) && browInside(brow, middle.x, middle.y).inside > 0.5) {
        const wet = map.value(Layer.Moisture, middle), w = browRules.woods,
          chance = wet < 0.45 ? 0 : w.single + w.edge * clamp01((wet - 0.5) / 0.04);
        if (hash01(map.seed(), x, y, 0xb17e) < chance) tile.trees = tile.wild = 1;
      }
      // About three in ten of the tiles that grew trees stand open (the user, 2026-12-02: "reduce the trees by about 30%").
      if (tile.trees && hash01(map.seed(), x, y, 0x7417) < (brow.scale ? browRules.small.thin : browRules.thin)) tile.trees = tile.wild = 0;
      // Map 2: no tree stands on the stone, not even at its edge.
      if (tile.trees && stones && onStone(map, x, y)) tile.trees = tile.wild = 0;
    }
  if (brow.scale) unhideTrees(map, touched, { left, top, right, bottom });
}
/** True when any half-tile sample of the tile is stone of the floor (above the rock's height off the ranges). */
function onStone(map: WorldMap, x: number, y: number): boolean {
  const stride = map.width() * 2 + 1, elevation = map.layers[Layer.Elevation], ridge = map.layers[Layer.Ridge];
  for (let j = 2 * y; j <= 2 * y + 2; ++j)
    for (let i = 2 * x; i <= 2 * x + 2; ++i) if (elevation[j * stride + i] > browRules.small.stone.rock && ridge[j * stride + i] <= 0) return true;
  return false;
}
/**
 * Map 2: the stone masses (`stoneMass`) cleaned and laid. Over the half-tile samples the mask loses specks that touch no
 * range and its small pockets of grass, is smoothed by majority, then blurred into a ramp written as the elevation, so
 * the rock's contour runs as a smooth curve through the samples instead of a staircase of single samples.
 */
function settleStone(map: WorldMap, stones: Float32Array, touched: Float32Array, box: { left: number; top: number; right: number; bottom: number }): void {
  const r = browRules.small.stone, stride = map.width() * 2 + 1, rows = map.height() * 2 + 1,
    i0 = Math.max(1, box.left * 2), i1 = Math.min(stride - 2, box.right * 2 + 2), j0 = Math.max(1, box.top * 2), j1 = Math.min(rows - 2, box.bottom * 2 + 2),
    elevation = map.layers[Layer.Elevation], ridge = map.layers[Layer.Ridge], land = map.layers[Layer.Land],
    range = (k: number) => ridge[k] > 0 && land[k] > 0.1,
    open = (k: number) => stones[k] > -1 && !range(k),
    mask = new Uint8Array(stride * rows);
  for (let j = j0; j <= j1; ++j) for (let i = i0; i <= i1; ++i) { const k = j * stride + i; mask[k] = range(k) || (open(k) && stones[k] > 0) ? 1 : 0; }
  const sides = [1, -1, stride, -stride], inBox = (k: number) => { const i = k % stride, j = (k - i) / stride; return i >= i0 && i <= i1 && j >= j0 && j <= j1; };
  // Pieces: stone that touches no range and is small goes; grass hemmed in and small is filled.
  const seen = new Uint8Array(stride * rows);
  for (let j = j0; j <= j1; ++j)
    for (let i = i0; i <= i1; ++i) {
      const start = j * stride + i;
      if (seen[start] || !open(start)) continue;
      const value = mask[start], piece = [start];
      let anchored = false, edge = false;
      seen[start] = 1;
      for (let q = 0; q < piece.length; ++q)
        for (const d of sides) {
          const k = piece[q] + d;
          if (!inBox(k)) { edge = true; continue; }
          if (!open(k)) { if (range(k)) anchored = true; else if (!value) edge = true; continue; }
          if (seen[k] || mask[k] !== value) continue;
          seen[k] = 1; piece.push(k);
        }
      if (value && !anchored && piece.length < r.least) for (const k of piece) mask[k] = 0;
      if (!value && !edge && !anchored && piece.length < r.hole) for (const k of piece) mask[k] = 1;
      if (!value && !edge && anchored && piece.length < r.hole) for (const k of piece) mask[k] = 1;
    }
  // Majority over the eight round each open sample, so no notch or tooth of one or two samples is left.
  const round = [1, -1, stride, -stride, stride + 1, stride - 1, 1 - stride, -1 - stride];
  for (let pass = 0; pass < r.smooth; ++pass) {
    const next = mask.slice();
    for (let j = j0; j <= j1; ++j)
      for (let i = i0; i <= i1; ++i) {
        const k = j * stride + i;
        if (!open(k)) continue;
        let n = 0;
        for (const d of round) n += mask[k + d];
        if (n >= 5) next[k] = 1; else if (n <= 3) next[k] = 0;
      }
    mask.set(next);
  }
  // A blurred mask is the ramp: the rock's height crosses where the blur is a half, smoothly from sample to sample.
  let soft = Float32Array.from(mask, (m) => m);
  for (let pass = 0; pass < 2; ++pass)
    for (const step of [1, stride]) {
      const next = soft.slice();
      for (let j = j0; j <= j1; ++j)
        for (let i = i0; i <= i1; ++i) {
          const k = j * stride + i;
          let sum = 0;
          for (let o = -r.blur; o <= r.blur; ++o) sum += soft[k + o * step] ?? 0;
          next[k] = sum / (2 * r.blur + 1);
        }
      soft = next;
    }
  for (let j = j0; j <= j1; ++j)
    for (let i = i0; i <= i1; ++i) {
      const k = j * stride + i;
      if (!open(k) || soft[k] <= 0) continue;
      const ramp = r.rock + 0.4 * (soft[k] - 0.5);
      elevation[k] = soft[k] >= 0.5 ? Math.min(0.82, ramp) : Math.min(elevation[k], ramp);
      const x = Math.min(map.width() - 1, i >> 1), y = Math.min(map.height() - 1, j >> 1);
      touched[y * map.width() + x] = Math.max(touched[y * map.width() + x], 1);
    }
  // The floor's height eased over its neighbours, so the ground's light and shade on the slopes (`facing` in the
  // painter) follow smooth curves instead of the steps between single samples.
  for (let pass = 0; pass < r.ease; ++pass) {
    const next = elevation.slice(j0 * stride, (j1 + 1) * stride);
    for (let j = j0; j <= j1; ++j)
      for (let i = i0; i <= i1; ++i) {
        const k = j * stride + i;
        if (stones[k] <= -1 || land[k] <= 0.1) continue;
        let sum = 0;
        for (const d of round) sum += elevation[k + d];
        next[k - j0 * stride] = (elevation[k] * 2 + sum) / 10;
      }
    elevation.set(next, j0 * stride);
  }
}
/**
 * Map 2: about half the trees that stand mostly hidden behind a bigger one are left out (the user, 2026-12-05: "there
 * are many cases of a small tree behind a big tree; reduce such overlapping cases a little"). A tree's size is the
 * renderer's (`treeAt`: from `hash01` of the seed, the tile and 50 plus its index); in front on the screen are the tiles
 * one and two rows down within a tile's width, and a second tree of a tile stands behind its first.
 */
function unhideTrees(map: WorldMap, touched: Float32Array, box: { left: number; top: number; right: number; bottom: number }): void {
  const seed = map.seed(), r = browRules.small.hidden,
    size = (x: number, y: number) => 0.5 + Math.pow(hash01(seed, x, y, 50), 1.3) * 1.05,
    // Tiles in front: screen offsets (0, 32), (0, 64), (32, 48) and (-32, 48) world pixels.
    front = [[1, 1], [2, 2], [2, 1], [1, 2]] as const;
  for (let y = box.top; y <= box.bottom; ++y)
    for (let x = box.left; x <= box.right; ++x) {
      const tile = map.at(x, y);
      if (!touched[y * map.width() + x] || !tile.trees) continue;
      if (tile.trees > 1 && hash01(seed, x, y, 0x41d3) < r.share) tile.trees = tile.wild = tile.trees - 1;
      const mine = size(x, y);
      const hidden = front.some(([dx, dy]) => {
        const fx = x + dx, fy = y + dy;
        return map.inside(fx, fy) && map.at(fx, fy).trees > 0 && size(fx, fy) > mine * r.bigger;
      });
      if (hidden && hash01(seed, x, y, 0x41d1) < r.share) tile.trees = tile.wild = 0;
    }
}
