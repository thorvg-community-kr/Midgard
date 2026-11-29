// A tree child at work does not fight alone. With recognition tight (the user, 2026-11-29: "By attack range I mean the
// attack recognition range"), Odin and his band no longer go for a raider from afar, so a raider reaches the workers.
// One that is struck, or that a monster is about to strike, keeps what it carries and runs to the band and Odin (or
// to the seat when no band is in reach) and stands among them; its pursuer comes within the band's reach and the band
// fights it by the tight rule. Once there, it goes back to work when its foe is gone or out of reach. Followers and a
// posted line fight as before. Nothing is saved.
import { distance, type Point } from './geometry';
import { contactReach, meleeTarget } from './monster-engagement';
import { creaturesNear } from './nearby-units';
import { bandMiddle, wayToBand } from './odin-band';
import { odinOf } from './odin-identity';
import { Activity, type Monster, type Person } from './person';
import { foundingSeat } from './gate-progression';
import { releaseClaim } from './ground-loads';
import { hostileFoe, monsterNotice, strikingAt } from './fight-reach';
import { isSprout } from './sprouts';
import { isFighterType } from './unit-types';
import { pictureOf, raidedAt } from './settlement-defence';
import { rankRules } from './monster-ranks';
import type { Town } from './town';

export const flightRules = {
  /** Tiles from a worker within which a monster that has picked it is about to strike. */
  about: contactReach + 0.8,
  /** Tiles from Odin within which his band is in reach of a worker that runs; farther, it runs to the seat. */
  band: 24,
  /** Seconds between looks at the way while running: Odin and the band move. */
  replan: 0.5,
  /** Tiles of its foe beyond its notice at which one that has reached the band goes back to work. */
  lost: 2,
};
/**
 * Who runs rather than fights when struck at work: a worker. The fighting kinds (warrior, archer, mage, breaker) stand
 * and fight, and defend the base (`settlement-defence.ts`).
 */
export function fleesWhenStruck(p: Person): boolean {
  return isSprout(p) && !isFighterType(p);
}
/** The monster that strikes `p`, or has picked it and is about to; null with none. */
function threatOf(town: Town, p: Person): Monster | null {
  let best: Monster | null = null,
    gap = Infinity;
  for (const m of creaturesNear(town, p.position, Math.max(flightRules.about, rankRules.spitReach + 0.5)))
    if (hostileFoe(m) && (strikingAt(m) === p || meleeTarget(m) === p)) {
      const d = distance(m.position, p.position);
      if ((strikingAt(m) === p || d <= flightRules.about) && d < gap) [best, gap] = [m, d];
    }
  return best;
}
/** Where a worker runs: to Odin while he stands with a band in reach, else to the seat; null with neither. */
function haven(town: Town, p: Person): { at: Point; room: number } | null {
  const odin = odinOf(town),
    seat = foundingSeat(town),
    // A seat under attack is no shelter, nor is anywhere raiders stand: it steps aside instead (`stepShelter`).
    seatStruck = !!seat && (pictureOf(town).attacks.some((a) => a.key === seat.id) || raidedAt(town, seat.door())),
    // The band is where it keeps its ground, which need not be where Odin stands.
    band = odin && town.band.members.length ? bandMiddle(town, odin) : null,
    up = !!odin && odin.downedAt < 0;
  if (up && band && distance(band, p.position) <= flightRules.band && !raidedAt(town, band)) return { at: band, room: 2 };
  if (seat && !seatStruck) return { at: seat.center, room: seat.footprint().half + 1.5 };
  if (up && distance(odin!.position, p.position) <= flightRules.band && !raidedAt(town, odin!.position)) return { at: odin!.position, room: 2 };
  return null;
}
/**
 * In `fight()`, before a tree child at work takes up a foe: true when it runs instead (or already runs), and must not
 * fight this tick.
 */
export function flees(town: Town, p: Person): boolean {
  if (!fleesWhenStruck(p) || town.band.has(p.id) || p.holding) {
    town.behaviour.flights.delete(p.id);
    return false;
  }
  const flights = town.behaviour.flights,
    flight = flights.get(p.id);
  const foe = threatOf(town, p);
  if (flight) {
    if (foe) flight.foe = foe.id;
    return true;
  }
  if (!foe) return false;
  const to = haven(town, p);
  if (!to || distance(p.position, to.at) <= to.room) return false;
  // Whatever it was about is dropped; what it carries comes with it.
  releaseClaim(town, p);
  p.ordered = p.aggressive = false;
  p.task = Activity.Idle;
  p.tree = p.target = p.foe = p.taskSite = -1;
  p.path = [];
  flights.set(p.id, { foe: foe.id, arrived: false, counted: false, planAt: -Infinity, to: { ...to.at } });
  ++town.behaviour.tally.fled;
  return true;
}
/** Once a tick for a tree child that runs: true while it runs or waits among the band, so that it does nothing else. */
export function stepFlight(town: Town, p: Person, dt: number): boolean {
  const flight = town.behaviour.flights.get(p.id);
  if (!flight) return false;
  const foe = town.creature(flight.foe),
    gone = !foe || !(foe.health > 0) || foe.insideLair;
  const to = haven(town, p);
  if (!to || town.band.has(p.id)) return end(town, p);
  const there = distance(p.position, to.at) <= to.room;
  if (there && !flight.arrived) {
    if (!flight.counted) ++town.behaviour.tally.reached;
    flight.arrived = flight.counted = true;
  }
  if (flight.arrived) {
    // Among the band: it waits there until its foe is gone or out of reach, then goes back to work.
    if (gone || (strikingAt(foe!) !== p && distance(foe!.position, p.position) > monsterNotice(foe!) + flightRules.lost)) return end(town, p);
    p.path = [];
    p.activity = Activity.Idle;
    if (!there) flight.arrived = false;
    return true;
  }
  // Running: kept until it reaches the band, whatever its foe does, so that it never turns at the edge.
  p.activity = Activity.Moving;
  if (town.time >= flight.planAt || distance(flight.to, to.at) > 1.5 || !p.path.length) {
    flight.planAt = town.time + flightRules.replan;
    flight.to = { ...to.at };
    const way = wayToBand(town, p, to.at);
    if (way) p.path = way;
    else if (!town.walkTo(p, to.at)) {
      p.path = [];
      return end(town, p);
    }
  }
  town.walk(p, dt);
  return true;
}
function end(town: Town, p: Person): boolean {
  town.behaviour.flights.delete(p.id);
  p.path = [];
  p.activity = Activity.Idle;
  p.scheduleAt = p.until = town.time;
  return false;
}
