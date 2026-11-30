// The behaviour of a tree child: one state, derived each tick from the band and its own claim, one table of
// transitions, and the effects of each edge in one place (`enter`). What a state does is a job (`behaviour-jobs.ts`)
// or the settlement's scheduler; the work itself runs on the ordinary tick. Residents keep their own scheduler.
import { stepNightRole } from './night-roles';
import { experiment } from './experiments';
import { isFighterType } from './unit-types';
import { gatherJob, gleanJob, jobOf, stepJob } from './behaviour-jobs';
import { forgetAfterFight, keepWork, stepAfterFight, tidyAfterFight } from './after-fight';
import { Mode, behaviourRules } from './behaviour-state';
import { claimOf, putDown, releaseClaim } from './ground-loads';
import { carriedCount } from './carried-resources';
import { handReach, odinNearer, walkToOdin } from './odin-pouch';
import { Product } from './building-catalog';
import { distance } from './geometry';
import { bandLeash, bandMiddle, bandRules } from './odin-band';
import { odinOf } from './odin-identity';
import { Activity, type Person } from './person';
import { finishingStride } from './child-walking';
import type { Town } from './town';
export { Mode, behaviourRules } from './behaviour-state';

/** What a tree child's state is decided by. All of it is band state or transient, so the state is never saved. */
export interface Facts {
  /** Of the band. */
  member: boolean;
  /** The band stands where Odin posted it. */
  posted: boolean;
  /** Called by a rally and not yet beside Odin. */
  called: boolean;
  /** The band has settled and Odin, still, walking or acting, is within its ground with no monster near. */
  onGround: boolean;
  /** Within the band's leash of Odin. */
  inLeash: boolean;
  /** Fighting a foe. */
  fighting: boolean;
  /** Has claimed a load lying on the ground. */
  claimed: boolean;
}
export interface Transition {
  /** The event, in words. */
  on: string;
  from: readonly Mode[];
  when: (facts: Facts) => boolean;
  to: Mode | ((facts: Facts) => Mode);
}
/** The state a unit settles in when nothing is fighting it. */
export function restingMode(f: Facts): Mode {
  if (f.member) return f.posted ? Mode.Hold : f.onGround && !f.called && f.inLeash ? Mode.Forage : Mode.Follow;
  return f.claimed ? Mode.Glean : Mode.Work;
}
const all = [Mode.Work, Mode.Glean, Mode.Follow, Mode.Forage, Mode.Hold];
/** The one table of transitions, tried in order: the first row that fits is taken. */
export const transitions: readonly Transition[] = [
  { on: 'a foe engaged', from: all, when: (f) => f.fighting, to: Mode.Fight },
  { on: 'no foe left', from: [Mode.Fight], when: (f) => !f.fighting, to: restingMode },
  { on: 'joined the band', from: [Mode.Work, Mode.Glean], when: (f) => f.member, to: restingMode },
  { on: 'left the band', from: [Mode.Follow, Mode.Forage, Mode.Hold], when: (f) => !f.member, to: restingMode },
  { on: 'the band posted', from: [Mode.Follow, Mode.Forage], when: (f) => f.posted, to: Mode.Hold },
  { on: 'the band called', from: [Mode.Hold], when: (f) => !f.posted, to: restingMode },
  { on: 'the band keeps its ground', from: [Mode.Follow], when: (f) => f.onGround && !f.called && f.inLeash, to: Mode.Forage },
  { on: 'Odin leaves the ground, a monster nears or he calls', from: [Mode.Forage], when: (f) => !f.onGround || f.called || !f.inLeash, to: Mode.Follow },
  { on: 'a load claimed', from: [Mode.Work], when: (f) => f.claimed, to: Mode.Glean },
  { on: 'the load taken or gone', from: [Mode.Glean], when: (f) => !f.claimed, to: Mode.Work },
];
/** The state after `mode` under `facts`: rows are applied until none fits (a state is reached in one tick). */
export function nextMode(mode: Mode, facts: Facts): Mode {
  for (let step = 0; step < 4; ++step) {
    const row = transitions.find((t) => t.from.includes(mode) && t.when(facts));
    if (!row) break;
    const to = typeof row.to === 'function' ? row.to(facts) : row.to;
    if (to === mode) break;
    mode = to;
  }
  return mode;
}
export function factsOf(town: Town, p: Person): Facts {
  const band = town.band,
    odin = odinOf(town),
    member = band.has(p.id);
  return {
    member,
    posted: member && band.posted,
    called: member && band.called.includes(p.id),
    onGround: town.behaviour.foraging,
    inLeash: !!odin && member && distance(p.position, bandMiddle(town, odin)) <= bandLeash(band.members.length),
    fighting: p.activity === Activity.Fighting,
    claimed: !!claimOf(town, p),
  };
}
/** Stops the work under way, keeping whatever is carried. */
function stopWork(town: Town, p: Person): void {
  releaseClaim(town, p);
  if (p.ordered) return;
  p.tree = p.target = -1;
  p.path = [];
  p.task = Activity.Idle;
  if (p.activity !== Activity.Fighting) p.activity = Activity.Idle;
  p.until = town.time;
}
/** The one place where an edge between two states has its effect. */
function enter(town: Town, p: Person, from: Mode, to: Mode): void {
  if (to === Mode.Fight) {
    // At the base the work it was about is kept for after the fight (`after-fight.ts`).
    if (from === Mode.Work || from === Mode.Glean) keepWork(town, p);
    releaseClaim(town, p);
    // A follower puts down what it carries to fight; it lies where it stood.
    if (from === Mode.Follow || from === Mode.Forage || from === Mode.Hold) putDown(town, p);
    return;
  }
  if (to === Mode.Follow || to === Mode.Forage || to === Mode.Hold) forgetAfterFight(town, p);
  if (from === Mode.Forage) stopWork(town, p);
  if (to === Mode.Forage) {
    // The band's move to its place is over: the unit is free for the work at hand.
    if (p.ordered && p.task === Activity.Moving && p.activity !== Activity.Fighting) {
      p.ordered = p.aggressive = false;
      p.task = Activity.Idle;
      p.activity = Activity.Idle;
      p.path = [];
    }
    p.scheduleAt = p.until = town.time;
  }
  if (to === Mode.Work && from === Mode.Glean) p.scheduleAt = town.time;
}
/** A tree child's state now; an edge since the last tick has its effect. Called once a tick before it acts. */
export function updateMode(town: Town, p: Person): Mode {
  const modes = town.behaviour.modes,
    facts = factsOf(town, p),
    was = modes.get(p.id);
  // A unit first seen (made, or loaded from a save) takes its state from the facts, with no edge.
  const now = was === undefined ? (facts.fighting ? Mode.Fight : restingMode(facts)) : nextMode(was, facts);
  if (was !== undefined && now !== was) enter(town, p, was, now);
  modes.set(p.id, now);
  return now;
}
export const modeOf = (town: Town, p: Person): Mode | undefined => town.behaviour.modes.get(p.id);
/**
 * What a tree child does this tick by its state, before the ordinary tick carries out its activity. True when it has
 * nothing more to do this tick.
 */
