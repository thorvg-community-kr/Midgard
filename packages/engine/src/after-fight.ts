// What a tree child at the base does once a fight is over. The user, 2026-11-30: "After the enemies are killed the units
// fall into Idle... Let's do it like this: enemy > when HP is low, a place to recover (its own home or a campfire) > the
// work it did before > go to the seat > resources around.", then "Units should act based on their own home." So: the
// enemy (the fight's own, `settlement-defence.ts`, `fight`), recovering at its own home or a campfire, the work it did
// before, back to its own home (`own-home.ts`; the seat for one with none), then the work round it. For units at the
// base only: followers keep the band's rules. Nothing here is saved.
import { Structure } from './building-catalog';
import { claimOf, releaseClaim } from './ground-loads';
import { gleanJob } from './behaviour-jobs';
import { siteHasWork } from './construction-work';
import { clearAutomaticConstruction, registerAutomaticConstruction, startAutomaticConstruction } from './automatic-work';
import { digsRoads } from './equipment';
import { foundingSeat } from './gate-progression';
import { add, distance, point, rotated, type Point } from './geometry';
import { Activity, type Person } from './person';
import { isSprout } from './sprouts';
import { homeRules, isHome, ownHome, standingBuilding as standing } from './own-home';
import type { Building } from './town-models';
import type { Town } from './town';
import type { TownState } from './town-state';

export const afterFightRules = {
  /** Below this share of its health a tree child goes to recover. */
  hurt: 0.5,
  /** Health a second while it rests at a home or a campfire: whole from nothing in twenty seconds. */
  mend: 1 / 20,
  /** Tiles from where it rests round a campfire's middle. */
  fireRing: 1.1,
  /** Tiles from its place within which it is there. */
  there: 0.45,
  /** Tiles from its place within which, stopped, it is there too (others may stand on the spot itself). */
  near: 1.2,
  /** Seconds a place it could not walk to is left before it is tried again. */
  retry: 10,
};
/** The work a fight took a tree child from, as it stood when the fight began. */
interface Kept {
  task: Activity;
  site: number;
  goal: Point;
  /** The load it had claimed, or -1. */
  load: number;
}
interface After {
  /** The work to go back to; null when there is none and it goes to the seat. */
  kept: Kept | null;
  /** Walking back to its home (or the seat). */
  home: boolean;
}
interface Rest {
  place: number;
  at: Point;
  /** Clock time health was last given. */
  since: number;
}
interface State {
  after: Map<number, After>;
  rest: Map<number, Rest>;
  /** Until when a unit that could not reach a place to recover leaves it be. */
  refused: Map<number, number>;
}
const states = new WeakMap<TownState, State>();
const stateOf = (town: TownState): State => {
  let s = states.get(town);
  if (!s) states.set(town, (s = { after: new Map(), rest: new Map(), refused: new Map() }));
  return s;
};

/**
 * Remembers what a tree child at the base was about when a fight takes it: its job, site or road, tree or rock, the
 * load it claimed. What it carries stays in its hands. The first fight of a run keeps it; later ones change nothing.
 */
export function keepWork(town: TownState, p: Person): void {
  const s = stateOf(town);
  if (s.after.has(p.id) || !isSprout(p)) return;
  const fought = p.task === Activity.Fighting || p.task === Activity.Moving || p.task === Activity.Holding;
  s.after.set(p.id, {
    kept: fought ? null : { task: p.task, site: p.taskSite, goal: { ...p.goal }, load: claimOf(town, p)?.id ?? -1 },
    home: false,
  });
}
/** Forgets everything of a unit that joined the band: followers keep the band's rules. */
export function forgetAfterFight(town: TownState, p: Person): void {
  const s = states.get(town);
  if (!s) return;
  s.after.delete(p.id);
  s.rest.delete(p.id);
}
/** True while a tree child is on its way to, or resting at, a home or a campfire. */
export const recovering = (town: TownState, p: Person): boolean => !!states.get(town)?.rest.has(p.id);

