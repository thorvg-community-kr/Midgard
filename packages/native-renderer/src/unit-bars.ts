// Settlers show a delayed health chip when hurt; a tree child shows a small bar while hurt.
import { odinOf } from '../../engine/src/odin-identity';
import { project, type Point } from '../../engine/src/geometry';
import { viewRect } from './world-depth';
import { Role, type Person } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { ShapeNode } from './paint';
import { combatLayers, tone } from './combat-paint';
import type { WorldRendererState } from './world-renderer-state';
import { isSprout } from '../../engine/src/sprouts';
import { sproutHeight } from './sprout-appearance';
import { isOdin } from '../../engine/src/odin-identity';
import { odinHeight } from './odin-figure';

/** How long the chip holds after a blow before it starts to catch up, and its catch-up speed. */
export const chipHold = 0.4;
const chipRate = 0.9;
export interface BarTrack {
  shown: number;
  chip: number;
  hurtAt: number;
  seen: number;
}
/** A colour's rectangles in painter order. Unchanged bars keep their native path between frames. */
class BarShape extends ShapeNode {
  private used = 0;
  rect(x: number, y: number, w: number, h: number, radius = 0): void {
    const index = this.used++, old = this.commands[index];
    if (old?.[0] === 'R' && old[1] === Math.fround(x) && old[2] === Math.fround(y) &&
        old[3] === Math.fround(w) && old[4] === Math.fround(h) && old[5] === Math.fround(radius)) return;
    this.commands.length = index;
    this.appendRect(x, y, w, h, radius, radius);
  }
  finish(): void {
    if (this.commands.length > this.used) {
      this.commands.length = this.used;
      this.pathVersion++;
      this.version++;
    }
    this.opacity(this.used ? 255 : 0);
    this.used = 0;
  }
}
interface Shapes {
  back: BarShape;
  chip: BarShape;
  friend: BarShape;
  /** Odin's bar when little is left. */
  low: BarShape;
}
interface BarState {
  town: Town;
  tracks: Map<string, BarTrack>;
  /** The tree children with a bar to draw or settle: one at full health is not tracked at all. */
  small: Set<number>;
  shapes: Shapes;
}
const states = new WeakMap<WorldRendererState, BarState>();
export function barTracksOf(s: WorldRendererState): ReadonlyMap<string, BarTrack> {
  return states.get(s)?.tracks ?? new Map();
}
export function barShapesOf(s: WorldRendererState): Readonly<Shapes> | undefined {
  return states.get(s)?.shapes;
}
/** Most bars drawn at once; the least important give way first. */
export const maxBars = 40;
/** In a crowd a tree child's bar shows only within this many tiles of Odin, and only for the nearest `most` hurt. */
export const crowdBars = { near: 6, most: 16 };

function track(state: BarState, key: string, fraction: number, now: number): BarTrack {
  let t = state.tracks.get(key);
  if (!t) {
    t = { shown: fraction, chip: fraction, hurtAt: -1, seen: now };
    state.tracks.set(key, t);
  }
  const dt = Math.max(0, Math.min(0.25, now - t.seen));
  if (fraction < t.shown - 1e-4) t.hurtAt = now;
  t.shown = fraction;
  if (fraction >= t.chip) t.chip = fraction;
  else if (now - t.hurtAt >= chipHold)
    t.chip = Math.max(fraction, t.chip - dt * (chipRate * 0.4 + (t.chip - fraction) * chipRate * 4));
  t.seen = now;
  return t;
}
function bar(
  shapes: Shapes,
  x: number,
  y: number,
  width: number,
  height: number,
  t: BarTrack,
  edge = 1,
  fill = shapes.friend,
): void {
  shapes.back.rect(x - width / 2 - edge, y - edge, width + 2 * edge, height + 2 * edge, edge);
  if (t.chip > t.shown)
    shapes.chip.rect(x - width / 2 + width * t.shown, y, width * (t.chip - t.shown), height);
  if (t.shown > 0) fill.rect(x - width / 2, y, width * t.shown, height);
}
/**
 * Bars grow with the zoom only as its square root about `at` (the widest view of a desktop), so they read at the
 * widest view and do not swell into slabs at the closest; the world sizes below are those at `at`.
 */
export const barRules = { at: 2.45 };
const barShrink = (zoom: number): number => Math.sqrt(barRules.at / (zoom || barRules.at));
/**
 * Odin's bar is the run's life: about twice a tree child's in a crowd, just over his hat, and rust when little is left.
 */
export const odinBar = { width: 18, height: 2.05, edge: 0.6, gap: 2.4, low: 1 / 3 };
const player = (p: Person) => p.faction === 0 && p.role === Role.Resident;

