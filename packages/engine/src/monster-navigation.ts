import type { TownState } from './town-state';
import type { Monster, Person } from './person';
import { MonsterRank } from './combat-events';
import { contactRing, meleeContact, withinWallReach } from './monster-engagement';
import type { Building } from './town-models';
import { raidableBuilding } from './gate-progression';
import { add, distance, lerp, point, rotated, scale, sub, type Point } from './geometry';
import { f32 as f, hash01 } from './numeric';
import { isOdin, odinOf } from './odin-identity';
import { frontOf, monsterSize } from './monster-size';
import { bounded, playArea } from './play-area';
import { Structure } from './building-catalog';
import { breaching } from './wall-breach';

const spacing = f(0.6);
// Stable variation does not consume the simulation's gameplay random stream.
function variation(a: number, b: number): number {
  let bits = Math.imul(a + 1, 0x9e3779b1) ^ Math.imul(b + 1, 0x85ebca6b);
  bits ^= bits >>> 16;
  bits = Math.imul(bits, 0x7feb352d);
  bits ^= bits >>> 15;
  return (bits >>> 0) / 4294967296;
}
function attackPoints(building: Building): Point[] {
  const footprint = building.footprint(), extent = f(footprint.half + contactRing);
  const count = Math.max(3, Math.ceil(2 * extent / spacing)), points: Point[] = [];
  for (let side = 0; side < 4; ++side)
    for (let slot = 0; slot < count; ++slot) {
      const along = f(footprint.half * (-1 + 2 * slot / count));
      const local = side === 0 ? point(along, extent) : side === 1 ? point(extent, -along)
        : side === 2 ? point(-along, -extent) : point(-extent, along);
      points.push(add(building.center, rotated(local, building.angle)));
    }
  return points;
}
const packSize = 8;
/** A group's spread: a hunt or a march keeps its shoulder until this many tiles from its end, and each raider's own
 * pace is within this share of the stream's. */
export const spreadRules = { taper: 5, near: 4, pace: 0.08 };

/** Each pack favours part of the trail. Its members take different shoulders within it, so a group walks in as a
 * loose body several tiles across rather than a file (the user, 2026-12-02: "The enemy units come out far too much
 * in a single line. I'd like them to come out a bit more spread."). */
function flank(town: TownState, beast: Monster): number {
  const pack = Math.floor(beast.id / packSize), seed = town.world.seed();
  const middle = (variation(pack ^ seed, beast.lair) - 0.5) * 3.2;
  const shoulder = ((beast.id * 3) % packSize - 3.5) * 0.85;
  return middle + shoulder + (hash01(seed, beast.id, 0x5f1a) - 0.5) * 0.8;
}

function marchTrail(path: readonly Point[]): Point[] {
  if (!path.length) return [];
  const trail = [path[0]];
  for (let i = 1; i < path.length; ++i) {
    const from = path[i - 1], to = path[i], span = distance(from, to);
    if (span < 0.01) continue;
    const parts = Math.max(1, Math.ceil((span - 0.01) / 2.5));
    for (let j = 1; j < parts; ++j) trail.push(lerp(from, to, j / parts));
    trail.push(to);
  }
  return trail;
}

/** Carry a shoulder through bends and short legs. Check a route back to the shared trail at each
 * sample so the pack can fold into a real pass and fan out as soon as the ground opens again. */
function spreadMarch(town: TownState, beast: Monster, path: Point[], taper = 0): Point[] {
  const trail = marchTrail(path), side = flank(town, beast);
  if (trail.length < 3) return trail;
  // Tiles left to the end at each sample: a hunt closes in on its prey from its shoulder over the last `taper`.
  const left = new Array<number>(trail.length).fill(0);
  for (let i = trail.length - 2; i >= 0; --i) left[i] = left[i + 1] + distance(trail[i], trail[i + 1]);
  const route = [trail[0]];
  for (let i = 1; i < trail.length - 1; ++i) {
    const at = trail[i], next = trail[i + 1], prev = trail[i - 1];
    const dx = next.x - prev.x, dy = next.y - prev.y, span = Math.hypot(dx, dy);
    const narrow = taper > 0 ? Math.min(1, left[i] / taper) : 1;
    let foot = at;
    if (span > 0.01 && narrow > 0) {
      for (const width of [1, 0.65, 0.32]) {
        const offset = side * width * narrow / span;
        const candidate = point(at.x - dy * offset, at.y + dx * offset);
        if (town.grid.clear(route[route.length - 1], candidate, Infinity, true) &&
            town.grid.clear(candidate, next, Infinity, true)) {
          foot = candidate;
          break;
        }
      }
    }
    route.push(foot);
  }
  route.push(trail[trail.length - 1]);
  return route;
}

/** A few steps ahead of its neighbours, a raider eases up; a straggler hurries. Each muster band
 * contains at most eight ids. Other gates, stragglers out of sight and fighters have no pull. */
