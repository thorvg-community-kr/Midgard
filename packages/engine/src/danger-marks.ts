// Danger marks on the ground: a boss's slam, Surtr's line of fire. Every telegraph that fills (`CombatCue.Telegraph`
// with a duration, `TownState.emit`) is kept here until it strikes. A tree child standing in one steps out of it, as
// Odin's player does, and goes back to what it was about (its place in the line) once the mark has struck: the user's
// known flaw, "tree children cannot step out of a mark", with the placed standing half a tile apart, so that one slam
// covered half a line. Transient: nothing is saved, a load forgets the marks.
import { distance, point, type Point } from './geometry';
import { Activity, type Person } from './person';
// A swing plays to its end (`swinging` in `swing.ts`, not imported: this module is read by `town-state.ts`).
const swinging = (p: Person, now: number): boolean => !!p.swing && now < p.swing.end - 1e-6;

export interface DangerMark {
  at: Point;
  radius: number;
  /** When it strikes. */
  until: number;
}
/** How far past a mark's rim a tree child steps, in tiles; `step` false lets the studies measure the old way. */
export const markRules = { clear: 0.45, step: true };
const marks = new WeakMap<object, DangerMark[]>();
/** A telegraph was laid at `at`: kept until `until`. */
export function noteMark(town: object, at: Point, radius: number, until: number): void {
  if (radius <= 0) return;
  const list = marks.get(town) ?? [];
  list.push({ at: { ...at }, radius, until });
  marks.set(town, list);
}
/** The marks still filling at `now`, the struck ones let go. */
export function liveMarks(town: object, now: number): readonly DangerMark[] {
  const list = marks.get(town);
  if (!list?.length) return [];
  const live = list.filter((m) => m.until > now);
  if (live.length !== list.length) marks.set(town, live);
  return live;
}
interface MarkTown {
  time: number;
  grid: { nearestWalkable(at: Point): Point };
  walkTo(p: Person, to: Point): boolean;
}
/** Where each tree child stepping out of a mark is going, and the mark it leaves. */
const outOf = new WeakMap<Person, { mark: DangerMark; goal: Point }>();
/**
 * One tick of a tree child under a filling mark: it breaks off what it was about and walks straight out of the mark,
 * away from its middle (by its id where it stands on the middle itself). True while it does, so the tick does
 * nothing else with it. A swing plays to its end first. Once the mark has struck it is let be, and its own state
 * takes it back (a placed unit to its place).
 */
export function stepOutOfMark(town: MarkTown, p: Person): boolean {
  if (!markRules.step || p.inside || p.health <= 0 || p.downedAt >= 0) return false;
  const live = liveMarks(town, town.time),
    mark = live.find((m) => distance(m.at, p.position) <= m.radius + 0.1);
  if (!mark) {
    outOf.delete(p);
    return false;
  }
  if (swinging(p, town.time)) return true;
  const kept = outOf.get(p);
  if (kept?.mark === mark && p.moving()) return true;
  const gap = distance(mark.at, p.position),
    angle = gap > 0.05 ? Math.atan2(p.position.y - mark.at.y, p.position.x - mark.at.x) : (p.id * 2.39996) % (Math.PI * 2),
    reach = mark.radius + markRules.clear,
    want = point(mark.at.x + Math.cos(angle) * reach, mark.at.y + Math.sin(angle) * reach),
    // Out of every live mark, not into the next one of a line.
    goal = town.grid.nearestWalkable(live.reduce((at, m) => (distance(m.at, at) < m.radius + 0.1 && m !== mark ? point(at.x + (at.x - m.at.x), at.y + (at.y - m.at.y)) : at), want));
  p.foe = -1;
  p.ordered = p.aggressive = false;
  if (!town.walkTo(p, goal)) return false;
  p.activity = Activity.Moving;
  outOf.set(p, { mark, goal });
  return true;
}
