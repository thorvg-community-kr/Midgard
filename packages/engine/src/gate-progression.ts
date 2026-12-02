// Where the creatures of the thought come from. The user wrote on 2026-11-30, "Remove the dungeons too. It is simply
// a game of holding off all the numbers that come, for as long as you can: how far can you hold, without limit."
// So no hostile place stands, wakes or is purified any more, and the invasion has one source: the land beyond the
// play area, whose flow comes in by the play area's one way in (`play-area.ts`, `way`). The
// stream still asks its old questions (which sources are open, has the first group left); they are answered here.
import { Structure } from './building-catalog';
import { isTreeBorn } from './sprout-rules';
import { firstSproutDeed } from './odin-identity';
import { add, point, project, rotated, scale, sub, type Point } from './geometry';
import { hash01 } from './numeric';
import { bounded, inWidestView, nearPlay, playArea } from './play-area';
import { odinOf } from './odin-identity';
import { besieged, gameMinutes } from './raid-progression';
import type { Building } from './town-models';
import type { TownState } from './town-state';
import type { Dungeon } from './world-types';

export const gateCenter = (site: Dungeon): Point => point(site.origin.x + 1, site.origin.y + 1);

/**
 * The stream's one source, the land beyond. Its number is also the lair of what it sends, and so their kind: the
 * kind of the world's first place, the hounds of the founding shore's cave, which no longer stands.
 */
export const beyond = 0;
export const invasionRules = {
  /** The invasion begins with the first tree child, and this many minutes into a game at the latest. */
  latestStart: 2,
};
/** True once the invasion has begun: a group has been sent, a tree was given life, or the game is minutes old. */
export function invasionBegun(town: TownState): boolean {
  return town.raidCount > 0 || town.told.includes(firstSproutDeed) || town.folk.some(isTreeBorn) ||
    gameMinutes(town) >= invasionRules.latestStart;
}
/** The stream's sources, first to last: the land beyond alone. */
export const gateOrder = (_town: TownState): number[] => [beyond];
/** A source sends: the land beyond, once the invasion has begun wherever Odin is. */
export function gateActive(town: TownState, gate: number): boolean {
  return gate === beyond && besieged(town) && invasionBegun(town);
}
/** The land beyond has sent nobody yet: its first group keeps still for a short grace (`siegeRaids.grace`). */
export const awaitsFirstRaid = (town: TownState, gate: number): boolean => gate === beyond && town.raidCount === 0;
/** The first group has left; `town.raidCount`, which is saved, tells it from now on. */
export function firstRaidSent(_town: TownState, _gate: number): void {}
/** Nothing wakes by the calendar any more: there are no places to open. */
export function updateGateOpenings(_town: TownState): void {}

export const kindRules = {
  /** Seconds the one way in brings one kind before it turns to the next. */
  spell: 60,
};
/**
 * Which of `count` kinds the one way in brings in `spell`: every kind takes its turn, in an order drawn from the
 * world's seed afresh each round, never the same kind twice running.
 */
export function kindOfSpell(seed: number, spell: number, count: number): number {
  if (count <= 1) return 0;
  if (count === 2) return (spell + Math.floor(hash01(seed, 0x3a1f, 0) * 2)) % 2;
  const round = Math.floor(spell / count),
    order = (r: number): number[] => {
      const kinds = [...Array(count).keys()];
      for (let i = count - 1; i > 0; --i) {
        const j = Math.floor(hash01(seed, r, i, 0x3a1e) * (i + 1));
        [kinds[i], kinds[j]] = [kinds[j], kinds[i]];
      }
      return kinds;
    },
    kinds = order(round);
  // A round begins where the last one ended: the next kind.
  if (round > 0 && kinds[0] === order(round - 1)[count - 1]) [kinds[0], kinds[1]] = [kinds[1], kinds[0]];
  return kinds[spell - round * count];
}
/**
 * The place whose kind the one way in brings now: the kinds every way in brought before (`PlayArea.lairs`), each for a
 * minute in turn, so the horde changes character while it comes by one way.
 */
export function wayLair(town: TownState): number {
  const lairs = playArea(town.world).lairs;
  if (!lairs.length) return -1;
  return lairs[kindOfSpell(town.world.seed(), Math.floor((gameMinutes(town) * 60) / kindRules.spell), lairs.length)];
}
/** Where a group of the stream comes out, which way lies away from the play area there, and the lair its kind is of. */
export interface StreamMuster {
  at: Point;
  /** One tile's step away from the play area, behind which the group gathers; null where there is no such way. */
  back: Point | null;
  lair: number;
}
/**
 * Where a group of the stream comes out: in a game the player is in, the land beyond the play area's one way in, of
 * the kind of the minute (`wayLair`); on the Combat Simulator's field or in a stand-in town, before the place its
 * source names, as it always was.
 */