export function runMode(town: Town, p: Person, sprout: boolean): boolean {
  const mode = modeOf(town, p);
  switch (mode) {
    case Mode.Fight:
      return false;
    case Mode.Follow:
    case Mode.Hold:
      // The band places them; with no move to make they stand.
      if (p.task === Activity.Idle && !p.ordered) {
        p.path = [];
        p.foe = -1;
        p.activity = Activity.Idle;
        return true;
      }
      return false;
    case Mode.Forage:
      return forage(town, p);
    case Mode.Glean: {
      const job = jobOf(town, p);
      if (job) stepJob(town, p, job);
      return !p.moving();
    }
    default: {
      // Out of a fight: recover when hurt, the work it was about, the seat (`after-fight.ts`); then the scheduler.
      // With the rounds on, who rests, runs or stands to its place by night comes first (`night-roles.ts`).
      const role = stepNightRole(town, p);
      if (role !== null) return role;
      const after = stepAfterFight(town, p);
      return after ?? work(town, p, sprout);
    }
  }
}
/** At the base: the settlement's scheduler; with nothing to do, a load lying near is picked up. */
function work(town: Town, p: Person, sprout: boolean): boolean {
  if (town.time < p.scheduleAt) return false;
  p.scheduleAt = town.time + 0.5;
  town.scheduleAutomatic(p);
  if (p.task !== Activity.Idle || p.activity !== Activity.Idle || p.moving()) return false;
  // A tree child that found nothing to do looks again less often, each at its own beat: a hundred idle ones must not
  // search the land round them every half second.
  if (sprout) p.scheduleAt = town.time + 2 + (p.id % 8) * 0.125;
  return false;
}
/**
 * On the band's ground: a load lying within the leash first, else whatever can be felled or mined there. Its one is
 * taken to the nearer of Odin and a store (`bring`, `odin-pouch.ts`).
 */
