// Where the creatures of the thought come from. The user wrote on 2026-11-30, "Remove the dungeons too. It is simply
// a game of holding off all the numbers that come, for as long as you can: how far can you hold, without limit."
// So no hostile place stands, wakes or is purified any more, and the invasion has one source: the land beyond the
// play area, whose flow comes in through the play area's entries (`play-area.ts`), each group by one of them. The
// stream still asks its old questions (which sources are open, has the first group left); they are answered here.
import { Structure } from './building-catalog';
import { isTreeBorn } from './sprout-rules';
import { firstSproutDeed } from './odin-identity';
import { add, point, project, rotated, scale, sub, type Point } from './geometry';
import { hash01 } from './numeric';
import { bounded, inWidestView, nearPlay, playArea, playAreaRules } from './play-area';
import { odinOf } from './odin-identity';
import { besieged, flowSwell, gameMinutes } from './raid-progression';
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

export const entryRules = {
  /** Seconds the flow pours mainly through one way in before it turns to another. */
  spell: 60,
  /** The last share of a spell over which it turns to the next way in. */
  turn: 1 / 4,
  /** Share of the flow the main way in takes; the others share the rest by their width and a swell of their own. */
  main: 0.6,
};
/**
 * The way in the flow pours mainly through in `spell`: every way in takes its turn, in an order drawn from the world's
 * seed afresh each round, never the same way twice running.
 */
export function mainEntry(seed: number, spell: number, count: number): number {
  if (count <= 1) return 0;
  const round = Math.floor(spell / count),
    order = (r: number): number[] => {
      const ways = [...Array(count).keys()];
      for (let i = count - 1; i > 0; --i) {
        const j = Math.floor(hash01(seed, r, i, 0x3a1e) * (i + 1));
        [ways[i], ways[j]] = [ways[j], ways[i]];
      }
      return ways;
    },
    ways = order(round);
  // A round begins where the last one ended: the next way in.
  if (round > 0 && count > 2 && ways[0] === order(round - 1)[count - 1]) [ways[0], ways[1]] = [ways[1], ways[0]];
  if (count === 2) return (spell + Math.floor(hash01(seed, 0x3a1f, 0) * 2)) % 2;
  return ways[spell - round * count];
}
/**
 * How much of the flow an entry takes now: the main way in of the spell most of it (`entryRules`), the others the rest
 * by their width and a swell of their own from the world's seed (`flowSwell`, cubed), turning smoothly to the next
 * spell's at its end. So the flow pours now through one way in and now through another, never through one alone and
 * never evenly. The flow itself keeps the stream's numbers.
 */
export function entryShare(town: TownState, entry: number): number {
  const area = playArea(town.world), count = area.entries.length;
  if (entry < 0 || entry >= count) return 0;
  if (count === 1) return 1;
  const minutes = gameMinutes(town), at = (minutes * 60) / entryRules.spell, spell = Math.floor(at),
    seed = town.world.seed(),
    rest = (k: number): number => Math.min(area.entries[k].width, playAreaRules.widthMost) * flowSwell(seed, k + 1, minutes) ** 3,
    split = (main: number): number => {
      if (entry === main) return entryRules.main;
      let others = 0;
      for (let k = 0; k < count; ++k) if (k !== main) others += rest(k);
      return others > 0 ? ((1 - entryRules.main) * rest(entry)) / others : 0;
    },
    into = Math.max(0, (at - spell - (1 - entryRules.turn)) / entryRules.turn),
    ease = (1 - Math.cos(into * Math.PI)) / 2,
    now = split(mainEntry(seed, spell, count));
  return ease > 0 ? now + (split(mainEntry(seed, spell + 1, count)) - now) * ease : now;
}
/**
 * The entry a group of the stream comes in by, drawn among the entries by their share of the flow; -1 where the play
 * area has no way in. The lots of groups one after another are spread evenly (a golden-ratio step from a start drawn
 * from the world's seed), so that over any minute each way in takes close to its share instead of what chance gives.
 */