export function streamMuster(town: TownState, gate: number, group: number, spread = 0): StreamMuster {
  const site = town.world.dungeons()[gate];
  if (bounded(town)) {
    const area = playArea(town.world);
    if (area.way >= 0) {
      const { gate: rim, mouth } = area.entries[area.way], lair = wayLair(town);
      return { ...nearerMouth(town, mouth, rim, spread), lair: lair >= 0 ? lair : gate };
    }
    // A shore with no way in over land: they rise at its rim, a different side each group.
    const camp = town.world.camp(), reach = Math.max(4, (area.box.right - area.box.left) / 2 - 2);
    return { at: add(camp, rotated(point(reach, 0), hash01(town.world.seed(), group, 0x51ee) * Math.PI * 2)), back: null, lair: gate };
  }
  return { at: site ? point(site.origin.x + 1, site.origin.y + 2.3) : town.world.camp(), back: null, lair: gate };
}

/** How a group comes out nearer than its way's mouth: in steps of this many tiles toward the rim, never nearer than
 * `rimGap` tiles and its gathering's spread to it; `gather` spaces its members where it gathers (`musterRanks`). It does so however many are afield, so that a thick horde presses on
 * the shore instead of walking the land beyond; the largest fight's cost is `studies/defence/crowd-cost.ts`'s. */
export const musterRules = { step: 0.5, rimGap: 2, gather: 0.75 };
/** The walk from the mouth to the gate over the open land, kept while that land keeps its shape. */
// One a mouth, so a map's walk is found once.
const wayWalks = new WeakMap<TownState, Map<Point, { shape: number; rim: Point; walk: Point[] }>>();
function wayWalk(town: TownState, mouth: Point, rim: Point): Point[] {
  const grid = town.grid, all = wayWalks.get(town) ?? new Map(), kept = all.get(mouth);
  if (kept && kept.shape === grid.shape && kept.rim === rim) return kept.walk;
  const path = grid.path(mouth, rim, true), walk = path.length ? [mouth, ...path] : [mouth, rim];
  all.set(mouth, { shape: grid.shape, rim, walk });
  wayWalks.set(town, all);
  return walk;
}
/**
 * The mouth is out of every widest view from anywhere in play, so most of a way in lies out of sight of where Odin
 * actually stands: a group comes out as near the rim as his own widest views allow (`inWidestView`), along the walk
 * from the mouth to the gate and never into or beside the play area, so it is never seen to appear and the horde
 * reaches the shore sooner (the user, 2026-11-30: "more enemies"). A group gathers within `spread` tiles of a point
 * `spread` behind where it comes out (`musterRanks`), so all of that square is kept out of view. Where it comes out
 * and which way lies back along the walk there.
 */
function nearerMouth(town: TownState, mouth: Point, rim: Point, spread: number): { at: Point; back: Point | null } {
  const odin = odinOf(town), walk = wayWalk(town, mouth, rim);
  let left = 0;
  for (let i = 1; i < walk.length; ++i) left += Math.hypot(walk[i].x - walk[i - 1].x, walk[i].y - walk[i - 1].y);
  const backOf = (i: number): Point | null => {
    const out = sub(walk[i - 1], walk[i]), length = Math.hypot(out.x, out.y);
    return length > 0.01 ? scale(out, 1 / length) : null;
  };
  if (!odin || walk.length < 2) return { at: mouth, back: walk.length < 2 ? null : backOf(1) };
  const eye = project(odin.position.x, odin.position.y),
    seen = (at: Point, ahead: Point) => {
      const aside = point(-ahead.y, ahead.x);
      for (let back = 0; back <= 2; ++back)
        for (let side = -1; side <= 1; ++side) {
          const c = add(scale(ahead, -back * spread), scale(aside, side * spread));
          if (inWidestView(eye, project(at.x + c.x, at.y + c.y))) return true;
        }
      return false;
    };
  let at = mouth, back = backOf(1), gone = 0;
  for (let i = 1; i < walk.length; ++i) {
    const from = walk[i - 1], leg = sub(walk[i], from), length = Math.hypot(leg.x, leg.y);
    if (length < 0.01) continue;
    const ahead = scale(leg, 1 / length);
    // Every half tile of the leg, and its end.
    for (let d = musterRules.step; ; d += musterRules.step) {
      const step = Math.min(d, length);
      if (left - (gone + step) < musterRules.rimGap + spread) return { at, back };
      const next = add(from, scale(ahead, step));
      if (seen(next, ahead) || nearPlay(town.world, next) || !town.grid.walkable(next)) return { at, back };
      at = next;
      back = scale(ahead, -1);
      if (step >= length) break;
    }
    gone += length;
  }
  return { at, back };
}
export function raidableBuilding(town: TownState, b: Building): boolean {
  return b.faction === town.controlFaction && b.built() && b.health > 0 && b.kind !== Structure.Torch &&
    // Odin's fire is never razed: there is always a place to mend (the user, 2026-12-02, made it given, not built).
    b.kind !== Structure.Campfire;
}