export function raidPackPaces(town: TownState): Map<Monster, number> {
  const bands = new Map<number, Monster[]>(), paces = new Map<Monster, number>();
  for (const beast of town.beasts) {
    if (!beast.raider || beast.health <= 0 || !beast.path.length) continue;
    // Each walks at its own pace a little, so a group strings out into depth as well as across.
    paces.set(beast, 1 + (hash01(town.world.seed(), beast.id, 0x9a7e) - 0.5) * 2 * spreadRules.pace);
    const band = Math.floor(beast.id / packSize), members = bands.get(band);
    if (members) members.push(beast);
    else bands.set(band, [beast]);
  }
  for (const members of bands.values()) {
    if (members.length < 2) continue;
    for (const beast of members) {
      const at = beast.position, aim = beast.path[0], dx = aim.x - at.x, dy = aim.y - at.y;
      const len = Math.hypot(dx, dy);
      if (len < 0.01) continue;
      let lead = 0, count = 0;
      for (const mate of members) {
        if (mate === beast || mate.lair !== beast.lair || mate.prey !== beast.prey) continue;
        const x = at.x - mate.position.x, y = at.y - mate.position.y;
        if (x * x + y * y > 49) continue;
        lead += x * dx + y * dy;
        ++count;
      }
      if (count) {
        const depth = (variation(beast.id, beast.lair) - 0.5) * 1.8;
        paces.set(beast, (paces.get(beast) ?? 1) * Math.max(0.66, Math.min(1.25, 1 + 0.17 * (depth - lead / (len * count)))));
      }
    }
  }
  return paces;
}
/** Join the same wave's route near the mouth and leave it at the building for an individual attack slot.
 * A wall or a headland between two nearby endpoints may require a short local walk. */
function joinMarch(town: TownState, from: Point, to: Point, route: readonly Point[]): Point[] {
  const grid = town.grid, first = route[0], last = route[route.length - 1];
  const entry = grid.clear(from, route[1], Infinity, true) ? [from, route[1]]
    : grid.clear(from, first, Infinity, true) ? [from, first, route[1]] : [];
  if (!entry.length) {
    const link = grid.path(from, first, true);
    if (!link.length) return [];
    entry.push(...link, route[1]);
  }
  const turn = Math.max(1, route.length - 2);
  entry.push(...route.slice(2, turn + 1));
  if (grid.clear(route[turn], to, Infinity, true)) return [...entry, to];
  const exit = grid.clear(last, to, Infinity, true) ? [last, to] : grid.path(last, to, true);
  return exit.length ? [...entry, ...exit] : [];
}
function approach(town: TownState, beast: Monster, target: Building, routes?: Map<number, Point[]>): Point[] | null {
  const reservations = town.beasts.filter(other => other !== beast && other.health > 0 &&
    other.raider && other.prey === target.id).map(other => other.path.at(-1) ?? other.position);
  const candidates = attackPoints(target).map((at, index) => {
    let crowd = 0;
    for (const taken of reservations) crowd += Math.max(0, 1 - distance(at, taken) / spacing) * 12;
    return { at, score: distance(beast.position, at) + crowd + variation(beast.id, index) * 0.35 };
  }).filter(candidate => town.grid.walkable(candidate.at));
  candidates.sort((a, b) => a.score - b.score);
  for (const { at } of candidates) {
    if (distance(beast.position, at) < f(0.02)) return [];
    // A striking foot can be on the apron of a cell whose centre lies inside the wall.
    const entry = pursuitEntry(town, at);
    const end = entry === at ? [] : [at];
    const corridor = routes?.get(target.id);
    if (corridor && corridor.length > 1) {
      const joined = joinMarch(town, beast.position, entry, corridor);
      if (joined.length) return spreadMarch(town, beast, [...joined, ...end]);
    }
    if (town.grid.clear(beast.position, at, Infinity, true)) {
      const direct = [beast.position, at];
      if (!corridor) routes?.set(target.id, marchTrail(direct));
      return spreadMarch(town, beast, direct);
    }
    const path = town.grid.path(beast.position, entry, true);
    if (path.length) {
      if (!corridor && path.length >= 2) routes?.set(target.id, marchTrail(path));
      return spreadMarch(town, beast, [...path, ...end]);
    }
  }
  return null;
}
const stalledRaiders = new WeakMap<Monster, { revision: bigint; retry: number }>();

/**
 * What a raider of the stream goes for, kept while it lasts (not saved): a building of Odin's, torn at, or one of his
 * people, hunted. The user wrote, "The problem is that the enemies try to attack only the seat, too much": a group
 * sets out for one thing among all that is Odin's (`raidAims`, `aimGroup`), and a raider that has lost its foe takes
 * another nearby target.
 */