/** Its own home, else the nearest campfire, else the nearest home; null with neither standing. */
function placeToRecover(town: Town, p: Person): Building | null {
  const own = ownHome(town, p);
  if (own) return own;
  let fire: Building | null = null,
    home: Building | null = null;
  for (const b of town.placed) {
    if (!standing(town, b)) continue;
    if (b.kind === Structure.Campfire) {
      if (!fire || distance(b.center, p.position) < distance(fire.center, p.position)) fire = b;
    } else if (isHome(b) && (!home || distance(b.center, p.position) < distance(home.center, p.position))) home = b;
  }
  return fire ?? home;
}
/** Where it rests: round a campfire, or beside a home's door, each unit at its own angle so they do not heap. */
function restingSpot(town: Town, place: Building, p: Person): Point {
  const turn = (p.id * 2.39996) % (Math.PI * 2);
  if (place.kind === Structure.Campfire) return town.grid.nearestWalkable(add(place.center, rotated(point(afterFightRules.fireRing, 0), turn)));
  return town.grid.nearestWalkable(add(place.door(), rotated(point(0.6, 0), turn)));
}
/** Drops whatever it was about, keeping what it carries, so that it can walk off to recover. */
function free(town: Town, p: Person): void {
  clearAutomaticConstruction(p);
  releaseClaim(town, p);
  p.task = Activity.Idle;
  p.taskSite = p.target = p.tree = p.supplyTarget = p.foe = -1;
  p.supplyRoad = p.ordered = p.approachingOrder = p.aggressive = false;
  p.autoMode = true;
  p.path = [];
  p.until = town.time;
}
/** Walks to the place and rests there until whole. Null when it need not or cannot recover. */
function recover(town: Town, s: State, p: Person): boolean | null {
  let rest = s.rest.get(p.id);
  if (!rest) {
    if (p.health >= afterFightRules.hurt || (s.refused.get(p.id) ?? -Infinity) > town.time) return null;
    const place = placeToRecover(town, p);
    if (!place) return null;
    rest = { place: place.id, at: restingSpot(town, place, p), since: town.time };
    s.rest.set(p.id, rest);
    // Its work is kept for when it is whole again.
    keepWork(town, p);
    free(town, p);
  }
  const place = town.building(rest.place);
  if (!standing(town, place)) {
    // Its place fell or was taken down: another, or none.
    s.rest.delete(p.id);
    return recover(town, s, p);
  }
  const off = distance(p.position, rest.at);
  if (off > afterFightRules.there && (p.moving() || off > afterFightRules.near)) {
    rest.since = town.time;
    if (p.moving() && p.activity === Activity.Moving) return false;
    if (!town.walkTo(p, rest.at)) {
      s.rest.delete(p.id);
      s.refused.set(p.id, town.time + afterFightRules.retry);
      p.activity = Activity.Idle;
      return null;
    }
    p.activity = Activity.Moving;
    // Already as near as it can come: it rests where it stands.
    if (p.moving()) return false;
  }
  // It recovers only there.
  p.path = [];
  p.activity = Activity.Idle;
  p.health = Math.min(1, p.health + (town.time - rest.since) * afterFightRules.mend);
  rest.since = town.time;
  if (p.health < 1) return true;
  s.rest.delete(p.id);
  p.until = p.scheduleAt = town.time;
  return null;
}
/** Takes up the kept work again if it is still there and still wanted. True when it did. */
function takeUp(town: Town, p: Person, kept: Kept): boolean {
  if (kept.load >= 0) {
    const load = town.behaviour.loads.find((l) => l.id === kept.load);
    return !!load && !town.behaviour.claims.has(load.id) && !!gleanJob(town, p, load.at, 0.3);
  }
  switch (kept.task) {
    case Activity.Building: {
      const site = town.building(kept.site);
      if (!site || site.faction !== p.faction || (site.built() && site.health >= 1) || !siteHasWork(town, Activity.Building, site.id)) return false;
      if (!town.orderBuild([p.id], site.id)) return false;
      registerAutomaticConstruction(town, p, p.task, p.taskSite);
      p.ordered = false;
      return startAutomaticConstruction(town, p);
    }
    case Activity.Roadwork: {
      const road = town.roads().road(kept.site);
      if (!road || !digsRoads(p) || (road.built >= 1 && road.paving < 0 && road.wear <= 0) || !siteHasWork(town, Activity.Roadwork, road.id)) return false;
      if (!town.orderRoadwork([p.id], road.id)) return false;
      registerAutomaticConstruction(town, p, p.task, p.taskSite);
      p.ordered = false;
      return Number(p.task) !== Activity.Idle;
    }
    case Activity.Working: {
      // A job at a building: the scheduler sets it to it again.
      const job = town.building(p.job);
      return !!job && job.built() && p.job === kept.site;
    }
    case Activity.Felling:
    case Activity.Mining:
      // The tree or the rock, else one of its stand, as automatic gathering takes it up (`resumeOrder`).
      p.task = kept.task;
      p.taskSite = kept.site;
      p.goal = { ...kept.goal };
      p.autoMode = true;
      p.ordered = false;
      town.resumeOrder(p);
      return Number(p.task) !== Activity.Idle;
    default:
      return false;
  }
}
/** Back to its own home, or to the seat with none; null once it is there, or there is neither. */
function goHome(town: Town, p: Person, after: After): boolean | null {
  const home = ownHome(town, p) ?? foundingSeat(town);
  if (!home) return null;
  const door = home.door();
  if (distance(p.position, door) <= homeRules.back) return null;
  if (after.home && p.moving() && p.activity === Activity.Moving) return false;
  const spot = town.grid.nearestWalkable(add(door, rotated(point(1.5, 0), (p.id * 2.39996) % (Math.PI * 2))));
  if (!town.walkTo(p, spot)) return null;
  after.home = true;
  p.activity = Activity.Moving;
  return false;
}
/**
 * Once a tick for a tree child at the base, before the settlement's scheduler: it recovers when hurt, and out of a
 * fight goes back to the work the fight took it from, else back to its own home (the seat with none), where the
 * scheduler gives it work round it. Null when none of it applies and the scheduler takes over; else what `runMode` returns.
 */