/** The visible health bars share one shape per colour. */
export function updateUnitBars(s: WorldRendererState, town: Town, selected: readonly number[] = []): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    const shapes: Shapes = {
      back: new BarShape().fill(...tone.ink, 215),
      chip: new BarShape().fill(...tone.peach),
      friend: new BarShape().fill(...tone.leaf),
      low: new BarShape().fill(...tone.rust),
    };
    if (state) for (const shape of Object.values(state.shapes)) combatLayers(s).bars.remove(shape);
    state = { town, tracks: new Map(), small: new Set(), shapes };
    states.set(s, state);
  }
  const { shapes } = state,
    layer = combatLayers(s).bars;
  for (const shape of Object.values(shapes)) {
    if (!layer.children.includes(shape)) layer.add(shape);
  }
  const now = town.clock(),
    seen = new Set<string>(),
    chosen = new Set(selected),
    view = viewRect(s),
    // A bar over someone off the screen is not drawn (its health is still followed).
    offScreen = (foot: Point, above: number) =>
      s.viewWidth > 0 && (foot.x + 16 < view.x || foot.x - 16 > view.x + view.w || foot.y + 8 < view.y || foot.y - above > view.y + view.h);
  const k = barShrink(s.view.zoom),
    wanted: { priority: number; draw: () => void }[] = [],
    odin = odinOf(town),
    smalls: { gap: number; draw: () => void; priority: number }[] = [];
  for (const p of town.people()) {
    const at = p.position;
    if (!player(p) || p.inside || p.visibility() < 0.5 || s.currentVisibility.sample(at) < 119)
      continue;
    // A tree child shows a small bar only while it is hurt, and gives way to everyone else's.
    const small = isSprout(p);
    if (small) {
      if (p.downedAt >= 0 || p.health <= 0) continue;
      if (p.health >= 0.995 && !state.small.has(p.id)) continue;
      const key = `p${p.id}`,
        fraction = Math.max(0, Math.min(1, p.health)),
        t = track(state, key, fraction, now);
      if (fraction >= 0.995 && t.chip <= t.shown) {
        state.small.delete(p.id);
        continue;
      }
      state.small.add(p.id);
      seen.add(key);
      // Bars over a whole crowd are the loudest marks on screen: only those near Odin show theirs.
      const gap = odin ? Math.hypot(at.x - odin.position.x, at.y - odin.position.y) : 0;
      if (gap > crowdBars.near) continue;
      const foot = project(at.x, at.y);
      if (offScreen(foot, sproutHeight + 6)) continue;
      smalls.push({ gap, priority: 40 + (1 - fraction) * 10, draw: () => bar(shapes, foot.x, foot.y - sproutHeight - 3 * k, 8 * k, 1.6 * k, t, k) });
      continue;
    }
    const foot = project(at.x, at.y);
    if (offScreen(foot, odinHeight + 8)) {
      if (p.downedAt < 0) {
        const key = `p${p.id}`;
        if (state.tracks.has(key)) {
          seen.add(key);
          track(state, key, Math.max(0, Math.min(1, p.health)), now);
        }
      }
      continue;
    }
    // Odin lying a moment shows no bar; nobody else lies downed.
    if (p.downedAt >= 0) continue;
    const key = `p${p.id}`,
      fraction = Math.max(0, Math.min(1, p.health)),
      t = track(state, key, fraction, now);
    seen.add(key);
    if (fraction >= 0.995 && !chosen.has(p.id) && t.chip <= t.shown) continue;
    wanted.push({
      priority: (chosen.has(p.id) ? 85 : 70) + (1 - fraction) * 10,
      draw: () => {
        if (!isOdin(p)) return bar(shapes, foot.x, foot.y - 31, 14, 2.2, t);
        const height = odinBar.height * k;
        bar(shapes, foot.x, foot.y - odinHeight - odinBar.gap * k - height, odinBar.width * k, height, t, odinBar.edge * k,
          fraction <= odinBar.low ? shapes.low : shapes.friend);
      },
    });
  }
  if (smalls.length > crowdBars.most) smalls.sort((a, b) => a.gap - b.gap);
  wanted.push(...smalls.slice(0, crowdBars.most));
  if (wanted.length > maxBars) wanted.sort((a, b) => b.priority - a.priority);
  for (let i = 0; i < Math.min(maxBars, wanted.length); i++) wanted[i].draw();
  for (const shape of Object.values(shapes)) shape.finish();
  for (const key of state.tracks.keys()) if (!seen.has(key)) state.tracks.delete(key);
}