type Aim = { person: number } | { building: number } | { shore: Point };
const aims = new WeakMap<Monster, Aim>();
export const raidAimRules = {
  /** The group's aim is drawn among this many of Odin's things nearest where it comes out. */
  spread: 5,
  /** Tiles within which a raider with no aim left takes one of Odin's people before a building. */
  hunt: 12,
  /** Seconds between the searches of a raider hunting someone it cannot see the way to. */
  retry: 2,
  /** A hunter's way is searched again once its prey has moved this share of the distance between them from its end. */
  roughly: 0.25,
  /** One group in this many marches on the World Tree itself, and is at it within `treeReach` tiles of its shore. */
  treeEvery: 3,
  treeReach: 2.5,
  /** Of the groups that do not march on the tree, one in this many goes for a building while any stands. */
  buildingEvery: 2,
};
/** A raider bound for a building tears at it and turns only on whoever comes within its own bite. */
export const buildingBound = (beast: Monster): boolean => {
  const aim = aims.get(beast);
  return !!aim && 'building' in aim;
};
/** The shore of the play area by the World Tree, where a marching group goes; null where the town has no bounds. */
const treeShore = (town: TownState): Point | null => (bounded(town) ? playArea(town.world).shore : null);
/** What a raider may go for: Odin and his tree children on their feet, and the buildings of the raided settlement. */
function odinsPeople(town: TownState): Person[] {
  return town.folk.filter((p) => p.health > 0 && p.downedAt < 0 && !p.inside && p.faction === town.controlFaction);
}
function raidable(town: TownState, beast: Monster): Building[] {
  return town.placed.filter(b => raidableBuilding(town, b) && b.kind !== Structure.Wall);
}
/**
 * The aim of a group setting out from `from`: among the people and buildings of Odin's nearest to it, one drawn by
 * the world's seed and the group's number, so that groups one after another do not all go for the same thing.
 */
export function aimGroup(town: TownState, beasts: readonly Monster[], from: Point, group: number): void {
  if (!beasts.length) return;
  // The World Tree is what is defended: one group in `treeEvery` marches across the play area for the shore where it
  // rises, fighting whoever of Odin's it meets on the way, and turns on what is nearest once it is there.
  const shore = treeShore(town);
  if (shore && shoreOpen(town) && hash01(town.world.seed(), group, 0x7ee) * raidAimRules.treeEvery < 1) {
    for (const beast of beasts) aims.set(beast, { shore });
    return;
  }
  // Buildings and people are drawn apart: tree children far outnumber buildings, and drawn together among the nearest
  // they left a building almost never aimed at.
  const people = odinsPeople(town).filter((p) => !wayless(town, p) && town.grid.sharesLand(from, p.position)).map((p) => ({ aim: { person: p.id } as Aim, at: p.position })),
    buildings = raidable(town, beasts[0]).map((b) => ({ aim: { building: b.id } as Aim, at: b.center })),
    wall = buildings.length && (!people.length || hash01(town.world.seed(), group, 0xb17d) * raidAimRules.buildingEvery < 1);
  const options = (wall ? buildings : people).sort((a, b) => distance(a.at, from) - distance(b.at, from));
  if (!options.length) return;
  const pick = options[Math.floor(hash01(town.world.seed(), group, beasts[0].lair, 0x2a1d) * Math.min(raidAimRules.spread, options.length))];
  for (const beast of beasts) aims.set(beast, pick.aim);
}
/** An elite group goes for Odin himself (`elite-groups.ts`). */
export function huntOdin(town: TownState, beasts: readonly Monster[]): void {
  const odin = odinOf(town);
  if (!odin || odin.health <= 0) return;
  for (const beast of beasts) {
    aims.set(beast, { person: odin.id });
    odinBound.add(beast);
  }
}
/** The members of elite groups: not saved, so after a load they are raiders like any other. */
const odinBound = new WeakSet<Monster>();
/** An elite going for Odin turns only on whoever comes within its own bite on the way, as one bound for a building. */
export const boundForOdin = (beast: Monster): boolean => odinBound.has(beast);
/** What a raider goes for now: one of Odin's people by id, a building by id, or nothing yet. */
export const raidAim = (beast: Monster): Readonly<Aim> | undefined => aims.get(beast);
/**
 * Those of Odin's to whom a hunt lately found no way (one hemmed in among buildings), by town: until the ground
 * changes or `retry` twice over has passed, no raider goes after them, so a horde does not search the land again
 * for each of its members.
 */
