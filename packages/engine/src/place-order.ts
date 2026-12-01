// The four places where Ymir's thought lingers. The user, 2026-11-30: "Reduce the number of dungeons. The dungeon
// near the starting area (the first dungeon). Then the next dungeons: the enemies that come out near the volcano, and
// those that come out to the left of the starting area, two places. And the last one in the snowy mountains."
// Which places they are and their tiers are derived from where they stand, never saved.
import { distance, project, type Point } from './geometry';
import { DungeonKind, Layer, type Dungeon, type Volcano } from './world-types';

export enum PlaceTier {
  First,
  Second,
  Last,
}
export const placeRules = {
  /** Places in a world: the first, two of the second tier and the last. */
  count: 4,
  /** Tiles round a place over which its cold is measured, the heat below which ground is snow, and the share of
   * snow round it that puts a place in the snowy mountains. */
  coldRadius: 6,
  coldHeat: 0.25,
  coldShare: 0.6,
  /** A place within this many tiles of the volcano's middle comes out near it. */
  volcanoReach: 32,
  /** A place whose way from the starting area on screen is within this cosine of straight left lies to its left. */
  leftCosine: 0.8,
  /** At the latest, each tier opens this many `daysBetweenPlaces` into the game. */
  tierDays: [0, 1, 3] as const,
};

export interface PlaceMap {
  dungeons(): readonly Dungeon[];
  camp(): Point;
  volcano?(): Volcano | null;
  layers?: readonly Float32Array[];
  value?(layer: Layer, p: Point): number;
  tiles?: { dungeon: number }[];
}
/** Hostile by its kind: neither a giants' hall nor the way home from a world beyond a gate. */
export const hostileKind = (site: Dungeon): boolean =>
  site.kind !== DungeonKind.GiantHall && site.kind !== DungeonKind.Return;
const middleOf = (site: Dungeon): Point => ({ x: site.origin.x + 1, y: site.origin.y + 1 });

/** The share of land round `at` that lies in the snow, from the world's heat (never from what purifying changed). */
export function coldShare(map: PlaceMap, at: Point, radius: number = placeRules.coldRadius): number {
  if (!map.value || !map.layers?.[Layer.Heat]?.length) return 0;
  let land = 0,
    cold = 0;
  for (let y = Math.floor(at.y - radius); y <= at.y + radius; ++y)
    for (let x = Math.floor(at.x - radius); x <= at.x + radius; ++x) {
      const p = { x: x + 0.5, y: y + 0.5 };
      if (Math.hypot(p.x - at.x, p.y - at.y) > radius || map.value(Layer.Land, p) < 0) continue;
      ++land;
      if (map.value(Layer.Heat, p) < placeRules.coldHeat) ++cold;
    }
  return land ? cold / land : 0;
}
export const inSnow = (map: PlaceMap, site: Dungeon): boolean => coldShare(map, middleOf(site)) >= placeRules.coldShare;
/** How nearly straight left of `from` `to` lies as the player sees the map: 1 straight left, -1 straight right. */
export function screenLeft(from: Point, to: Point): number {
  const a = project(from.x, from.y),
    b = project(to.x, to.y),
    dx = b.x - a.x,
    dy = b.y - a.y,
    gap = Math.hypot(dx, dy);
  return gap ? -dx / gap : 0;
}
const nearestTo = (sites: readonly Dungeon[], from: Point, among: number[]): number =>
  among.reduce((best, i) => (best < 0 || distance(middleOf(sites[i]), from) < distance(middleOf(sites[best]), from) ? i : best), -1);

/** The place near the volcano among `among`: the nearest the starting area of those within reach of it. */
export function volcanoPlace(map: PlaceMap, sites: readonly Dungeon[], among: number[]): number {
  const fire = map.volcano?.()?.center();
  if (!fire) return -1;
  const near = among.filter((i) => !inSnow(map, sites[i]) && distance(middleOf(sites[i]), fire) <= placeRules.volcanoReach);
  return nearestTo(sites, map.camp(), near.length ? near : among.filter((i) => !inSnow(map, sites[i])));
}
/** The place to the left of the starting area among `among`: the nearest of those that lie left of it on screen. */
export function leftPlace(map: PlaceMap, sites: readonly Dungeon[], among: number[]): number {
  const home = map.camp(),
    warm = among.filter((i) => !inSnow(map, sites[i])),
    left = warm.filter((i) => screenLeft(home, middleOf(sites[i])) >= placeRules.leftCosine);
  if (left.length) return nearestTo(sites, home, left);
  return warm.reduce((best, i) => (best < 0 || screenLeft(home, middleOf(sites[i])) > screenLeft(home, middleOf(sites[best])) ? i : best), -1);
}
/** The last place among `among`: the snowiest in the snowy mountains (the farther of two alike), else the farthest
 * from the starting area. */