export function groupEntry(town: TownState, group: number): number {
  const count = playArea(town.world).entries.length;
  if (!count) return -1;
  const shares = Array.from({ length: count }, (_, entry) => entryShare(town, entry));
  const draw = (hash01(town.world.seed(), 0x51ed, 0) + group * 0.6180339887498949) % 1;
  let lot = draw * shares.reduce((sum, share) => sum + share, 0);
  for (let i = 0; i < count; ++i) if ((lot -= shares[i]) < 0) return i;
  return count - 1;
}
/** Where a group of the stream comes out, which way lies away from the play area there, and the lair its kind is of. */
export interface StreamMuster {
  at: Point;
  /** One tile's step away from the play area, behind which the group gathers; null where there is no such way. */
  back: Point | null;
  lair: number;
}
/**
 * Where a group of the stream comes out: in a game the player is in, the land beyond one of the play area's entries,
 * of that entry's kind; on the Combat Simulator's field or in a stand-in town, before the place its source names, as
 * it always was.
 */
export function streamMuster(town: TownState, gate: number, group: number, spread = 0): StreamMuster {
  const site = town.world.dungeons()[gate];
  if (bounded(town)) {
    const area = playArea(town.world), entry = groupEntry(town, group);
    if (entry >= 0) {
      const { gate: rim, mouth, lair } = area.entries[entry], out = sub(mouth, rim), length = Math.hypot(out.x, out.y);
      return { at: nearerMouth(town, mouth, rim, spread), back: length > 0.01 ? scale(out, 1 / length) : null, lair: lair >= 0 ? lair : gate };
    }
    // A shore with no way in over land: they rise at its rim, a different side each group.
    const camp = town.world.camp(), reach = Math.max(4, (area.box.right - area.box.left) / 2 - 2);
    return { at: add(camp, rotated(point(reach, 0), hash01(town.world.seed(), group, 0x51ee) * Math.PI * 2)), back: null, lair: gate };
  }
  return { at: site ? point(site.origin.x + 1, site.origin.y + 2.3) : town.world.camp(), back: null, lair: gate };
}

/** How a group comes out nearer than its way's mouth: in steps of this many tiles toward the rim, never nearer than
 * `rimGap` tiles to it. It does so however many are afield, so that a thick horde presses on
 * the shore instead of walking the land beyond; the largest fight's cost is `studies/defence/crowd-cost.ts`'s. */
export const musterRules = { step: 0.5, rimGap: 2 };
/**
 * The mouth is out of every widest view from anywhere in play, so most of a way in lies out of sight of where Odin
 * actually stands: a group comes out as near the rim as his own widest views allow (`inWidestView`), along the way in
 * from the mouth over open ground and never into or beside the play area, so it is never seen to appear and the horde
 * reaches the shore sooner (the user, 2026-11-30: "more enemies"). A group gathers within `spread` tiles of a point
 * `spread` behind where it comes out (`musterRanks`), so all of that square is kept out of view.
 */
function nearerMouth(town: TownState, mouth: Point, rim: Point, spread: number): Point {
  const odin = odinOf(town);
  if (!odin) return mouth;
  const eye = project(odin.position.x, odin.position.y), way = sub(rim, mouth), length = Math.hypot(way.x, way.y);
  if (length < 0.01) return mouth;
  const ahead = scale(way, 1 / length), aside = point(-ahead.y, ahead.x),
    corners = [0, 1, 2].flatMap((back) => [-1, 0, 1].map((side) => add(scale(ahead, -back * spread), scale(aside, side * spread)))),
    seen = (at: Point) => corners.some((c) => { const shown = project(at.x + c.x, at.y + c.y); return inWidestView(eye, shown); });
  let at = mouth;
  for (let d = musterRules.step; d < length - musterRules.rimGap; d += musterRules.step) {
    const next = add(mouth, scale(way, d / length));
    if (seen(next) || nearPlay(town.world, next) || !town.grid.walkable(next) || !town.grid.clear(at, next, Infinity, true)) break;
    at = next;
  }
  return at;
}
export function raidableBuilding(town: TownState, b: Building): boolean {
  return b.faction === town.controlFaction && b.built() && b.health > 0 && b.kind !== Structure.Torch;
}