const noWay = new WeakMap<TownState, Map<number, { revision: bigint; until: number }>>();
function wayless(town: TownState, p: Person): boolean {
  const lately = noWay.get(town)?.get(p.id);
  return !!lately && lately.revision === town.walkRevision && town.time < lately.until;
}
/** The person a raider hunts, while they live and stand where it can go. */
function huntedOf(town: TownState, beast: Monster): Person | null {
  const aim = aims.get(beast);
  if (!aim || !('person' in aim)) return null;
  const p = town.person(aim.person);
  return p && p.health > 0 && p.downedAt < 0 && !p.inside && !wayless(town, p) && town.grid.sharesLand(beast.position, p.position) ? p : null;
}
/** A raider whose aim is gone takes the nearest of Odin's people within `hunt`, else the nearest building of his. */
function reaim(town: TownState, beast: Monster): void {
  let best: Person | null = null,
    gap = raidAimRules.hunt;
  for (const p of odinsPeople(town)) {
    const d = distance(p.position, beast.position);
    if (d <= gap && !wayless(town, p) && town.grid.sharesLand(beast.position, p.position)) [best, gap] = [p, d];
  }
  if (best) {
    aims.set(beast, { person: best.id });
    return;
  }
  const building = raidable(town, beast).sort((a, b) => distance(a.center, beast.position) - distance(b.center, beast.position) || a.id - b.id)[0];
  if (building) aims.set(beast, { building: building.id });
  else aims.delete(beast);
}

/** Goes for `p`: straight while the way is open, else by a search now and then. */
function hunt(town: TownState, beast: Monster, p: Person, routes?: Map<number, Point[]>): void {
  beast.prey = -1;
  // A hunter far off needs its way only roughly: a horde of them must not search again for every step its prey takes.
  const end = beast.path.at(-1), gap = distance(beast.position, p.position),
    near = Math.max(1.5, raidAimRules.roughly * gap);
  if (end && distance(end, p.position) < near && town.grid.clear(beast.position, beast.path[0], Infinity, true)) return;
  if (town.grid.clear(beast.position, p.position, Infinity, true))
    beast.path = gap > spreadRules.near ? spreadMarch(town, beast, [beast.position, { ...p.position }], spreadRules.taper).slice(1) : [{ ...p.position }];
  else {
    // A group hunting one of Odin's searches once and its members join that way, each on its own shoulder.
    const key = huntRoute(p.id), shared = routes?.get(key);
    let way = shared ? joinMarch(town, beast.position, p.position, shared) : [];
    if (!way.length) {
      way = town.grid.path(beast.position, p.position, true);
      if (routes && !shared && way.length >= 2) routes.set(key, marchTrail(way));
    }
    beast.path = way.length ? spreadMarch(town, beast, way, spreadRules.taper).slice(1) : [];
    if (!beast.path.length) {
      if (!noWay.has(town)) noWay.set(town, new Map());
      noWay.get(town)!.set(p.id, { revision: town.walkRevision, until: town.time + 2 * raidAimRules.retry });
    }
  }
  stalledRaiders.set(beast, { revision: town.walkRevision, retry: town.time + raidAimRules.retry + (beast.id % 7) * 0.1 });
}
/** A group's shared way to the World Tree's shore among its routes, which are otherwise kept by building id. */
const shoreRoute = -1;
/** A group's shared way to one of Odin's people it hunts. */
const huntRoute = (person: number): number => -2 - person;
/**
 * Marches on a point of the ground: straight while the way is open, else by a search now and then. A group setting
 * out together (`routes`) searches once and its members join that way, as a group bound for a building does.
 */
