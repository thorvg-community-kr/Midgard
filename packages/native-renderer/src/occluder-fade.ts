// Trees and rocks thin where the fight stands behind them (the `arena` experiment). The user wrote on 2026-12-01,
// "the objects that hide the bosses and so on → adjust them with alpha so that they show (adjust the mountains with
// alpha, naturally)". Like the World Tree's branch over Odin (`veilRules`), each tree, peak, rib or bed of rock standing in
// front of Odin, a boss, a knot of the horde, a tree child holding its ground, a newborn or a merge of the last two
// seconds, or (with the camera close) any tree child in view, eases to a see-through state and back; nothing
// is drawn over it, it only thins, its shadow stays, and a click passes through it while it is thin.
import { project } from '../../engine/src/geometry';
import { experiment } from '../../engine/src/experiments';
import { isBoss } from '../../engine/src/boss-raids';
import { odinOf } from '../../engine/src/odin-identity';
import { withinSight } from '../../engine/src/play-area';
import { MonsterRank } from '../../engine/src/combat-events';
import type { Town } from '../../engine/src/town';
import type { SceneNode } from './paint';
import type { WorldRendererState } from './world-renderer-state';
import { viewRect } from './world-depth';
import { Rect } from '../../native-ui/src/types';
import { pickSource } from './world-pick-registry';
import { newbornHeld } from '../../engine/src/newborn-pose';
import { recentMerges } from '../../engine/src/sprout-merge';
import { isSprout } from '../../engine/src/sprouts';

export const fadeRules = {
  /** The opacity of a thinned peak or tree, of 255. */
  floor: 110,
  /** The lowest a layer thinned over others goes, of 255: two over one subject show it about as one alone does, and a
   * wall of more is not let fade to nothing (their boxes overlap more than their drawings do). */
  deepest: 60,
  /** Seconds to thin or come back. */
  ease: 0.3,
  /** A subject must stand this many world pixels behind an occluder's foot to be hidden by it. */
  behind: 6,
  /** World pixels the occluder's box grows by while it is thin, so it does not flicker as a subject walks its edge. */
  hold: 18,
  /** A knot of the horde: raiders are gathered into cells this many world pixels across. */
  knot: 96,
  /**
   * At most this many thin at once for the horde's knots and the children holding their ground. A see-through tree or
   * rock of several shapes is drawn apart and laid over the picture (about three hundredths of a millisecond each on
   * the desktop measured), so the knots nearest Odin thin first and one already thin keeps its place before a new one.
   * Whatever stands in front of Odin or a boss always thins, however much of it there is.
   */
  most: 12,
  /** The camera this close (zoom) or closer counts every tree child in view as a subject (the user, 2026-12-05: "When
   * zoomed in the alpha adjustment is still needed"); it stops below `farther`, so nothing flickers at the line. */
  close: 4,
  farther: 3.6,
  /** At most this many tree children, nearest Odin, are subjects while close. */
  closeChildren: 32,
  /** While close, the cap on what thins for knots and children. Few trees are in view that close. */
  closeMost: 24,
  /** Seconds a newborn or a merge (the three drawn in, the one risen) is a subject of its own at any zoom, uncapped. */
  fresh: 2,
};
/** Per renderer: whether the camera counts as close, the highest tree child id seen and when each newer one was seen. */
const near = new WeakMap<WorldRendererState, { town: Town; close: boolean; seen: number; born: Map<number, number> }>();
/** A peak or tree that can stand in front of the fight. */
export interface Occluder {
  scene: SceneNode;
  box: Rect;
  foot: number;
  shown: number;
  /** What it is (`tree:x:y:i`, `peak:x:y`): a row drawn again keeps what was thin thin. */
  key: string;
}
const rows = new WeakMap<WorldRendererState, Occluder[][]>();
/** Those thin or thinning now, by renderer. */
const active = new WeakMap<WorldRendererState, Set<Occluder>>();
const activeOf = (s: WorldRendererState): Set<Occluder> => {
  let set = active.get(s);
  if (!set) active.set(s, (set = new Set()));
  return set;
};
/** Registered as a row of scenery is built; `was` (from `clearOccluders`) keeps a thin one as thin as it was. */
export function addOccluder(s: WorldRendererState, row: number, o: Occluder, was?: ReadonlyMap<string, number>): void {
  let all = rows.get(s);
  if (!all) rows.set(s, (all = []));
  (all[row] = all[row] ?? []).push(o);
  const shown = was?.get(o.key);
  if (shown === undefined) return;
  o.shown = shown;
  o.scene.opacity(Math.round(255 * shown));
  const pick = pickSource(o.scene);
  if (pick) thinned.add(pick);
  activeOf(s).add(o);
}
/** Forgets a row's occluders before it is built again, and tells how thin those that were thin were. */
export function clearOccluders(s: WorldRendererState, row: number): Map<string, number> {
  const all = rows.get(s), was = new Map<string, number>(), set = active.get(s);
  for (const o of all?.[row] ?? []) {
    if (o.shown >= 1) continue;
    was.set(o.key, o.shown);
    set?.delete(o);
    const pick = pickSource(o.scene);
    if (pick) thinned.delete(pick);
  }
  if (all?.[row]) all[row] = [];
  return was;
}
interface Subject { left: number; right: number; top: number; foot: number; rank: number }
/** What the fight shows: Odin, bosses, the horde by its knots and tree children holding their ground; ranked by what
 * matters first: Odin, a boss, then the nearest to Odin. */
