// What a boss tears out of the land (`boss-wreck.ts`): a tree is uprooted and thrown away from the blow in a short
// turning arc, the map's own tree picture (`picture` of `boss-held.ts`) with its shadow running under it, and breaks
// where it lands into splinters, leaves and a little of the ground's dust; a rock bursts into chips of stone and dust
// where it stood. Flat two tones, particles of the one system; at most `most` trees in the air at once, fewer pieces in a
// crowd, none with reduced motion (the tree is simply gone). Every time is the engine's wreck; this only reads them.
import { burningTrees, wrecksOf, type Wreck } from '../../engine/src/boss-wreck';
import { hash01 } from '../../engine/src/numeric';
import { project, type Point } from '../../engine/src/geometry';
import type { Town } from '../../engine/src/town';
import { shade } from '../../content/src/midgard-palette';
import { Rect } from '../../native-ui/src/types';
import { ease, unit } from './combat-paint';
import { inFront } from './combat-depth';
import { SceneNode, ShapeNode } from './paint';
import { charPaint } from './world-trees';
import { crowded, picture, pose, type Piece } from './boss-held';
import { smallCloud } from './footfall-dust';
import { onDashLane } from './dash-wake';
import { burstAt, streamAt } from './particles/particle-emitters';
import { odinOf } from '../../engine/src/odin-identity';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

export const wreckFxRules = {
  /** Trees in the air at once; past it a tree only bursts into leaves where it stood. */
  most: 8,
  /** Seconds in the air, tiles thrown, pixels of the arc's height, and the turns it makes on the way. */
  flight: [0.5, 0.7] as const,
  throw: [1.4, 2.6] as const,
  arc: [26, 44] as const,
  spin: [1.6, 2.6] as const,
  /** Surtr's burning trees drawn alight at once (the nearest Odin), and the heights (world pixels) flames lick up at. */
  burning: 12,
  flames: [4, 22, 40, 56] as const,
  /** A burning tree chars in flat steps: [seconds alight or share of its burn, wood charred, crown charred]. The wood
   * goes black within its first second, the crown in three steps, so its last second is a black snag in flames. */
  char: [[0.35, 0.55, 0], [0.8, 0.85, 0.2], [0.4, 0.9, 0.45], [0.62, 0.92, 0.7], [0.82, 0.95, 0.9]] as const,
};
/** A charred copy of a burning tree, laid in its row over the tree itself. */
interface Charred { step: number; paint: SceneNode; row: number }
interface Flying {
  wreck: Wreck;
  piece: Piece;
  shadow: ShapeNode;
  to: Point;
  lands: number;
  arc: number;
  spin: number;
}
interface WreckFxState {
  town: Town;
  next: number;
  flying: Flying[];
  charred: Map<string, Charred>;
}
const states = new WeakMap<WorldRendererState, WreckFxState>();
const wood = ['wood', 'wood.shade'].map(namedTone), stone = ['stone', 'stone.shade'].map(namedTone);