function marchOn(town: TownState, beast: Monster, at: Point, routes?: Map<number, Point[]>): boolean {
  beast.prey = -1;
  const end = beast.path.at(-1);
  if (end && distance(end, at) < 1.5 && town.grid.clear(beast.position, beast.path[0], Infinity, true)) return true;
  const shared = routes?.get(shoreRoute);
  let way: Point[] = [];
  if (town.grid.clear(beast.position, at, Infinity, true)) way = [beast.position, { ...at }];
  else if (!shared || !(way = joinMarch(town, beast.position, at, shared)).length) {
    way = town.grid.path(beast.position, at, true);
    if (routes && !shared && way.length >= 2) routes.set(shoreRoute, marchTrail(way));
  }
  beast.path = way.length ? spreadMarch(town, beast, way, spreadRules.taper).slice(1) : [];
  stalledRaiders.set(beast, { revision: town.walkRevision, retry: town.time + raidAimRules.retry + (beast.id % 7) * 0.1 });
  if (beast.path.length) return true;
  shoreBlocked.set(town, { revision: town.walkRevision, until: town.time + 2 * raidAimRules.retry });
  return false;
}
/** When a march found no way to the World Tree's shore (buildings across it): no group marches there meanwhile. */
const shoreBlocked = new WeakMap<TownState, { revision: bigint; until: number }>();
function shoreOpen(town: TownState): boolean {
  const lately = shoreBlocked.get(town);
  return !lately || lately.revision !== town.walkRevision || town.time >= lately.until;
}
/** Before any building stands a raider goes for Odin, round whom his people are; it looks again every few seconds. */
function seekOdin(town: TownState, beast: Monster, routes?: Map<number, Point[]>): void {
  const odin = town.folk.find(isOdin);
  if (odin && odin.downedAt < 0 && !wayless(town, odin) && town.grid.sharesLand(beast.position, odin.position)) hunt(town, beast, odin, routes);
  else {
    beast.prey = -1;
    beast.path = [];
    stalledRaiders.set(beast, { revision: town.walkRevision, retry: town.time + 2 + (beast.id % 7) * 0.1 });
  }
}
export function planRaiderApproach(town: TownState, beast: Monster, waveRoutes?: Map<number, Point[]>): void {
  const stalled = stalledRaiders.get(beast);
  if (stalled && stalled.revision === town.walkRevision && town.time < stalled.retry) return;
  if (breaching(town, beast)) return;
  // Its aim: one of Odin's people, hunted; a building of his, torn at; when it is gone, the nearest thing of his.
  // One with no aim yet (a load, or one set down by hand) keeps the building it is on.
  if (!aims.has(beast) && beast.prey >= 0 && town.building(beast.prey)) aims.set(beast, { building: beast.prey });
  const march = aims.get(beast);
  if (march && 'shore' in march) {
    // One that finds no way there takes what is nearest instead.
    if (distance(beast.position, march.shore) > raidAimRules.treeReach && marchOn(town, beast, march.shore, waveRoutes)) return;
    aims.delete(beast);
  }
  let aim = aims.get(beast);
  const aimed = aim && 'building' in aim ? town.building(aim.building) : null;
  if (!aim || (!huntedOf(town, beast) && !(aimed && raidableBuilding(town, aimed)))) {
    reaim(town, beast);
    aim = aims.get(beast);
  }
  const hunted = huntedOf(town, beast);
  if (hunted) {
    hunt(town, beast, hunted, waveRoutes);
    return;
  }
  if (!aim) {
    seekOdin(town, beast, waveRoutes);
    return;
  }
  const eligible = (b: Building): boolean => raidableBuilding(town, b) && b.kind !== Structure.Wall;
  const goal = aim && 'building' in aim ? town.building(aim.building) : null;
  const previous = town.building(beast.prey);
  const chosen = previous && eligible(previous) ? previous : null;
  const end = beast.path.at(-1);
  const valid = !!chosen && (!end
    ? withinWallReach(chosen.footprint(), beast.position)
    : withinWallReach(chosen.footprint(), end) && town.grid.walkable(end) &&
      town.grid.clear(beast.position, beast.path[0], Infinity));
  if (chosen && valid && (!goal || chosen === goal)) return;
  // Its aim first, then whatever else of his stands nearest.
  const candidates = town.placed.filter(eligible).sort((a, b) =>
    Number(b === goal) - Number(a === goal) || distance(a.center, beast.position) - distance(b.center, beast.position) || a.id - b.id);
  for (const target of candidates) {
    if (target === chosen && valid) return;
    const path = approach(town, beast, target, waveRoutes);
    if (path === null) continue;
    beast.prey = target.id;
    beast.path = path;
    aims.set(beast, { building: target.id });
    return;
  }
  beast.prey = -1;
  beast.path = [];
  stalledRaiders.set(beast, { revision: town.walkRevision, retry: town.time + 1.2 + (beast.id % 7) * .05 });
}

/** A building can cover the centre of an otherwise walkable tile. Join the ordinary grid through an
 * adjacent cell on the same side of the building, as a resident leaves a workbench apron. */
function pursuitEntry(town: TownState, at: Point): Point {
  const x = Math.floor(at.x), y = Math.floor(at.y), grid = town.grid;
  if (grid.cost(x, y) > 0) return at;
  let nearest = at, gap = Infinity;
  for (const [dx, dy] of neighbours) {
    const next = point(x + dx + 0.5, y + dy + 0.5), d = distance(at, next);
    if (d < gap && grid.walkable(next) && grid.clear(at, next, Infinity, true)) {
      nearest = next;
      gap = d;
    }
  }
  return nearest;
}

/** Keep the route to a moving resident until the resident moves away from its end. Failed searches retry
 * on a staggered clock. A raider with no route keeps marching against the settlement in between. */
