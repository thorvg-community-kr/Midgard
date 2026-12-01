// Peaks and trees thin where the fight stands behind them (the `arena` experiment). The user wrote on 2026-12-01,
// "the objects that hide the bosses and so on → adjust them with alpha so that they show (adjust the mountains with
// alpha, naturally)". Like the World Tree's branch over Odin (`veilRules`), each peak or tree standing in front of
// Odin, a boss, a knot of the horde or a tree child holding its ground eases to a see-through state and back; nothing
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

export const fadeRules = {
  /** The opacity of a thinned peak or tree, of 255. */
  floor: 110,
  /** Seconds to thin or come back. */
  ease: 0.3,
  /** A subject must stand this many world pixels behind an occluder's foot to be hidden by it. */
  behind: 6,
  /** World pixels the occluder's box grows by while it is thin, so it does not flicker as a subject walks its edge. */
  hold: 18,
  /** A knot of the horde: raiders are gathered into cells this many world pixels across. */
  knot: 96,
};
/** A peak or tree that can stand in front of the fight. */
export interface Occluder {
  scene: SceneNode;
  box: Rect;
  foot: number;
  shown: number;
}
const rows = new WeakMap<WorldRendererState, Occluder[][]>();
/** Registered as a row of scenery is built; the row's list is laid again with it. */
export function occludersOf(s: WorldRendererState, row: number): Occluder[] {
  let all = rows.get(s);
  if (!all) rows.set(s, (all = []));
  return (all[row] = all[row] ?? []);
}
export function clearOccluders(s: WorldRendererState, row: number): void {
  const all = rows.get(s);
  if (all?.[row]) all[row] = [];
}
interface Subject { left: number; right: number; top: number; foot: number }
/** What the fight shows: Odin, bosses, the horde by its knots and tree children holding their ground. */
function subjects(town: Town, view: Rect): Subject[] {
  const out: Subject[] = [], inView = (x: number, y: number) => x > view.x - 80 && x < view.x + view.w + 80 && y > view.y - 40 && y < view.y + view.h + 200;
  const odin = odinOf(town);
  if (odin) {
    const at = project(odin.position.x, odin.position.y);
    out.push({ left: at.x - 16, right: at.x + 16, top: at.y - 56, foot: at.y });
  }
  const knots = new Map<number, Subject>();
  for (const beast of town.beasts) {
    // The approach beyond the rim stays behind the ridge: only what has come to the play area is thinned for.
    if (beast.health <= 0 || !beast.raider || !withinSight(town, beast.position)) continue;
    const at = project(beast.position.x, beast.position.y);
    if (!inView(at.x, at.y)) continue;
    if (isBoss(beast) || beast.rank === MonsterRank.Guardian) {
      out.push({ left: at.x - 44, right: at.x + 44, top: at.y - 130, foot: at.y });
      continue;
    }
    const key = Math.floor(at.x / fadeRules.knot) * 4096 + Math.floor(at.y / fadeRules.knot), knot = knots.get(key);
    if (knot) {
      knot.left = Math.min(knot.left, at.x - 10); knot.right = Math.max(knot.right, at.x + 10);
      knot.top = Math.min(knot.top, at.y - 26); knot.foot = Math.min(knot.foot, at.y);
    } else knots.set(key, { left: at.x - 10, right: at.x + 10, top: at.y - 26, foot: at.y });
  }
  out.push(...knots.values());
  for (const p of town.folk) {
    if (!p.holding || p.health <= 0) continue;
    const at = project(p.position.x, p.position.y);
    if (inView(at.x, at.y)) out.push({ left: at.x - 8, right: at.x + 8, top: at.y - 20, foot: at.y });
  }
  return out;
}
/** Eases each occluder in view toward thin where a subject stands behind it, else back to whole. */
export function fadeOccluders(s: WorldRendererState, town: Town, elapsed: number): void {
  const all = rows.get(s);
  if (!all) return;
  if (!experiment('arena') || town.titleShowcase) {
    // Switched off with something thin: all of it whole again, once.
    if (thinCount.get(s)) {
      for (const row of all) for (const o of row ?? []) if (o.shown < 1) { o.shown = 1; o.scene.opacity(255); const pick = pickSource(o.scene); if (pick) thinned.delete(pick); }
      thinCount.set(s, 0);
    }
    return;
  }
  let thin = 0;
  const view = viewRect(s), who = subjects(town, view), step = Math.max(0, elapsed) / fadeRules.ease;
  for (const row of all) {
    if (!row) continue;
    for (const o of row) {
      const b = o.box;
      if (b.x > view.x + view.w || b.x + b.w < view.x || b.y > view.y + view.h || b.y + b.h < view.y) {
        if (o.shown < 1) { o.shown = 1; o.scene.opacity(255); const pick = pickSource(o.scene); if (pick) thinned.delete(pick); }
        continue;
      }
      const grow = o.shown < 1 ? fadeRules.hold : 0;
      let covers = false;
      for (const w of who)
        if (w.foot < o.foot - fadeRules.behind && w.right > b.x - grow && w.left < b.x + b.w + grow && w.foot > b.y - grow && w.top < b.y + b.h + grow) {
          covers = true;
          break;
        }
      const floor = fadeRules.floor / 255, target = covers ? floor : 1;
      if (covers || o.shown < 1) ++thin;
      if (o.shown === target) continue;
      o.shown = target < o.shown ? Math.max(target, o.shown - step * (1 - floor)) : Math.min(target, o.shown + step * (1 - floor));
      o.scene.opacity(Math.round(255 * o.shown));
      const pick = pickSource(o.scene);
      if (pick) (o.shown < 1 ? thinned.add(pick) : thinned.delete(pick));
    }
  }
  thinCount.set(s, thin);
}
/** How many occluders were thin or thinning at the last frame, by renderer. */
const thinCount = new WeakMap<WorldRendererState, number>();
/** True for the pick of a tree or peak while it is thinned. */
const thinned = new WeakSet<object>();
export const fadedScenery = (source: object): boolean => thinned.has(source);