export function lastOf(map: PlaceMap, sites: readonly Dungeon[], among: number[]): number {
  const home = map.camp(),
    gap = (i: number) => distance(middleOf(sites[i]), home),
    snowy = among.filter((i) => inSnow(map, sites[i])),
    share = new Map(snowy.map((i) => [i, coldShare(map, middleOf(sites[i]))]));
  if (snowy.length)
    return snowy.reduce((best, i) => (share.get(i)! > share.get(best)! || (share.get(i) === share.get(best) && gap(i) > gap(best)) ? i : best));
  return among.reduce((far, i) => (far < 0 || gap(i) > gap(far) ? i : far), -1);
}
/**
 * Of a list of hostile places, the four kept, in their order: the first (nearest the starting area), the last (in the
 * snowy mountains, else the farthest), the one near the volcano and the one to the left of the starting area, then the
 * nearest left over while fewer than four are chosen. Indices into `sites`.
 */
export function chooseFour(map: PlaceMap, sites: readonly Dungeon[], among: number[]): number[] {
  const left = [...among],
    take = (i: number): number[] => (i >= 0 && left.includes(i) ? (left.splice(left.indexOf(i), 1), [i]) : []);
  const first = take(nearestTo(sites, map.camp(), left)),
    last = take(lastOf(map, sites, left)),
    fire = take(volcanoPlace(map, sites, left)),
    west = take(leftPlace(map, sites, left)),
    chosen = [...first, ...fire, ...west];
  while (chosen.length + last.length < placeRules.count && left.length) chosen.push(...take(nearestTo(sites, map.camp(), left)));
  return [...chosen, ...last];
}

/**
 * There are no hostile places any more: the user wrote on 2026-11-30, "Remove the dungeons too." Every one a world
 * holds is retired: not drawn, never raiding, never found, counted nowhere, the ground of its mouth open again
 * (`placeOn`). So are the giants' halls, with their giants (the user, 2026-12-01: "For the neutral giants, delete the
 * neutral function."). The world keeps them in its list (map generation is unchanged, and an older save's seals still
 * name the same places). Only the way home from a world beyond a gate stands.
 */
export function settlePlaces(map: PlaceMap): void {
  for (const site of map.dungeons()) {
    if (site.kind !== DungeonKind.Return) site.retired = true;
    else delete site.retired;
  }
}
/**
 * The place whose mouth stands on a tile, or -1. A retired place stands nowhere: its ground is open. The tile keeps
 * its saved mark, so an older save is written back as it was read.
 */
export const placeOn = (sites: readonly Dungeon[], tile: { dungeon: number }): number =>
  tile.dungeon >= 0 && !sites[tile.dungeon]?.retired ? tile.dungeon : -1;

const tierCache = new WeakMap<readonly Dungeon[], { key: string; tiers: (PlaceTier | undefined)[] }>();
/** Each place's tier: the nearest is the first, the last is in the snowy mountains (else the farthest), the rest are
 * the second. Undefined for a giant hall, the way home or a retired place. */
export function placeTiers(map: PlaceMap): readonly (PlaceTier | undefined)[] {
  const sites = map.dungeons(),
    home = map.camp(),
    key = `${home.x},${home.y};` + sites.map((s) => `${s.kind}:${s.origin.x}:${s.origin.y}:${s.retired ? 1 : 0}`).join(';'),
    known = tierCache.get(sites);
  if (known?.key === key) return known.tiers;
  const playing = sites.flatMap((site, i) => (hostileKind(site) && !site.retired ? [i] : [])),
    tiers: (PlaceTier | undefined)[] = sites.map(() => undefined),
    first = nearestTo(sites, home, playing),
    rest = playing.filter((i) => i !== first),
    last = rest.length ? lastOf(map, sites, rest) : -1;
  for (const i of playing) tiers[i] = i === first ? PlaceTier.First : i === last ? PlaceTier.Last : PlaceTier.Second;
  tierCache.set(sites, { key, tiers });
  return tiers;
}
export const placeTier = (map: PlaceMap, gate: number): PlaceTier | undefined => placeTiers(map)[gate];
/** The places in the game, first to last: by tier, then nearer first. */
export function placeOrder(map: PlaceMap): number[] {
  const tiers = placeTiers(map),
    sites = map.dungeons(),
    home = map.camp();
  return tiers
    .flatMap((tier, index) => (tier === undefined ? [] : [{ index, tier, gap: distance(middleOf(sites[index]), home) }]))
    .sort((a, b) => a.tier - b.tier || a.gap - b.gap || a.index - b.index)
    .map(({ index }) => index);
}
