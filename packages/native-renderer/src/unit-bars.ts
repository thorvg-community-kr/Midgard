// Settlers show a delayed chip when hurt and a bleed-out ring when downed; a tree child a small bar while hurt.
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
interface Shapes {
  back: ShapeNode;
  chip: ShapeNode;
  friend: ShapeNode;
  ringBack: ShapeNode;
  ring: ShapeNode;
  ringUrgent: ShapeNode;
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
): void {
  shapes.back.appendRect(x - width / 2 - 1, y - 1, width + 2, height + 2, 1, 1);
  if (t.chip > t.shown)
    shapes.chip.appendRect(x - width / 2 + width * t.shown, y, width * (t.chip - t.shown), height);
  if (t.shown > 0) shapes.friend.appendRect(x - width / 2, y, width * t.shown, height);
}
const player = (p: Person) => p.faction === 0 && p.role === Role.Resident;

/** Redraws every bar and ring in a handful of shared shapes. */
export function updateUnitBars(s: WorldRendererState, town: Town, selected: readonly number[] = []): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    const shapes: Shapes = {
      back: new ShapeNode().fill(...tone.ink, 215),
      chip: new ShapeNode().fill(...tone.peach),
      friend: new ShapeNode().fill(...tone.leaf),
      ringBack: new ShapeNode().fill(...tone.ink, 200),
      ring: new ShapeNode().fill(...tone.peach),
      ringUrgent: new ShapeNode().fill(...tone.rust),
    };
    if (state) for (const shape of Object.values(state.shapes)) combatLayers(s).bars.remove(shape);
    state = { town, tracks: new Map(), small: new Set(), shapes };
    states.set(s, state);
  }
  const { shapes } = state,
    layer = combatLayers(s).bars;
  for (const shape of Object.values(shapes)) {
    shape.reset();
    if (!layer.children.includes(shape)) layer.add(shape);
  }
  const now = town.clock(),
    seen = new Set<string>(),
    chosen = new Set(selected),
    view = viewRect(s),
    // A bar or ring over someone off the screen is not drawn (its health is still followed).
    offScreen = (foot: Point, above: number) =>
      s.viewWidth > 0 && (foot.x + 16 < view.x || foot.x - 16 > view.x + view.w || foot.y + 8 < view.y || foot.y - above > view.y + view.h);
  const wanted: { priority: number; draw: () => void }[] = [],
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
      smalls.push({ gap, priority: 40 + (1 - fraction) * 10, draw: () => bar(shapes, foot.x, foot.y - sproutHeight - 3, 8, 1.6, t) });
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
      // Odin stands taller than a resident: his bar clears the hat.
      draw: () => bar(shapes, foot.x, foot.y - (isOdin(p) ? odinHeight + 3 : 31), 14, 2.2, t),
    });
  }
  if (smalls.length > crowdBars.most) smalls.sort((a, b) => a.gap - b.gap);
  wanted.push(...smalls.slice(0, crowdBars.most));
  if (wanted.length > maxBars) wanted.sort((a, b) => b.priority - a.priority);
  for (let i = 0; i < Math.min(maxBars, wanted.length); i++) wanted[i].draw();
  for (const key of state.tracks.keys()) if (!seen.has(key)) state.tracks.delete(key);
}