const pursuit = new WeakMap<Monster, { goal: Point; person: number; retry: number; failed: boolean }>();
export function pursueResident(town: TownState, beast: Monster, resident: Person, goal: Point, step: number): boolean {
  const grid = town.grid, remembered = pursuit.get(beast);
  const sameGoal = remembered?.person === resident.id && distance(remembered.goal, goal) <= 0.8;
  if (sameGoal && remembered.failed && town.time < remembered.retry) return false;
  if (beast.path.length && (beast.prey >= 0 || !sameGoal)) beast.path = [];
  beast.prey = -1;
  let waypoint = beast.path[0] ?? goal;
  if (!beast.path.length && (beast.raider || beast.brood >= 0)) {
    const remaining = distance(beast.position, goal), axis = sub(goal, beast.home);
    const span = Math.hypot(axis.x, axis.y);
    if (span > 1 && remaining > 1.4) {
      const width = flank(town, beast) * Math.min(1, (remaining - 1.4) / 5) / span;
      const side = add(goal, point(-axis.y * width, axis.x * width));
      if (grid.walkable(side)) waypoint = side;
    }
  }
  if (!beast.path.length) {
    // An attacker assigned the far side rounds the defender's feet on its final approach.
    const from = sub(beast.position, resident.position), to = sub(goal, resident.position);
    const radius = Math.hypot(from.x, from.y), ring = contactRing * frontOf(resident);
    if (radius > 0.12 && radius < 1.4 && from.x * to.x + from.y * to.y < radius * ring * 0.52) {
      const cross = from.x * to.y - from.y * to.x;
      const turn = Math.abs(cross) > 0.001 ? Math.sign(cross) : (beast.id % 2 ? 1 : -1);
      const arc = add(resident.position, rotated(scale(from, (ring + 0.07) / radius), turn * 0.8));
      if (grid.clear(beast.position, arc, Infinity, true)) waypoint = arc;
    }
  }
  const gap = distance(beast.position, waypoint);
  const next = step >= gap ? { ...waypoint } : add(beast.position, scale(sub(waypoint, beast.position), step / gap));
  if (grid.clear(beast.position, next, Infinity, true)) {
    beast.position = next;
    if (step >= gap && beast.path.length) beast.path.shift();
    return true;
  }
  if ((sameGoal && town.time < remembered.retry) || (beast.path.length && breaching(town, beast))) return true;
  const entry = pursuitEntry(town, beast.position), exit = pursuitEntry(town, goal);
  const route = grid.path(entry, exit, true);
  beast.path = entry === beast.position ? route.slice(1) : route;
  if (route.length && exit !== goal) beast.path.push({ ...goal });
  const failed = !beast.path.length;
  pursuit.set(beast, { person: resident.id, goal: { ...goal }, failed,
    retry: town.time + 0.8 + (beast.id % 7) * 0.05 });
  return !failed;
}

/** Release the old approach when a resident slips away. A raider can resume a building order immediately. */
export function losePrey(beast: Monster): void {
  if (pursuit.delete(beast) && beast.prey < 0) beast.path = [];
}

const largestRadius = 0.62;
/** Tiles two bodies may overlap before they are pushed apart: less than a pixel on screen, and no shiver. */
const bodySlack = 0.02;
/** The share of an overlap a body gives way each tick: less than all of it, so that bodies ease apart. */
const pushShare = 0.5;
/**
 * Queue and wait (the user, 2026-12-02: "the crowd moves too much as if sliding ... In collision → resolving the
 * collision"): a walker the body ahead pushed back last tick takes that much less of its next step, so it stands behind
 * it and steps in place instead of walking in and being shoved back out, tick after tick. What it walked and how far it
 * was held are kept for the next tick only: transient, never saved.
 */
const walked = new WeakMap<Monster, Point>();
const held = new WeakMap<Monster, { back: number; at: number }>();
/** The share of last tick's push back a walker takes off its next step. */
export const queueRules = { hold: 1 };
/** `step` less what the body ahead held this walker back by on the last tick. */
export function queuedStep(town: TownState, beast: Monster, step: number): number {
  const hold = held.get(beast);
  if (!hold || town.time - hold.at > 0.05) return step;
  return Math.max(0, step - hold.back * queueRules.hold);
}
export function bodyRadius(rank: MonsterRank): number {
  switch (rank) {
    case MonsterRank.Swarmer: return 0.31;
    case MonsterRank.Brute: return 0.47;
    case MonsterRank.Guardian: return largestRadius;
    case MonsterRank.Den: return 0.58;
    default: return 0.37;
  }
}

const passLookAhead = 1.4;

/** Bend the next few steps around the body in our lane without giving up our march waypoint. */
function passResident(town: TownState, beast: Monster, radius: number, people: readonly Person[], first: number, dt: number): Point {
  const at = beast.position, ahead = beast.path[0];
  const dx = ahead.x - at.x, dy = ahead.y - at.y, len = Math.hypot(dx, dy);
  if (len < 0.01) return at;
  const ux = dx / len, uy = dy / len;
  let nearest = Infinity, shift = 0;
  for (let i = first; i < people.length && people[i].position.x < at.x + passLookAhead; ++i) {
    const p = people[i].position, x = at.x - p.x, y = at.y - p.y;
    const gap = x * x + y * y;
    if (gap >= nearest || gap > passLookAhead * passLookAhead) continue;
    const side = -x * uy + y * ux, forward = -x * ux - y * uy;
    if (Math.abs(side) >= radius || forward < -radius || forward > Math.min(passLookAhead, len + radius)) continue;
    nearest = gap;
    const sign = Math.abs(side) < 0.015 ? ((beast.id + people[i].id) % 2 ? 1 : -1) : Math.sign(side);
    shift = sign * Math.min(radius - Math.abs(side), dt * 1.9);
  }
  if (!shift) return at;
  const next = point(at.x - uy * shift, at.y + ux * shift);
  return town.grid.clear(at, next, Infinity, true) ? next : at;
}

