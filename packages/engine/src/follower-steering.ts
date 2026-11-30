// How a follower of Odin's crowd moves to its place: steered, not stepped. Its place is laid out a few times a
// second; walked to as a goal, the follower would hurry, arrive, stand, and set off again at the next layout, the
// stutter of a crowd that follows. Steered, it leads by Odin's velocity and eases toward its moving place, within
// the child's own pace. A follower farther from its place has room to hurry.
import { distance, point, type Point } from './geometry';
import { odinOf } from './odin-identity';
import type { Person } from './person';
import { hurry, hurryForGap, type Band } from './odin-band-state';
import type { WalkGrid } from './walk-paths';
import { approachPace, endStride, stepVelocity, takeRoom } from './child-walking';
import { screenPace } from './screen-pace';

export const followRules = {
  /** Per second: how quickly a follower closes the gap to its place. */
  gain: 2.2,
  /** Tiles a place is carried along with Odin since it was laid out, at most. */
  carry: 1.5,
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
/** Followers whose last waypoint is being carried along with Odin. */
const steering = new WeakSet<Person>();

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

/** While Odin is walked the crowd's places go on with him between layouts. */
const carrying = (band: Band): boolean => band.streaming && !band.posted;
/** A fight or a detour has taken over the follower's last waypoint. */
export function stopSteering(p: Person): void {
  steering.delete(p);
}

/**
 * Moves a follower going straight to its place by `dt` seconds, from a base pace before catching up. False when
 * steering does not apply (not a straight way to a place, or the step is not clear); then it walks as anyone does.
 */
export function steerFollower(town: FollowTown, p: Person, dt: number, pace: number): boolean {
  // Only the one straight leg to the place is steered; a way round, or a place it is not going to, is walked.
  if (p.path.length !== 1 || dt <= 0 || (!steering.has(p) && distance(p.path[0], p.goal) > 0.01)) {
    steering.delete(p);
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
    carried = carrying(band) ? point(odin.position.x - leader.anchor.x, odin.position.y - leader.anchor.y) : point(),
    aim = Math.hypot(carried.x, carried.y) < followRules.carry ? point(place.x + carried.x, place.y + carried.y) : { ...place };
  const dx = aim.x - p.position.x, dy = aim.y - p.position.y, gap = Math.hypot(dx, dy);
  // The gap to the moving place stays continuous between formation layouts.
  const fastest = pace * hurryForGap(gap);
  const ceiling = fastest * screenPace(gap ? { x: dx, y: dy } : velocity0);
  const speed = approachPace(gap, ceiling, dt);
  const room = takeRoom(p, town.time, dt);
  let vx = walking ? velocity0.x + dx * followRules.gain : dx * speed / (gap || 1);
  let vy = walking ? velocity0.y + dy * followRules.gain : dy * speed / (gap || 1);
  vx += room?.x ?? 0; vy += room?.y ?? 0;
  const wanted = Math.hypot(vx, vy);
  let most = fastest * screenPace({ x: vx, y: vy });
  // Moving with Odin, a follower keeps his pace as well as its offset, within the hurry that lets anyone catch up.
  if (walking && carrying(band)) most = Math.max(most, Math.min(Math.hypot(velocity0.x, velocity0.y) + gap * followRules.gain, pace * hurry * screenPace({ x: vx, y: vy })));
  if (wanted > most) { vx *= most / wanted; vy *= most / wanted; }
  const velocity = stepVelocity(p, vx, vy, most, dt, town.time);
  const next = point(p.position.x + velocity.x * dt, p.position.y + velocity.y * dt);
  if (!walking && (gap < .002 || (velocity.x * dx + velocity.y * dy) * dt >= gap * gap)) {
    if (!town.grid.walkable(aim) || !town.grid.clear(p.position, aim, Infinity, true)) return fail(p, place);
    p.position = aim;
    p.path = [];
    endStride(p);
    steering.delete(p);
    return true;
  }
  if (!town.grid.walkable(next) || !town.grid.clear(p.position, next, Infinity, true) || !town.grid.clear(next, aim, Infinity, true))
    return fail(p, place);
  p.position = next;
  p.path[0] = aim;
  steering.add(p);
  return true;
}
/** Steering gives up: the follower walks to the place as laid out. */
function fail(p: Person, place: Point): boolean {
  steering.delete(p);
  p.path[0] = { ...place };
  return false;
}