function subjects(s: WorldRendererState, town: Town, view: Rect): Subject[] {
  const out: Subject[] = [], inView = (x: number, y: number) => x > view.x - 80 && x < view.x + view.w + 80 && y > view.y - 40 && y < view.y + view.h + 200;
  const odin = odinOf(town), at0 = odin ? project(odin.position.x, odin.position.y) : null;
  if (at0) out.push({ left: at0.x - 16, right: at0.x + 16, top: at0.y - 56, foot: at0.y, rank: 0 });
  const knots = new Map<number, Subject>();
  for (const beast of town.beasts) {
    // The approach beyond the rim stays behind the ridge: only what has come to the play area is thinned for.
    if (beast.health <= 0 || !beast.raider || !withinSight(town, beast.position)) continue;
    const at = project(beast.position.x, beast.position.y);
    if (!inView(at.x, at.y)) continue;
    if (isBoss(beast) || beast.rank === MonsterRank.Guardian) {
      out.push({ left: at.x - 44, right: at.x + 44, top: at.y - 130, foot: at.y, rank: 1 });
      continue;
    }
    const key = Math.floor(at.x / fadeRules.knot) * 4096 + Math.floor(at.y / fadeRules.knot), knot = knots.get(key);
    if (knot) {
      knot.left = Math.min(knot.left, at.x - 10); knot.right = Math.max(knot.right, at.x + 10);
      knot.top = Math.min(knot.top, at.y - 26); knot.foot = Math.min(knot.foot, at.y);
    } else knots.set(key, { left: at.x - 10, right: at.x + 10, top: at.y - 26, foot: at.y, rank: 2 });
  }
  const rest: Subject[] = [...knots.values()];
  // A town loaded or begun anew starts over: whoever it holds at its first sight is no newborn.
  let mem = near.get(s);
  if (!mem || mem.town !== town) near.set(s, (mem = { town, close: false, seen: Infinity, born: new Map() }));
  const zoom = s.view.zoom;
  mem.close = mem.close ? zoom >= fadeRules.farther : zoom >= fadeRules.close;
  // The tree Odin gives life to: its children come out at its foot.
  if (town.giving && town.giving.since >= 0) {
    const w = town.map().width(), at = project((town.giving.cell % w) + 0.5, Math.floor(town.giving.cell / w) + 0.5);
    if (inView(at.x, at.y)) out.push({ left: at.x - 14, right: at.x + 14, top: at.y - 24, foot: at.y, rank: 1 });
  }
  // The fresh: tree children first seen in the last seconds (a birth) and the merges' risen ones and those drawn in.
  const fresh = new Set<number>();
  for (const m of recentMerges(town))
    if (town.time - m.at <= fadeRules.fresh) {
      fresh.add(m.keeper);
      for (const a of m.absorbed) {
        const at = project(a.from.x, a.from.y);
        if (inView(at.x, at.y)) out.push({ left: at.x - 8, right: at.x + 8, top: at.y - 20, foot: at.y, rank: 1 });
      }
    }
  for (const [id, t] of mem.born) if (town.time - t > fadeRules.fresh || t > town.time) mem.born.delete(id);
  let top = mem.seen;
  const children: Subject[] = [];
  for (const p of town.folk) {
    if (p.health <= 0 || !isSprout(p)) continue;
    if (p.id > mem.seen && mem.seen !== Infinity) mem.born.set(p.id, town.time);
    top = mem.seen === Infinity ? Math.max(top === Infinity ? -1 : top, p.id) : Math.max(top, p.id);
    const moment = mem.born.has(p.id) || fresh.has(p.id) || newbornHeld(town, p);
    if (!moment && !p.holding && !mem.close) continue;
    const at = project(p.position.x, p.position.y);
    if (!inView(at.x, at.y)) continue;
    const w = { left: at.x - 8, right: at.x + 8, top: at.y - 20, foot: at.y, rank: 2 };
    if (moment) out.push({ ...w, rank: 1 });
    else if (p.holding) rest.push(w);
    else children.push(w);
  }
  mem.seen = top === Infinity ? -1 : top;
  if (children.length) {
    const d = (w: Subject) => (at0 ? Math.hypot((w.left + w.right) / 2 - at0.x, w.foot - at0.y) : 0);
    children.sort((a, b) => d(a) - d(b));
    rest.push(...children.slice(0, fadeRules.closeChildren));
  }
  // The nearer to Odin on the screen, the sooner it is thinned for.
  for (const w of rest) w.rank = 2 + (at0 ? Math.hypot((w.left + w.right) / 2 - at0.x, w.foot - at0.y) / 4096 : 0);
  return out.concat(rest);
}
function thinTo(o: Occluder, shown: number): void {
  if (o.shown === shown) return;
  o.shown = shown;
  o.scene.opacity(Math.round(255 * shown));
  const pick = pickSource(o.scene);
  if (pick) (shown < 1 ? thinned.add(pick) : thinned.delete(pick));
}
/** Eases each occluder in view toward thin where a subject stands behind it, else back to whole. Only the rows in
 * view are looked at; what is thin is kept apart, so leaving the view or the switch makes it whole at once. */
