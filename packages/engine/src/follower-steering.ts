// How a follower of Odin's crowd moves to its place: steered, not stepped. Its place is laid out a few times a
// second; walked to as a goal, the follower would hurry, arrive, stand, and set off again at the next layout, the
// stutter of a crowd that follows. Steered, it walks with Odin's own velocity and eases toward where its place is
// by now, so its speed and heading change smoothly and it never stops while he walks.
import { distance, point, type Point } from './geometry';
import { odinOf } from './odin-identity';
import type { Person } from './person';
import type { Band } from './odin-band-state';
import type { WalkGrid } from './walk-paths';
import { screenPace } from './screen-pace';

export const followRules = {
  /** Per second: how quickly a follower closes the gap to its place. */
  gain: 2.2,
  /** Per second: how quickly a follower's velocity takes up the one it wants (its inertia). */
  ease: 10,
  /** Tiles a place is carried along with Odin since it was laid out, at most. */
  carry: 1.5,
  /** A follower that has coasted past its place by less than this as Odin stops stays where it is. */
  overshoot: 0.45,
  /** A follower this near its place, with Odin standing, has arrived. */
  settle: 0.03,
  /** Tiles a second under which Odin stands. */
  still: 0.05,
};

interface Leader {
  at: Point;
  time: number;
  velocity: Point;
  /** Where Odin stood when the places were last laid out, and when that was. */
  anchor: Point;
  laidAt: number;
}
/** Odin's last place and velocity, for the crowd of each town; not saved. */
const leaders = new WeakMap<object, Leader>();
/** Each follower's velocity, in tiles a second; not saved, a load starts everyone at rest. */
const velocities = new WeakMap<Person, Point>();

interface FollowTown {
  time: number;
  band: Band;
  grid: WalkGrid;
  folk: Person[];
}
/** Odin's velocity and where he stood when the places were laid out, kept up once a tick. */
function leaderOf(town: FollowTown, odin: Person, dt: number): Leader {
  let leader = leaders.get(town);
  if (!leader)
    leaders.set(town, (leader = { at: { ...odin.position }, time: town.time, velocity: point(), anchor: { ...odin.position }, laidAt: town.band.laidAt }));
  if (town.time > leader.time) {
    const span = town.time - leader.time,
      // Seen on the last tick, his place then is where he stood when this tick's layout was made, before he moved.
      fresh = span <= dt * 1.5;
    if (town.band.laidAt !== leader.laidAt) {
      leader.anchor = fresh && town.band.laidAt === town.time ? { ...leader.at } : { ...odin.position };
      leader.laidAt = town.band.laidAt;
    }
    // A leap (his return to the camp) is not a velocity.
    leader.velocity =
      !fresh || distance(leader.at, odin.position) > 1 ? point() : point((odin.position.x - leader.at.x) / span, (odin.position.y - leader.at.y) / span);
    leader.at = { ...odin.position };
    leader.time = town.time;
  }
  return leader;
}

/** Forgets a follower's velocity: a fight, a search or anything but steering has moved them. */
export function stopSteering(p: Person): void {
  velocities.delete(p);
}

/**
 * Moves a follower going straight to its place by `dt` seconds, at most `fastest` tiles a second. False when steering
 * does not apply (not a straight way to a place, or the step is not clear); then the follower walks as anyone does.
 */
export function steerFollower(town: FollowTown, p: Person, dt: number, fastest: number): boolean {
  // Only the one straight leg to the place is steered; a way round, or a place it is not going to, is walked.
  if (p.path.length !== 1 || dt <= 0 || (!velocities.has(p) && distance(p.path[0], p.goal) > 0.01)) {
    velocities.delete(p);
    return false;
  }
  const odin = odinOf(town);
  if (!odin) return fail(p, p.goal);
  const band = town.band,
    // The place as laid out is the goal; the path's one point is where it is by now.
    place = p.goal,
    leader = leaderOf(town, odin, dt),
    velocity0 = leader.velocity,
    walking = Math.hypot(velocity0.x, velocity0.y) > followRules.still,
    // A trailing place was laid out where Odin was a moment ago; it has gone on with him since.
    carried = band.streaming && !band.posted ? point(odin.position.x - leader.anchor.x, odin.position.y - leader.anchor.y) : point(),
    aim = Math.hypot(carried.x, carried.y) < followRules.carry ? point(place.x + carried.x, place.y + carried.y) : { ...place };
  let want = walking
    ? point(velocity0.x + (aim.x - p.position.x) * followRules.gain, velocity0.y + (aim.y - p.position.y) * followRules.gain)
    : point((aim.x - p.position.x) * followRules.gain, (aim.y - p.position.y) * followRules.gain);
  // As Odin does, a follower goes as fast up and down the screen as across it.
  const wanted = Math.hypot(want.x, want.y),
    most = fastest * screenPace(want);
  if (wanted > most) want = point((want.x * most) / wanted, (want.y * most) / wanted);
  const was = velocities.get(p) ?? point(),
    take = Math.min(1, followRules.ease * dt),
    velocity: Point = point(was.x + (want.x - was.x) * take, was.y + (want.y - was.y) * take),
    next = point(p.position.x + velocity.x * dt, p.position.y + velocity.y * dt);
  // Coasting past the place as he stops, a follower stops where it is instead of turning back for a hair.
  const past = (aim.x - p.position.x) * was.x + (aim.y - p.position.y) * was.y < 0;
  if (!walking && past && distance(p.position, aim) <= followRules.overshoot) {
    p.path = [];
    velocities.delete(p);
    return true;
  }
  if (!walking && distance(next, aim) <= followRules.settle) {
    // Arrived while he stands: the last hair is a step onto the place.
    if (!town.grid.walkable(aim) || !town.grid.clear(p.position, aim, Infinity, true)) return fail(p, place);
    p.position = aim;
    p.path = [];
    velocities.delete(p);
    return true;
  }
  if (!town.grid.walkable(next) || !town.grid.clear(p.position, next, Infinity, true) || !town.grid.clear(next, aim, Infinity, true))
    return fail(p, place);
  p.position = next;
  p.path[0] = aim;
  velocities.set(p, velocity);
  return true;
}
/** Steering gives up: the follower walks to the place as laid out. */
function fail(p: Person, place: Point): boolean {
  velocities.delete(p);
  p.path[0] = { ...place };
  return false;
}
