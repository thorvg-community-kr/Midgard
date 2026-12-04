// Velocities and the room a neighbour asks for during this step belong to the current
// walk. A restored person begins from rest. Neither changes the route, task or save.
import { distance, point, type Point } from './geometry';
import { Activity, type Person } from './person';
import type { WalkGrid } from './walk-paths';

const riseSeconds = .13;
/** How near its goal (tiles, two foot widths) a walker that is being shoved aside counts as arrived. */
export const shovedArrival = .08;
const shovedWork = new Set([
  Activity.DeliveringMaterials, Activity.FetchingMaterials, Activity.Felling, Activity.Mining, Activity.Roadwork, Activity.Building,
]);
interface Step { x: number; y: number; time: number }
const strides = new WeakMap<Person, Step>();
const avoidance = new WeakMap<Person, Step>();

export function makeRoom(p: Person, x: number, y: number, now: number): void {
  avoidance.set(p, { x, y, time: now });
}

/** A measuring study may listen for the room a walker makes; nothing in the game does. */
export const roomProbe: { took: ((p: Person, x: number, y: number) => void) | null } = { took: null };

export function takeRoom(p: Person, now: number, dt: number): Step | undefined {
  const step = avoidance.get(p);
  if (step) avoidance.delete(p);
  const fresh = step && now - step.time <= dt * 1.5 + .0001 ? step : undefined;
  if (fresh) roomProbe.took?.(p, fresh.x, fresh.y);
  return fresh;
}

/** Approach velocity in both axes. A reversal spends its first steps braking. */
export function stepVelocity(p: Person, vx: number, vy: number, limit: number, dt: number, now: number): Step {
  let v = strides.get(p);
  if (!v) { v = { x: 0, y: 0, time: now }; strides.set(p, v); }
  if (now < v.time || now - v.time > dt * 1.5 + .0001) v.x = v.y = 0;
  const dx = vx - v.x, dy = vy - v.y;
  const amount = Math.min(1, limit * dt / (riseSeconds * (Math.hypot(dx, dy) || 1)));
  v.x += dx * amount; v.y += dy * amount; v.time = now;
  return v;
}

function recentStep(p: Person, now: number): Step | undefined {
  const v = strides.get(p);
  return v && now >= v.time && now - v.time <= .04 ? v : undefined;
}

export function finishingStride(p: Person, now: number): boolean {
  const v = recentStep(p, now);
  return !!v && v.x * v.x + v.y * v.y > .0001;
}

/** Where an already moving child will be taking its first formation step. */
export function approachFrom(p: Person, now: number): Point {
  const v = recentStep(p, now);
  if (!v) return p.position;
  return { x: p.position.x + v.x / 60, y: p.position.y + v.y / 60 };
}

export function endStride(p: Person): void {
  strides.delete(p);
  avoidance.delete(p);
}

/** Braking speed at this distance, including the distance the next tick will spend. */
export function approachPace(gap: number, pace: number, dt: number): number {
  const acceleration = pace / riseSeconds;
  return Math.min(pace, Math.sqrt(2 * acceleration * gap + (acceleration * dt) ** 2) - acceleration * dt);
}

/** One tree child follows its real navigation waypoints. On straight ground the same
 * cruise pace applies as before. Corners and the last few inches have a braking distance. */
export function walkChild(grid: WalkGrid, p: Person, pace: number, dt: number, now: number): void {
  let next = p.path[0];
  if (!next || dt <= 0) return;
  let gap = distance(p.position, next);
  while (gap < .0005 && p.path.length > 1) {
    p.path.shift(); next = p.path[0]; gap = distance(p.position, next);
  }
  const room = takeRoom(p, now, dt);
  // Shoved on its last inch, it is there: two sent to one point, or one sent beside a planted worker, would
  // otherwise circle each other round it for good, turning left and right at every half turn. Only at work: a fighter's
  // place round its foe and a follower's in the band are kept by their own rules. A builder sent to its place
  // by an order is at work.
  if (room && p.path.length === 1 && gap <= shovedArrival && (shovedWork.has(p.activity) || (p.activity === Activity.Moving && shovedWork.has(p.task)))) {
    p.path.shift();
    endStride(p);
    return;
  }
  // Likewise a corner of the way two walkers both make for: shoved off it and pulled back to it, they would shake there
  // in place for good. Shoved on its last inch, the corner is passed.
  if (room && p.path.length > 1 && gap <= shovedArrival) {
    p.path.shift(); next = p.path[0]; gap = distance(p.position, next);
  }
  const dx = next.x - p.position.x, dy = next.y - p.position.y;
  const ux = dx / (gap || 1), uy = dy / (gap || 1);
  let speed = approachPace(gap, pace, dt);
  if (p.path.length > 1 && speed < pace) {
    const after = p.path[1], ahead = distance(after, next) || 1;
    const along = (ux * (after.x - next.x) + uy * (after.y - next.y)) / ahead;
    speed += (pace - speed) * Math.max(0, along);
  }
  let vx = ux * speed + (room?.x ?? 0), vy = uy * speed + (room?.y ?? 0);
  const wanted = Math.hypot(vx, vy);
  if (wanted > pace) { vx *= pace / wanted; vy *= pace / wanted; }
  const v = stepVelocity(p, vx, vy, pace, dt, now);
  let mx = v.x * dt, my = v.y * dt;
  if (gap < .0015 || mx * ux + my * uy >= gap - .0001) {
    p.position = { ...next }; p.path.shift();
    if (!p.path.length) endStride(p);
    return;
  }
  const at: Point = point(p.position.x + mx, p.position.y + my);
  // Turning momentum can point across the cleared segment, or behind its start.
  const offPath = Math.abs(mx * uy - my * ux) > .0001 || mx * ux + my * uy < 0;
  if (offPath && (!grid.walkable(at) || !grid.clear(p.position, at, Infinity, true))) {
    const along = Math.max(0, mx * ux + my * uy);
    mx = ux * along; my = uy * along;
    v.x = mx / dt; v.y = my / dt;
    p.position = point(p.position.x + mx, p.position.y + my);
  } else p.position = at;
}
