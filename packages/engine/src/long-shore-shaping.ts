// Map 3, the long shore (`Brow.long`, `browRules.long`): the user asked on 2026-12-05 for a map with "that slightly
// 2.5D feeling, like Dungeon & Fighter... play flows left–right, but you can move up and down". So the play area is a
// long shallow band across the screen: the mountain wall of Ymir's brow standing tall behind it the whole way, a strip
// of woods and outcrops at the wall's foot, open ground in front of it, a beach and the sea below, the one way in a
// pass through a range at the left end with a glen beyond it that no view shows, and the World Tree rising from the sea
// past the right end. Laid in the generator's own fields with its noise, as the brow is (`brow-shaping.ts`).
import { across, clamp01, countryAt, gap, mix, smooth, type Fields } from './brow-shaping';
import { browInside, browRules, longRulesOf, longTop, type Brow } from './brow-shape';
import { fractalNoise } from './world-map';
import type { Point } from './geometry';

/** How wooded the band's floor is: deep woods under the wall, copses thinning out toward the front, open about the start. */
function woodsAt(brow: Brow, x: number, y: number, fromWall: number, u: number, v: number): number {
  const l = longRulesOf(brow), n = (salt: number, grain: number) => fractalNoise((brow.seed + salt) >>> 0, x * grain, y * grain),
    back = 1 - smooth((fromWall - l.woods + 1.2 * (n(9221, 0.11) - 0.5) * 2) / 1.4),
    front = smooth((fromWall - l.woods - 1.5) / 2),
    copse = smooth((n(9209, 0.13) - 0.62) / 0.1),
    home = 1 - smooth((Math.hypot(u, v) - 2.5) / 1.5),
    woods = -0.3 + 1.6 * back + 0.9 * copse * (1 - front * 0.6) - 0.9 * front - 1.2 * home + 0.25 * (n(9212, 0.4) - 0.5) * 2;
  return clamp01(0.47 + 0.09 * woods);
}
/** Heaps of stone along the wall's foot, one every `stoneEvery` tiles moved a little by the seed, outcrops lifted by noise. */
function stoneAt(brow: Brow, x: number, y: number, u: number, fromWall: number, inside: number): number {
  const l = longRulesOf(brow), k = Math.round((u - l.left - 6) / l.stoneEvery), at = l.left + 6 + k * l.stoneEvery +
      3 * (fractalNoise((brow.seed + 9223 + k) >>> 0, k * 0.7, 1.3) - 0.5) * 2,
    // None by the start, whose ground is kept open for the first tents.
    patch = Math.abs(at) < 7 ? 0 : (1 - smooth((Math.hypot(u - at, fromWall - 1.6) - l.stoneR) / 1)) * smooth((inside - 0.2) / 0.6);
  if (patch <= 0) return 0;
  const grain = fractalNoise((brow.seed + 9215) >>> 0, x * 0.4, y * 0.4, 2);
  return patch * smooth((grain - 0.12) / 0.3);
}
/** The fields of the long shore at a point, from what the generator laid there, and how much was changed. */
export function longShape(brow: Brow, riverEnd: Point | null, x: number, y: number, was: Fields): { fields: Fields; touched: number } {
  const r = browRules, l = longRulesOf(brow), seed = brow.seed, place = browInside(brow, x, y), u = place.wu, v = place.wv,
    n = (salt: number, grain: number) => fractalNoise((seed + salt) >>> 0, x * grain, y * grain);
  let { land, elevation, moisture, ridge, heat, beach } = was, touched = 0;
  // The wall behind the band, the whole way from the glen to the sea past the World Tree, and a taller range behind it.
  // On Map 4 the wall stands `skirt` tiles back from the rim, the woods at its foot between them as the stage's backdrop.
  const skirt = l.skirt ?? 0, crest = place.crest - skirt, runs = (1 - smooth((place.leftLine - u - 30) / 6)) * (1 - smooth((u - place.rightLine - 7) / 3)),
    wallBreadth = l.wall + 2 * (n(9501, 0.05) * 2 - 1),
    wall0 = across(crest - v, r.foot, wallBreadth) * runs,
    wallHeight = 0.09 + 0.2 * (0.4 + 0.6 * n(9502, 0.06)),
    backLine = longTop(brow, u) - skirt - l.behind, rangeBack = across(backLine - v, 2.5, 6) * runs * smooth((crest - v - 1) / 2),
    backHeight = 0.16 + 0.18 * n(9508, 0.05);
  let wall = wall0;
  // The range closing the band's left end, from the wall down into the sea, worn through at the pass.
  const leftLine = place.leftLine, southLine = place.southLine,
    leftRun = smooth((v - crest + 2) / 2) * (1 - smooth((v - Math.max(southLine + 2, brow.saddle + 10.5) - 1) / 2)),
    leftRange = across(leftLine - u, r.foot, r.slope) * leftRun,
    leftHeight = 0.07 + 0.18 * (0.35 + 0.65 * n(9503, 0.09)),
    pass = gap(v, brow.saddle, l.pass.half) * leftRange;
  const { country, core, wall: glenWall0, up } = countryAt(brow, u, v);
  // The sea in front the whole way, and past the right end where the World Tree rises; the glen beyond keeps its land.
  const westOf = smooth((u - leftLine + 3) / 2), rightLine = place.rightLine,
    // Past the left end the sea runs on under the glen's southern wall, so the range dives into water there.
    southSea = smooth((v - southLine - 0.4) / 1.2) * westOf + smooth((v - Math.max(southLine + 2, brow.saddle + 10.5)) / 1.2) * (1 - westOf),
    eastSea = smooth((u - rightLine - 0.4) / 1.2) * smooth((v - crest - 1.5) / 1.5),
    sea = Math.max(southSea, eastSea) * (1 - wall * smooth((crest + 1 - v) / 1)),
    shore = Math.max(smooth((v - southLine + 1.6) / 1) * (1 - southSea) * westOf, smooth((u - rightLine + 1.6) / 1) * (1 - eastSea) * smooth((v - crest - 1.5) / 1.5));
  // Map 4's backdrop woods: the strip between the rim and the wall, along the band's whole length (outside play).
  // Spurs of the wall cut it into short stretches, so it is never a way in (`wideLand`).
  const along = Math.min(u - leftLine, rightLine - u), behindRim = skirt ? smooth((place.top + skirt + 0.4) / 0.8) * (1 - smooth(place.top / 0.6)) : 0,
    spur = skirt ? behindRim * (1 - smooth((Math.abs(u - l.spurEvery! * Math.round(u / l.spurEvery!)) - 0.6) / 0.5)) : 0,
    backWoods = behindRim * smooth((along + 1) / 1.5) * (1 - wall) * (1 - spur);
  wall = Math.max(wall, spur);
  const fill = Math.max(smooth((place.inside + 3) / 2), wall, rangeBack, leftRange, country, backWoods) * (1 - sea);
  if (fill > 0) {
    land = mix(land, Math.max(land, 0.2 + 0.14 * n(9201, 0.09)), fill);
    // Dry ground: no pond of the old bay is left in the band or the glen to pinch the horde's way.
    elevation = mix(elevation, Math.max(elevation, 0.4 + 0.06 * n(9219, 0.1)), fill);
    const cold = clamp01((up - 6) / 30) * country;
    heat = mix(heat, Math.min(0.6, Math.max(heat, 0.42 - 0.13 * cold + 0.05 * n(9202, 0.05))), fill);
    touched = Math.max(touched, fill);
  }
  if (core > 0) {
    const away = smooth((up - 1.5) / 2);
    ridge = mix(ridge, Math.min(ridge, -0.22), core * away);
    elevation = mix(elevation, Math.min(elevation, 0.48 + 0.1 * n(9208, 0.2)), core * away);
    moisture = mix(moisture, Math.min(moisture, 0.5 + 0.08 * n(9211, 0.12)), core);
  }
  // The band's floor: low open ground, scree here and there under the wall, woods along the back and open in front.
  const floor = smooth((place.inside + 0.6) / 0.6), fromWall = place.top;
  if (floor > 0) {
    ridge = mix(ridge, Math.min(ridge, -0.25), floor);
    const scree = (1 - smooth((fromWall - 0.3) / 1.2)) * smooth((n(9218, 0.12) - 0.45) / 0.15) * (1 - pass);
    elevation = mix(elevation, mix(0.42 + 0.08 * n(9203, 0.08), 0.62 + 0.2 * n(9204, 0.25), scree), floor);
    moisture = mix(moisture, woodsAt(brow, x, y, fromWall, place.u, place.v), floor);
    touched = Math.max(touched, floor);
  }
  if (backWoods > 0) {
    ridge = mix(ridge, Math.min(ridge, -0.25), backWoods);
    elevation = mix(elevation, 0.44 + 0.06 * n(9231, 0.1), backWoods);
    moisture = mix(moisture, Math.max(moisture, 0.7 + 0.1 * n(9232, 0.2)), backWoods);
    touched = Math.max(touched, backWoods);
  }
  // Map 4's worn track along the lane's middle, from the pass to the right end: open dry meadow, no tree on it.
  if (l.track && floor > 0) {
    const mid = (place.crest + southLine) / 2 + l.track.wander * (fractalNoise((seed + 9233) >>> 0, u * 0.06, 2.1) - 0.5) * 2,
      track = (1 - smooth((Math.abs(place.wv - mid) - l.track.half) / 0.5)) * floor;
    if (track > 0) moisture = mix(moisture, Math.min(moisture, 0.3), track);
  }
  const heap = stoneAt(brow, x, y, u, fromWall, place.inside);
  if (heap > 0) {
    elevation = mix(elevation, Math.max(elevation, 0.76 + 0.06 * n(9216, 0.3)), heap);
    touched = Math.max(touched, heap);
  }
  // The mountains: the wall, the range behind, the left end's range worn through at the pass, and the glen's walls.
  const glenWall = glenWall0 * (0.06 + 0.12 * n(9507, 0.1)),
    highest = Math.max(wall * wallHeight, rangeBack * backHeight, leftRange * leftHeight, glenWall);
  if (highest > 0) {
    const profile = Math.max(wall, rangeBack, leftRange, glenWall0);
    let target = Math.max(ridge, -0.15 + 0.15 * profile + highest);
    target = mix(target, Math.min(target, -0.3), pass * (1 - glenWall0));
    ridge = mix(ridge, target, profile);
    elevation = mix(elevation, Math.max(elevation, 0.5 + 0.3 * profile), profile * (1 - pass));
    land = Math.max(land, 0.2 * profile * (1 - sea));
    touched = Math.max(touched, profile);
  }
  // The pass is open dry ground through to the glen.
  const open = pass > 0 ? gap(v, brow.saddle, l.pass.half) * (1 - smooth((Math.abs(u - leftLine) - 4) / 2)) : 0;
  if (open > 0) {
    elevation = mix(elevation, Math.max(elevation, 0.44 + 0.04 * n(9217, 0.2)), open);
    ridge = mix(ridge, Math.min(ridge, -0.2), open * (1 - glenWall0));
    touched = Math.max(touched, open);
  }
  if (shore > 0) {
    land = mix(land, Math.min(land, 0.04), shore);
    ridge = mix(ridge, -0.3, shore);
    beach = Math.max(beach, 0.6 * shore);
    touched = Math.max(touched, shore);
  }
  if (riverEnd) {
    const sink = Math.hypot(x - riverEnd.x, y - riverEnd.y), pool = 1 - smooth((sink - 1.8) / 0.8);
    if (pool > 0) {
      land = Math.max(land, 0.3 * pool);
      elevation = mix(elevation, 0.12, pool);
      ridge = mix(ridge, -0.4, pool);
      touched = Math.max(touched, pool);
    }
  }
  // The sea, and the World Tree's deep cove past the right end; its deepest water is the mark the map is known by.
  const tree = Math.hypot(place.u - l.tree.u, place.v - l.tree.v);
  if (sea > 0 || tree < l.tree.cove + 2) {
    const deep = tree < l.tree.cove ? l.deepest + 0.15 * (tree / l.tree.cove) : -0.3 + 0.6 * clamp01((tree - l.tree.cove) / 2);
    // Within the cove the water is exactly its depth, whatever the sea held before, so the mark reads back.
    land = tree < l.tree.cove ? deep : Math.min(land, mix(land, -0.3, sea), deep);
    touched = Math.max(touched, Math.max(sea, tree < l.tree.cove + 2 ? 1 : 0));
  }
  return { fields: { land, elevation, moisture, ridge, heat, beach }, touched };
}