/** Resolve neighbouring bodies together. Monsters planted in melee or at a wall hold their place. */
export function separateMonsters(town: TownState, dt: number): void {
  navigationProbe.separating?.();
  separateBodies(town, dt);
  navigationProbe.separated?.();
}
/**
 * What a monster stands against, for the way it is drawn: the one it is planted against in melee, else the wall of
 * the building it wrecks once it has reached it. Null while it walks or roams.
 */
export function monsterAim(town: TownState, beast: Monster): Point | null {
  const person = meleeContact(beast);
  if (person && person.health > 0) return person.position;
  if (!beast.raider || beast.path.length || beast.prey < 0) return null;
  const wall = town.building(beast.prey)?.footprint();
  return wall && withinWallReach(wall, beast.position) ? wall.closestPoint(beast.position) : null;
}
/** A measuring study may listen for the monsters' separation; nothing in the game does. */
export const navigationProbe: { separating: (() => void) | null; separated: (() => void) | null } = { separating: null, separated: null };
/** Re-sort the previous sweep while the same living bodies are present. Most move only a small step. */
class BodyOrder<T extends { health: number; position: Point; id: number }> {
  private members: T[] = [];
  private ordered: T[] = [];
  sort(roster: readonly T[], live?: (body: T) => boolean): T[] {
    let changed = false, count = 0;
    for (const body of roster) {
      if (!(body.health > 0) || (live && !live(body))) continue;
      if (body !== this.members[count]) {
        this.members[count] = body;
        changed = true;
      }
      ++count;
    }
    if (changed || this.members.length !== count) {
      this.members.length = count;
      this.ordered = this.members.slice();
    }
    // Equal keys retain their roster order even when re-sorting a previous tick's sweep.
    return this.ordered.sort((a, b) => a.position.x - b.position.x || a.id - b.id || roster.indexOf(a) - roster.indexOf(b));
  }
}
class BodySweep {
  beasts = new BodyOrder<Monster>();
  people = new BodyOrder<Person>();
  xs: number[] = [];
  ys: number[] = [];
  radii: number[] = [];
  movable: boolean[] = [];
  shiftX: number[] = [];
  shiftY: number[] = [];
  touching: number[] = [];
  rows: number[] = [];
  offsets: number[] = [];
  strips: number[][] = [];
}
const sweeps = new WeakMap<TownState, BodySweep>();
const afieldPerson = (p: Person): boolean => !p.inside && p.downedAt < 0;
function separateBodies(town: TownState, dt: number): void {
  let sweep = sweeps.get(town);
  if (!sweep) {
    if (!town.beasts.some(body => body.health > 0)) return;
    sweeps.set(town, sweep = new BodySweep());
  }
  const beasts = sweep.beasts.sort(town.beasts);
  if (!beasts.length) {
    sweeps.delete(town);
    return;
  }
  if (dt <= 0) return;
  const { xs, ys, radii, movable, shiftX, shiftY, touching, rows, offsets, strips } = sweep;
  let maxRadius = 0, low = Infinity, high = -Infinity;
  for (let i = 0; i < beasts.length; ++i) {
    const b = beasts[i], r = bodyRadius(b.rank) * monsterSize(town, b);
    radii[i] = r;
    maxRadius = Math.max(maxRadius, r);
    xs[i] = b.position.x;
    ys[i] = b.position.y;
    low = Math.min(low, ys[i]);
    high = Math.max(high, ys[i]);
    shiftX[i] = shiftY[i] = touching[i] = 0;
    let moves = b.rank !== MonsterRank.Den && !(b.windupUntil >= 0) && !meleeContact(b);
    if (moves && b.raider && !b.path.length && b.prey >= 0) {
      const wall = town.building(b.prey)?.footprint();
      moves = !wall || !withinWallReach(wall, b.position);
    }
    movable[i] = moves;
  }
  // A pair can touch only within one strip or across its nearest boundary. Each strip receives the bodies
  // in both neighbours too, in the original x order, so every push adds up in the same floating-point order.
  const height = Math.max(2 * maxRadius, (high - low) / beasts.length, 0.01);
  const lastBand = Math.floor((high - low) / height) || 0;
  const bands = 3 + lastBand;
  for (let band = 0; band < bands; ++band) (strips[band] ??= []).length = 0;
  for (let i = 0; i < beasts.length; ++i) {
    const row = lastBand ? 1 + Math.floor((ys[i] - low) / height) : 1;
    rows[i] = row;
    offsets[i] = strips[row].length;
    strips[row - 1].push(i);
    strips[row].push(i);
    strips[row + 1].push(i);
  }
  const maxStep = Math.min(dt * 0.95, 0.18), neighbourRadius = Math.min(largestRadius, maxRadius);
  for (let i = 0; i < beasts.length; ++i) {
    const leftX = xs[i], leftY = ys[i], radius = radii[i], cutoff = radius + neighbourRadius;
    const neighbours = strips[rows[i]];
    for (let k = offsets[i] + 1; k < neighbours.length; ++k) {
      const j = neighbours[k];
      if (xs[j] - leftX >= cutoff) break;
      // Planted pairs never move, however close their places around the same foe.
      if (!movable[i] && !movable[j]) continue;
      const spacing = radius + radii[j], dx = leftX - xs[j], dy = leftY - ys[j], reach = spacing - bodySlack;
      // Clearly apart: `Math.hypot` (slow) differs from the square root of the squares only in its last bits.
      if (dx * dx + dy * dy > reach * reach * 1.000001 + 1e-12) continue;
      const gap = Math.hypot(dx, dy);
      if (!(gap < reach)) continue;
      const overlap = spacing - gap;
      // A coincident spawn also has a reproducible escape direction.
      const angle = gap < 0.001 ? variation(beasts[i].id, beasts[j].id) * Math.PI * 2 : 0;
      const x = gap < 0.001 ? Math.cos(angle) : dx / gap, y = gap < 0.001 ? Math.sin(angle) : dy / gap;
      const share = movable[i] && movable[j] ? overlap * 0.5 : overlap;
      if (movable[i]) { shiftX[i] += x * share; shiftY[i] += y * share; ++touching[i]; }
      if (movable[j]) { shiftX[j] -= x * share; shiftY[j] -= y * share; ++touching[j]; }
    }
  }
  const people = sweep.people.sort(town.folk, afieldPerson);
  let first = 0;
  for (let i = 0; i < beasts.length; ++i) {
    const beast = beasts[i];
    // A body winding up, or at work, stands.
    if (!movable[i]) continue;
    while (first < people.length && people[first].position.x <= beast.position.x - passLookAhead) ++first;
    if (beast.raider && beast.prey >= 0 && beast.path.length && first < people.length &&
        people[first].position.x < beast.position.x + passLookAhead)
      beast.position = passResident(town, beast, radii[i] + 0.3, people, first, dt);
    // Pushes from several sides are averaged, not summed, and a body gives way half of an overlap a tick: summed and
    // whole, a body in a crowd is pushed past where it fits and back again on the next tick, the shiver of a horde at
    // a line. Nothing is carried from tick to tick: where bodies stand is all a load needs.
    // Untouched, its shift is nothing and it stays.
    const from = walked.get(beast);
    walked.set(beast, { ...beast.position });
    if (!touching[i]) continue;
    const shift = scale({ x: shiftX[i], y: shiftY[i] }, pushShare / Math.max(1, touching[i]));
    const amount = Math.hypot(shift.x, shift.y);
    if (amount < 0.0005) continue;
    const at = add(beast.position, scale(shift, Math.min(1, maxStep / amount)));
    // Pushed back against the way it walked this tick: it holds back by as much on the next (`queuedStep`).
    if (from) {
      const wx = beast.position.x - from.x, wy = beast.position.y - from.y, w = Math.hypot(wx, wy);
      const back = w > 1e-4 ? -((at.x - beast.position.x) * wx + (at.y - beast.position.y) * wy) / w : 0;
      if (back > 0) held.set(beast, { back, at: town.time });
    }
    // At a narrow mouth a sideways shove can put the next step behind a wall.
    const stays = !(beast.raider && beast.prey >= 0 && beast.path.length && !town.grid.clear(at, beast.path[0], Infinity, true)) &&
      town.grid.clear(beast.position, at, Infinity, true);
    if (stays) {
      // Shouldered aside on a march, it keeps to its new lane: its next waypoint short of the goal moves over with it,
      // so it walks on beside the one that pushed it rather than back into it, a glide across and back every tick.
      if (beast.path.length > 1) {
        const way = beast.path[0], hx = way.x - beast.position.x, hy = way.y - beast.position.y, h = Math.hypot(hx, hy);
        if (h > 0.3) {
          const across = ((at.x - beast.position.x) * -hy + (at.y - beast.position.y) * hx) / h,
            lane = point(way.x + (-hy / h) * across, way.y + (hx / h) * across);
          if (town.grid.walkable(lane) && town.grid.clear(at, lane, Infinity, true) && town.grid.clear(lane, beast.path[1], Infinity, true))
            beast.path[0] = lane;
        }
      }
      beast.position = at;
      walked.set(beast, { ...at });
    }
  }
}

const neighbours = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
] as const;
/** Walks a monster along its path. */
export function walkPath(beast: Monster, step: number): void {
  while (step > 0 && beast.path.length) {
    const target = beast.path[0],
      gap = distance(beast.position, target);
    if (gap <= step) {
      beast.position = { ...target };
      beast.path.shift();
      step = f(step - gap);
    } else {
      beast.position = add(beast.position, scale(sub(target, beast.position), f(step / gap)));
      step = 0;
    }
  }
}