export function fadeOccluders(s: WorldRendererState, town: Town, elapsed: number): void {
  const all = rows.get(s), set = active.get(s);
  if (!all) return;
  if (!experiment('arena') || town.titleShowcase) {
    // Switched off with something thin: all of it whole again, once.
    if (set?.size) {
      for (const o of set) thinTo(o, 1);
      set.clear();
    }
    return;
  }
  const view = viewRect(s), who = subjects(s, town, view), step = Math.max(0, elapsed) / fadeRules.ease,
    floor = fadeRules.floor / 255, inView = (b: Rect) => !(b.x > view.x + view.w || b.x + b.w < view.x || b.y > view.y + view.h || b.y + b.h < view.y);
  const covering: { o: Occluder; order: number; over: Subject[] }[] = [];
  if (who.length)
    for (let row = 0; row < all.length; ++row) {
      const list = all[row], bounds = s.treeBounds[row];
      if (!list?.length || !bounds || !inView(bounds)) continue;
      for (const o of list) {
        const b = o.box;
        if (!inView(b)) continue;
        const grow = o.shown < 1 ? fadeRules.hold : 0;
        // Each tests every subject on its own: two standing one before the other over the same subject both thin.
        let rank = Infinity, over: Subject[] | null = null;
        for (const w of who)
          if (w.foot < o.foot - fadeRules.behind && w.right > b.x - grow && w.left < b.x + b.w + grow && w.foot > b.y - grow && w.top < b.y + b.h + grow) {
            rank = Math.min(rank, w.rank);
            (over ??= []).push(w);
          }
        // One already thin keeps its place before a new one of the same standing: no flicker at the cap.
        if (over) covering.push({ o, order: rank * 2 + (o.shown < 1 ? 0 : 1), over });
      }
    }
  // All that covers Odin or a boss, then the nearest knots and children up to the cap.
  covering.sort((a, b) => a.order - b.order);
  let rest = 0;
  const kept = covering.filter((c) => c.order < 4 || ++rest <= (near.get(s)?.close ? fadeRules.closeMost : fadeRules.most));
  // Layers thinned one over another must not add up to a wall again: over a subject covered by n of them each lets
  // through the n-th root of what one alone lets through, so together they show it as one does.
  const layers = new Map<Subject, number>();
  for (const c of kept) for (const w of c.over) layers.set(w, (layers.get(w) ?? 0) + 1);
  const thin = activeOf(s), chosen = new Map<Occluder, number>();
  for (const c of kept) {
    const n = Math.max(...c.over.map((w) => layers.get(w) ?? 1));
    chosen.set(c.o, n > 1 ? Math.max(fadeRules.deepest / 255, 1 - Math.pow(1 - floor, 1 / n)) : floor);
    thin.add(c.o);
  }
  for (const o of thin) {
    // Out of view: whole at once.
    if (!chosen.has(o) && !inView(o.box)) {
      thinTo(o, 1);
      thin.delete(o);
      continue;
    }
    const target = chosen.get(o) ?? 1;
    thinTo(o, target < o.shown ? Math.max(target, o.shown - step * (1 - floor)) : Math.min(target, o.shown + step * (1 - floor)));
    if (o.shown >= 1) thin.delete(o);
  }
}
/** True for the pick of a tree or peak while it is thinned. */
const thinned = new WeakSet<object>();
export const fadedScenery = (source: object): boolean => thinned.has(source);