/** One frame of what bosses have torn out of the land. */
export function updateBossWrecks(s: WorldRendererState, town: Town): void {
  const list = wrecksOf(town);
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) {
      for (const f of state.flying) drop(s, f);
      for (const c of state.charred.values()) s.rows[c.row]?.remove(c.paint);
    }
    // A town come anew starts from what it has: nothing wrecked before is thrown again.
    state = { town, next: (list.at(-1)?.serial ?? 0) + 1, flying: [], charred: new Map() };
    states.set(s, state);
  }
  const now = town.clock();
  for (const wreck of list) {
    if (wreck.serial < state.next) continue;
    state.next = wreck.serial + 1;
    if (s.reducedMotion || now - wreck.at > 0.5) continue;
    if (wreck.burnt) ash(s, town, wreck);
    else begin(s, town, state, wreck);
  }
  if (!s.reducedMotion) alight(s, town, now);
  char(s, town, state, now);
  state.flying = state.flying.filter((f) => {
    if (now < f.lands) {
      fly(s, f, now);
      return true;
    }
    land(s, town, f.wreck, f.to, f.lands);
    drop(s, f);
    return false;
  });
}
function begin(s: WorldRendererState, town: Town, state: WreckFxState, wreck: Wreck): void {
  const seed = wreck.serial * 7919 + wreck.cell, u = (salt: number) => hash01(seed, wreck.cell, salt, 0xb055),
    few = crowded(town);
  if (wreck.item === 'rock') {
    burstAt(s, town, 'slam-chunk', {
      foot: wreck.foot, seed, at: wreck.at, tones: stone, toneB: namedTone('stone.shade'),
      change: { count: few ? 3 : 6, speed: [60, 110], size: [2, 3] },
    });
    if (!onDashLane(s, wreck.foot, wreck.at)) smallCloud(s, town, wreck.foot, seed + 1, wreck.at, few ? 2 : 3, 1.3);
    return;
  }
  // Clods and leaves where it tore out of the ground.
  burstAt(s, town, 'boss-leaf', { foot: wreck.foot, lift: 20, seed: seed + 2, at: wreck.at, change: few ? { count: 2 } : undefined });
  if (state.flying.length >= wreckFxRules.most) return;
  const away = Math.atan2(wreck.foot.y - wreck.from.y, wreck.foot.x - wreck.from.x) + (u(1) - 0.5) * 0.8,
    r = wreckFxRules, by = r.throw[0] + (r.throw[1] - r.throw[0]) * u(2),
    to = { x: wreck.foot.x + Math.cos(away) * by, y: wreck.foot.y + Math.sin(away) * by },
    sideways = project(to.x, to.y).x >= project(wreck.foot.x, wreck.foot.y).x ? 1 : -1,
    piece = picture(s, town, `wreck-${wreck.serial}`, 'tree', wreck.cell, wreck.index),
    shadow = new ShapeNode().fill(...shade('void'), 80);
  s.combatGround.add(shadow);
  const flying: Flying = {
    wreck, piece, shadow, to,
    lands: wreck.at + r.flight[0] + (r.flight[1] - r.flight[0]) * u(3),
    arc: r.arc[0] + (r.arc[1] - r.arc[0]) * u(4),
    spin: sideways * (r.spin[0] + (r.spin[1] - r.spin[0]) * u(5)),
  };
  state.flying.push(flying);
  fly(s, flying, wreck.at);
}
/** Lifted out of its foot and thrown over in a turning arc, its shadow on the ground under it. */
function fly(s: WorldRendererState, f: Flying, now: number): void {
  const t = unit((now - f.wreck.at) / Math.max(1e-6, f.lands - f.wreck.at)), u = ease.out(t),
    ground = { x: f.wreck.foot.x + (f.to.x - f.wreck.foot.x) * u, y: f.wreck.foot.y + (f.to.y - f.wreck.foot.y) * u },
    gp = project(ground.x, ground.y), height = f.arc * 4 * t * (1 - t),
    at = { x: gp.x, y: gp.y - height };
  pose(f.piece, at, f.spin * t, 1, 1 - 0.2 * t);
  const k = 1 / (1 + height / 50), r = 14 * k;
  f.shadow.reset().appendCircle(gp.x, gp.y, r, r * 0.45);
  f.piece.slot.place(s, inFront(ground, 0.1), new Rect(at.x - 90, at.y - 140, 180, gp.y - at.y + 170));
}
/** It breaks where it lands: splinters, leaves and the ground's dust. */
function land(s: WorldRendererState, town: Town, wreck: Wreck, at: Point, when: number): void {
  const seed = wreck.serial * 104729 + 3, few = crowded(town);
  burstAt(s, town, 'finish-chip', { foot: at, seed, at: when, tones: wood, change: { count: few ? 3 : 6 } });
  burstAt(s, town, 'boss-leaf', { foot: at, lift: 8, seed: seed + 1, at: when, change: few ? { count: 2 } : undefined });
  smallCloud(s, town, at, seed + 2, when, few ? 2 : 3, 1.2);
}
function drop(s: WorldRendererState, f: Flying): void {
  f.piece.slot.detach();
  s.combatGround.remove(f.shadow);
}
/** Surtr's burning trees: flame tongues licking up the tree, embers and a little smoke, char flecks rising. */
function alight(s: WorldRendererState, town: Town, now: number): void {
  const odin = odinOf(town), trees = [...burningTrees(town)];
  if (!trees.length) return;
  if (odin) trees.sort((a, b) => Math.hypot(a.foot.x - odin.position.x, a.foot.y - odin.position.y) - Math.hypot(b.foot.x - odin.position.x, b.foot.y - odin.position.y));
  const few = crowded(town);
  for (const tree of trees.slice(0, wreckFxRules.burning)) {
    // It catches from the foot up over its first second, and sinks back as it nears its end.
    const age = now - tree.at, left = tree.until - now,
      grown = Math.min(1, age / 1) * Math.min(1, left / 0.8), key = `burn-tree-${tree.cell}-${tree.at}`;
    if (grown <= 0) continue;
    for (const [i, lift] of wreckFxRules.flames.entries()) {
      if (i / wreckFxRules.flames.length > grown || (few && i % 2)) continue;
      streamAt(s, town, `${key}-${i}`, 'slam-tongue', 3.2, { foot: tree.foot, lift, seed: tree.cell * 31 + i, change: { count: 1, scatter: [7 - i, 3] } });
    }
    streamAt(s, town, `${key}-ember`, 'slam-ember', few ? 2 : 4, { foot: tree.foot, lift: 40, seed: tree.cell * 37 });
    streamAt(s, town, `${key}-char`, 'burn-char', few ? 2 : 4, { foot: tree.foot, lift: 30, seed: tree.cell * 41 });
    if (!few) streamAt(s, town, `${key}-smoke`, 'ruin-smoke', 0.8, { foot: tree.foot, lift: 50, seed: tree.cell * 43 });
  }
}
/** Each burning tree (the nearest Odin, at most `burning`) drawn over itself a flat step blacker as it burns. */
function char(s: WorldRendererState, town: Town, state: WreckFxState, now: number): void {
  const odin = odinOf(town), trees = [...burningTrees(town)], seen = new Set<string>(), map = town.map();
  if (odin) trees.sort((a, b) => Math.hypot(a.foot.x - odin.position.x, a.foot.y - odin.position.y) - Math.hypot(b.foot.x - odin.position.x, b.foot.y - odin.position.y));
  for (const tree of trees.slice(0, wreckFxRules.burning)) {
    const key = `${tree.cell}:${tree.index}:${tree.at}`, age = now - tree.at, share = age / Math.max(1e-6, tree.until - tree.at);
    let step = -1;
    for (const [i, [from]] of wreckFxRules.char.entries()) if (i < 2 ? age >= from : share >= from) step = i;
    if (step < 0) continue;
    seen.add(key);
    const had = state.charred.get(key);
    if (had?.step === step) continue;
    const [, wood, crown] = wreckFxRules.char[step], paint = charPaint(town, tree.cell, tree.index, wood, crown);
    if (had) s.rows[had.row]?.remove(had.paint);
    if (!paint) {
      state.charred.delete(key);
      continue;
    }
    const row = Math.max(0, Math.min(s.rows.length - 1, (tree.cell % map.width()) + Math.trunc(tree.cell / map.width())));
    s.rows[row]?.add(paint);
    state.charred.set(key, { step, paint, row });
  }
  for (const [key, c] of state.charred) if (!seen.has(key)) {
    s.rows[c.row]?.remove(c.paint);
    state.charred.delete(key);
  }
}
/** A burnt tree falls to ash where it stood: char and embers, and a puff of the ground's dust. */
function ash(s: WorldRendererState, town: Town, wreck: Wreck): void {
  const seed = wreck.serial * 104729 + 9, few = crowded(town);
  burstAt(s, town, 'burn-char', { foot: wreck.foot, lift: 18, seed, at: wreck.at, change: { count: few ? 4 : 9, speed: [10, 30] } });
  burstAt(s, town, 'slam-ember', { foot: wreck.foot, lift: 24, seed: seed + 1, at: wreck.at, change: few ? { count: 2 } : undefined });
  smallCloud(s, town, wreck.foot, seed + 2, wreck.at, few ? 2 : 3, 1.1);
}
