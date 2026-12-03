// How far a tree child at the base goes from its own home. The user, 2026-11-30: "Those who do not follow Odin: when they
// get far from their own home, make them come back (exactly when they leave the part that is the green area now). Right
// now they go in far too deep."
//
// The green area is the living ground the land painter shades green: the founding shore's meadow (`shoreLife`, round
// the map's camp) and the country a purified place freed (`landRenewal`). Every tree child at the base keeps to that
// ground from the first one on; a home or a site staked out in the wild brings a ring of ground round it, so that it is
// still its ground. It gathers and fights only there; once it has gone out past the green's edge it breaks off, whatever
// it was about, and comes back. Followers keep the band's rules. Not saved.
//
// "Inside the green" is defined here and only here: `greenAt` (the ground itself), `groundFor` (a unit's ground, with
// its rings), `reachFor` (what it may go after) and `homeLeashRules` (the edges). The play area (`play-area.ts`) is the
// shore's own green by the same `inside` line, so in a game the player is in a tree child's ground and the play area
// have one rim: nothing of Odin's can leave it, and this leash only ever acts in a town without bounds.
import { Activity, type Person } from './person';
import { distance, type Point } from './geometry';
import { landRenewal } from './purified-land';
import { greenRules, shoreLifeOf } from './shore-life';
import { ownHome, refuge } from './own-home';
import { isSprout } from './sprouts';
import { odinOf } from './odin-identity';
import { targetedDungeon } from './dungeon-siege';
import type { TownState } from './town-state';
import type { Town } from './town';
import { releaseClaim } from './ground-loads';

export const homeLeashRules = {
  /**
   * How green the ground is where the green the player sees begins: the lowest of the land painter's bands of living
   * ground (`greenRules` in `shore-life.ts`, which the play area's rim reads too).
   */
  edge: greenRules.edge,
  /** How green the ground must be under a foe or a tree for it to be gone after, and under a unit coming back for it to stop. */
  inside: greenRules.inside,
  /** Living ground a tile: the shore's meadow fades by about this much a tile inland, and so do the rings below. */
  fade: 0.28,
  /** Tiles round its own home's middle that are its ground when the home stands out of the green. */
  home: 8,
  /** Tiles round the site it builds that are its ground while it builds there, when it stands out of the green. */
  site: 6,
  /** Tiles round its own home within which a place struck is its to defend (`defendsAt`). */
  defend: 9,
};
/** How green the ground is at `at`: the shore's meadow and the purified country, between 0 and 1. */
export function greenAt(town: TownState, at: Point): number {
  const map = town.world;
  return Math.max(shoreLifeOf(map, at.x, at.y), landRenewal(map.purifiedLand, at.x, at.y));
}
const ring = (centre: Point, at: Point, radius: number): number =>
  Math.max(0, Math.min(1, (radius - distance(centre, at)) * homeLeashRules.fade));
/** Where the site a builder works is, or null. */
function siteOf(town: TownState, p: Person): Point | null {
  if (p.task === Activity.Building) return town.building(p.taskSite)?.center ?? null;
  if (p.task === Activity.Roadwork) return town.roads().road(p.taskSite)?.workPoint() ?? null;
  return null;
}
/** How far within its ground a point is for `p` (0 out in the wild, rising to 1 well inside), or null when unheld. */
export function groundFor(town: TownState, p: Person): ((at: Point) => number) | null {
  if (!isSprout(p) || town.band.has(p.id) || p.holding) return null;
  const home = ownHome(town, p);
  // A ring is its ground only round a home or a site that stands out of the green: in the green, the green's edge is all.
  const wild = (at: Point | null): Point | null => (at && greenAt(town, at) < homeLeashRules.inside ? at : null),
    site = wild(siteOf(town, p)),
    centre = wild(home?.center ?? null);
  return (at) => {
    let g = greenAt(town, at);
    if (centre) g = Math.max(g, ring(centre, at, homeLeashRules.home));
    if (site) g = Math.max(g, ring(site, at, homeLeashRules.site));
    return g;
  };
}
/** A test of whether `p` may go after something at a point, or null when it may go anywhere. */
export function reachFor(town: TownState, p: Person): ((at: Point) => boolean) | null {
  const ground = groundFor(town, p);
  return ground && ((at) => ground(at) >= homeLeashRules.inside);
}
/**
 * A test of whether a place struck is `p`'s to defend: on its ground, and near its own home (with no home yet, near
 * the nearest standing fire or home, else near Odin). The horde never stops and comes in from every side, so a base
 * whose every child answered every blow anywhere on the shore fought all the time and built nothing; each defends
 * round its own home (the user, 2026-11-30: "Units should act based on their own home."), and fights what comes near
 * it wherever it works. This is the horde's rule of the base's own ground, folded in here. Null when it may go anywhere.
 */