function forage(town: Town, p: Person): boolean {
  const odin = odinOf(town);
  if (!odin) return true;
  const job = jobOf(town, p);
  if (job) return !stepJob(town, p, job) && !p.moving();
  if (p.ordered || p.activity === Activity.Fighting) return false;
  if (carriedCount(p) > 0) return bring(town, p, odin);
  if (p.moving()) return false;
  if (town.time < p.scheduleAt) {
    p.activity = Activity.Idle;
    return true;
  }
  const reach = bandLeash(town.band.members.length) - 0.5,
    middle = bandMiddle(town, odin);
  // With the rounds on a band keeping its ground does not work the trees: workers on shift do.
  if (!experiment('rounds') && (gleanJob(town, p, middle, reach) || gatherJob(town, p, middle, reach))) {
    ++town.behaviour.tally.foraged;
    return false;
  }
  p.scheduleAt = town.time + behaviourRules.lookAgain + (p.id % 8) * 0.125;
  // Nothing at hand: back to its own place in the crowd, so that a fight or a felling never leaves the band in a heap.
  if (toPlace(town, p)) return false;
  p.activity = Activity.Idle;
  return true;
}
/** Tiles inside Odin's reach a forager walks, so that its one is drawn and it need not come right up to him. */
const bringInside = 0.4;
/**
 * A forager with its one takes it to the nearer of Odin and a store (`odinNearer`): toward Odin until it is drawn into
 * the pool, or to the store as any worker does. True when it has nothing more to do this tick.
 */
function bring(town: Town, p: Person, odin: Person): boolean {
  // On its way already: the choice was made when it set out.
  if (p.moving() && p.activity === Activity.Hauling) return false;
  const product = p.carrying > 0 ? p.carriedProduct : Product.None;
  if (product === Product.None) {
    if (p.moving() || toPlace(town, p)) return false;
    p.activity = Activity.Idle;
    return true;
  }
  if (distance(p.position, odin.position) <= handReach(town) - bringInside) {
    p.path = [];
    p.activity = Activity.Idle;
    return true;
  }
  const door = town.cargoStorage(p.position, product)?.door() ?? null;
  if (odinNearer(town, p, door) ? walkToOdin(town, p) : town.haulCargo(p)) return false;
  p.activity = Activity.Idle;
  return true;
}
/** Walks an idle forager to its place round the band's ground when it stands off it. False when it is there already. */
function toPlace(town: Town, p: Person): boolean {
  const place = town.band.places.get(p.id);
  // A foot already in flight finishes the approach when the band releases its order.
  // Someone standing inside the same tolerance stays put.
  if (!place || (distance(p.position, place) <= bandRules.stirred && !finishingStride(p, town.time))) return false;
  if (town.grid.clear(p.position, place, Infinity, true)) p.path = [{ ...place }];
  else if (!town.walkTo(p, place)) return false;
  p.activity = Activity.Moving;
  return true;
}
/** True for a unit whose load stays with it after a harvest: a forager, far from the stores. */
export function keepsLoadAfield(town: Town, p: Person): boolean {
  return modeOf(town, p) === Mode.Forage;
}
/** Forgets the state of units that are gone. */
export function tidyModes(town: Town): void {
  tidyAfterFight(town);
  const modes = town.behaviour.modes;
  if (modes.size <= town.folk.length) return;
  for (const id of modes.keys()) if (!town.person(id)) modes.delete(id);
}