export function stepAfterFight(town: Town, p: Person): boolean | null {
  const s = stateOf(town);
  const resting = recover(town, s, p);
  if (resting !== null) return resting;
  const after = s.after.get(p.id);
  if (!after) return null;
  if (after.kept) {
    const kept = after.kept;
    after.kept = null;
    // Already back at it (a fight it took up itself leaves its work in place and resumes it), or taken up again now.
    const already = kept.task !== Activity.Idle && p.task === kept.task && p.taskSite === kept.site;
    if (already || takeUp(town, p, kept)) {
      s.after.delete(p.id);
      return false;
    }
  }
  // What it carries was its work too: the scheduler takes it to the stores.
  if (!after.home && p.carrying > 0) {
    s.after.delete(p.id);
    p.until = p.scheduleAt = town.time;
    return null;
  }
  const walking = goHome(town, p, after);
  if (walking !== null) return walking;
  // There, or no seat: the scheduler gives it the work round it.
  s.after.delete(p.id);
  if (p.activity === Activity.Moving || p.activity === Activity.Holding) p.activity = Activity.Idle;
  p.until = p.scheduleAt = town.time;
  return null;
}
/** Forgets units that are gone. */
export function tidyAfterFight(town: Town): void {
  const s = states.get(town);
  if (!s) return;
  for (const [id, until] of s.refused) if (until <= town.time) s.refused.delete(id);
  for (const map of [s.after, s.rest] as Map<number, unknown>[])
    if (map.size) for (const id of map.keys()) if ((town.person(id)?.health ?? 0) <= 0) map.delete(id);
}