export function defendsAt(town: TownState, p: Person, roam = reachFor(town, p)): ((at: Point) => boolean) | null {
  if (!roam) return null;
  const home = ownHome(town, p) ?? refuge(town, p.position),
    centre = home?.center ?? odinOf(town)?.position ?? null;
  return (at) => (!centre || distance(centre, at) <= homeLeashRules.defend) && roam(at);
}

const returning = new WeakMap<TownState, Set<number>>();
/** True while a tree child is walking back into its ground. */
export const comingBack = (town: TownState, p: Person): boolean => !!returning.get(town)?.has(p.id);
/** Drops the fight or the gathering that took it out, keeping what it carries and its site if it builds. */
function breakOff(town: Town, p: Person): void {
  releaseClaim(town, p);
  if (p.ordered && p.task === Activity.Fighting) {
    p.ordered = p.aggressive = p.approachingOrder = false;
    p.task = Activity.Idle;
    p.taskSite = -1;
  }
  if (p.task === Activity.Felling || p.task === Activity.Mining) {
    p.task = Activity.Idle;
    p.taskSite = -1;
  }
  p.autoMode = true;
  p.foe = p.tree = p.target = -1;
  p.hunting = false;
  p.path = [];
  p.activity = Activity.Idle;
}
/**
 * Once a tick for a tree child, before it fights: out past the green's edge (and not on a builder's errand) it breaks
 * off and walks back until it is well inside again. True while it comes back; it does nothing else meanwhile.
 */
export function stepHomeLeash(town: Town, p: Person): boolean {
  let back = returning.get(town);
  // Joining the band or holding a position ends the return even out on the shore's edge.
  if (town.band.has(p.id) || p.holding) {
    back?.delete(p.id);
    return false;
  }
  // In the green, and not on its way back: nothing to do (the rings only ever add to the green).
  if (!back?.has(p.id) && greenAt(town, p.position) >= homeLeashRules.edge) return false;
  const ground = groundFor(town, p);
  if (!ground) {
    back?.delete(p.id);
    return false;
  }
  const here = ground(p.position);
  if (!back?.has(p.id)) {
    if (here >= homeLeashRules.edge) return false;
    // A builder fetching what its site lacks from afar is on its errand, and comes back too once struck out there; one
    // sent at a hostile place's stones goes where it was sent.
    const errand =
      ((p.task === Activity.Building || p.task === Activity.Roadwork) && p.activity !== Activity.Fighting) || targetedDungeon(p) >= 0;
    if (errand) return false;
    if (!back) returning.set(town, (back = new Set()));
    back.add(p.id);
    breakOff(town, p);
  }
  if (here >= homeLeashRules.inside) {
    back!.delete(p.id);
    p.path = [];
    if (p.activity === Activity.Moving) p.activity = Activity.Idle;
    p.until = p.scheduleAt = town.time;
    return false;
  }
  if (p.moving() && p.activity === Activity.Moving) return true;
  // Toward its home, else the nearest campfire or home, else the middle of the shore's green.
  const home = ownHome(town, p) ?? refuge(town, p.position),
    to = home ? home.door() : town.world.camp();
  if (!town.walkTo(p, town.grid.nearestWalkable(to))) {
    back!.delete(p.id);
    return false;
  }
  p.activity = Activity.Moving;
  return true;
}
/** Forgets units that are gone. */
export function tidyHomeLeash(town: Town): void {
  const back = returning.get(town);
  if (back?.size) for (const id of back) if ((town.person(id)?.health ?? 0) <= 0) back.delete(id);
}
