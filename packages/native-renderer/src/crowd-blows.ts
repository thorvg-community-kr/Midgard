// A fight between crowds: every blow of a tree child, and every blow on one, is two to four small flat chips for
// a quarter of a second, by the shape of the weapon, and never a number. Chips come from one pool that the crowd
// cannot overdraw; they are sorted with the world by the row of ground they land in, one shared node a row.
import { project, type Point } from '../../engine/src/geometry';
import { combatItem } from '../../engine/src/equipment';
import type { Hit, Monster } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/skill-catalog';
import type { Town } from '../../engine/src/town';
import { Rect } from '../../native-ui/src/types';
import { DepthSlot } from './combat-depth';
import { combatLayers, ease, jitter, onView } from './combat-paint';
import { fightShape, inkOf, type FightShape } from './fight-shapes';
import { monsterHeight } from './monster-rank-look';
import { SceneNode, type Rgb, type ShapeNode } from './paint';
import type { WorldRendererState } from './world-renderer-state';

export const crowdRules = {
  /** Chips alive at once, whatever the size of the fight. */
  chips: 120,
  /** Chips beyond the pool kept for the marks of Odin's own spear, so the crowd never starves them. */
  reserve: 28,
  /** Above this share of the pool a blow keeps only its first two chips. */
  lean: 0.5,
  life: 0.25,
  /** Screen pixels to a pixel of the traced sheet: a chip is a few pixels at the usual zoom. */
  scale: 0.19,
  /** Rows of ground with chips at once. */
  rows: 28,
  /** A row without chips for this long gives its place in the world's order back. */
  idle: 1.2,
};
type Where = 'row' | 'ground' | 'air';
interface Chip {
  node: ShapeNode;
  key: string;
  home: ShapeNode[];
  at: number;
  life: number;
  x: number;
  y: number;
  vx: number;
  vy: number;
  fall: number;
  angle: number;
  size: number;
  /** A dart keeps its size and flies in; a chip shrinks away at its end. */
  flies: boolean;
}
interface Row {
  slot: DepthSlot;
  free: Map<string, ShapeNode[]>;
  last: number;
}
interface CrowdState {
  town: Town;
  chips: Chip[];
  rows: Map<number, Row>;
  ground: SceneNode;
  air: SceneNode;
  free: Map<string, ShapeNode[]>;
}
const states = new WeakMap<WorldRendererState, CrowdState>();
/** Live chips, for tests and measurements. */
export const crowdChipsOf = (s: WorldRendererState): number => states.get(s)?.chips.length ?? 0;
export const crowdRowsOf = (s: WorldRendererState): number => states.get(s)?.rows.size ?? 0;

function clear(s: WorldRendererState, state: CrowdState): void {
  for (const row of state.rows.values()) row.slot.detach();
  s.combatGround.remove(state.ground);
  combatLayers(s).effects.remove(state.air);
}
function stateOf(s: WorldRendererState, town: Town): CrowdState {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) clear(s, state);
    state = { town, chips: [], rows: new Map(), ground: new SceneNode(), air: new SceneNode(), free: new Map() };
    states.set(s, state);
  }
  if (!s.combatGround.children.includes(state.ground)) s.combatGround.add(state.ground);
  const air = combatLayers(s).effects;
  if (!air.children.includes(state.air)) air.add(state.air);
  return state;
}
/** The shared node of the row of ground `at` lies in: its chips draw in front of every figure of that row. */
function rowOf(s: WorldRendererState, state: CrowdState, at: Point, now: number): Row | null {
  const index = Math.floor(at.x + at.y);
  let row = state.rows.get(index);
  if (!row) {
    if (state.rows.size >= crowdRules.rows) return null;
    row = { slot: new DepthSlot(`crowd:${index}`), free: new Map(), last: now };
    state.rows.set(index, row);
    const edge = (index + 0.999 - (at.x + at.y)) / 2,
      front = { x: at.x + edge, y: at.y + edge },
      foot = project(front.x, front.y);
    // Never culled, never moved: a row joins the world's order once.
    row.slot.place(s, front, new Rect(-1e6, foot.y - 96, 2e6, 128));
  }
  row.last = now;
  return row;
}
function chip(
  state: CrowdState,
  where: Where,
  row: Row | null,
  shape: FightShape,
  color: Rgb | undefined,
  fields: Omit<Chip, 'node' | 'key' | 'home'>,
  reserved = false,
): void {
  if (state.chips.length >= crowdRules.chips + (reserved ? crowdRules.reserve : 0) || (where === 'row' && !row)) return;
  const key = color ? `${shape}:${color.join(',')}` : shape,
    pool = where === 'row' ? row!.free : state.free;
  let home = pool.get(key);
  if (!home) pool.set(key, (home = []));
  let node = home.pop();
  if (!node) {
    node = fightShape(shape, crowdRules.scale, color);
    (where === 'row' ? row!.slot.node : where === 'ground' ? state.ground : state.air).add(node);
  }
  node.opacity(255);
  state.chips.push({ node, key, home, ...fields });
}
const wood = inkOf('glass.shade'),
  sand = inkOf('thatch');
/** The two chips a weapon knocks loose, by its shape. */
function chipsOf(visual: string | null | undefined, crush: boolean): [FightShape, FightShape] {
  if (crush) return ['earthChipA', 'earthChipB'];
  switch (visual) {
    case 'sword':
    case 'spear':
      return ['barkChipA', 'barkChipB'];
    case 'bow':
    case 'staff':
      return ['coldChipA', 'coldChipB'];
    default:
      return ['woodChipA', 'woodChipB'];
  }
}
/**
 * One blow in a crowd. By a tree child on an enemy: two chips by its weapon and, while the pool has room, two of
 * rime off the brow; an arrow flies in first; a maul leaves a scoop on the ground. On a tree child: two warm chips.
 */
export function crowdBlow(s: WorldRendererState, town: Town, hit: Hit, monsters: readonly Monster[]): void {
  if (hit.blocked || (hit.onPerson && hit.person < 0) || !onView(s, hit.to)) return;
  const state = stateOf(s, town);
  if (state.chips.length >= crowdRules.chips) return;
  const now = hit.at,
    seed = Number(hit.serial % 100000n),
    lean = state.chips.length > crowdRules.chips * crowdRules.lean,
    foe = hit.onPerson || hit.creature === undefined ? undefined : monsters.find((m) => m.id === hit.creature),
    row = rowOf(s, state, hit.to, now),
    at = project(hit.to.x, hit.to.y),
    from = project(hit.from.x, hit.from.y),
    way = Math.atan2(at.y - from.y, at.x - from.x || 1e-6),
    height = hit.onPerson ? 9 : foe ? monsterHeight(town, foe, s) * 0.62 : 8,
    life = crowdRules.life,
    fly = (i: number, spread: number, reach: number) => {
      const a = way + (i % 2 ? spread : -spread) + (jitter(seed, i) - 0.5) * 0.5;
      return { vx: Math.cos(a) * reach, vy: Math.sin(a) * reach * 0.7 - 2, angle: a, fall: 4 };
    },
    base = { at: now, life, x: at.x, y: at.y - height, size: 1, flies: false };
  if (hit.onPerson) {
    // Struck: two warm chips fly off the tree child, back along the blow.
    for (const i of [0, 1])
      chip(state, 'row', row, i ? 'woodChipB' : 'barkChipA', i ? wood : sand, { ...base, ...fly(i, 0.6, 6 + jitter(seed, i + 4) * 3), size: 0.8 });
    return;
  }
  const striker = town.person(hit.attacker ?? hit.person),
    item = striker ? combatItem(striker) : null,
    crush = hit.strike === StrikeKind.Crush && item?.hands === 2,
    [a, b] = chipsOf(item?.visual, crush);
  if (hit.ranged) {
    // The arrow comes in over the last stretch and breaks at the brow.
    const length = Math.min(46, Math.hypot(at.x - from.x, at.y - from.y) * 0.5);
    chip(state, 'air', null, 'dart', wood, {
      at: now - 0.02,
      life: 0.09,
      x: at.x - Math.cos(way) * length,
      y: at.y - height - Math.sin(way) * length,
      vx: Math.cos(way) * length,
      vy: Math.sin(way) * length,
      fall: 0,
      angle: way,
      size: 1.25,
      flies: true,
    });
  }
  if (crush) {
    // A maul's weight is on the ground: one scoop under the figures and the earth it throws.
    chip(state, 'ground', null, 'earthScoop', undefined, { ...base, y: at.y + 1, vx: 0, vy: 0, fall: 0, angle: 0, size: 1.6, life: 0.23 });
    for (const i of [0, 1]) chip(state, 'row', row, i ? b : a, undefined, { ...base, y: at.y - 2, ...fly(i, 1.2, 7), life: 0.23 });
    return;
  }
  const delay = hit.ranged ? 0.05 : 0;
  for (const i of [0, 1]) chip(state, 'row', row, i ? b : a, undefined, { ...base, at: now + delay, ...fly(i, 0.55, 6 + jitter(seed, i + 8) * 3) });
  // The cold chips of an arrow are the brow's own; any other weapon also shears two off the rime.
  if (lean || hit.ranged) return;
  for (const i of [2, 3])
    chip(state, 'row', row, i === 2 ? 'rimeChipA' : 'rimeChipB', undefined, { ...base, y: base.y - 2, ...fly(i, 1.5, 5 + jitter(seed, i + 8) * 3), size: 0.7, life: 0.11 + life * 0.5 });
}
/** Where Gungnir passes through an enemy: two chips of rime off its brow, from Odin's own share of the pool. */
export function spearMark(s: WorldRendererState, town: Town, at: Point, from: Point, height: number, seed: number, time: number): void {
  if (!onView(s, at)) return;
  const state = stateOf(s, town),
    row = rowOf(s, state, at, time),
    foot = project(at.x, at.y),
    start = project(from.x, from.y),
    way = Math.atan2(foot.y - start.y, foot.x - start.x || 1e-6);
  for (const i of [0, 1]) {
    const a = way + (i ? 2.2 : -2.2) + (jitter(seed, i) - 0.5) * 0.5;
    chip(
      state,
      'row',
      row,
      i ? 'rimeChipB' : 'rimeChipA',
      undefined,
      { at: time, life: 0.3, x: foot.x, y: foot.y - height, vx: Math.cos(a) * 9, vy: Math.sin(a) * 6 - 4, fall: 5, angle: a, size: 1.15, flies: false },
      true,
    );
  }
}
/** Poses every live chip and gives finished ones back to their pools. */
export function updateCrowdBlows(s: WorldRendererState, town: Town): void {
  const state = states.get(s);
  if (!state) return;
  if (state.town !== town) {
    clear(s, state);
    states.delete(s);
    return;
  }
  const now = town.clock();
  let kept = 0;
  for (const c of state.chips) {
    const t = (now - c.at) / c.life;
    if (t >= 1 || t < -4) {
      c.node.opacity(0);
      c.home.push(c.node);
      continue;
    }
    state.chips[kept++] = c;
    if (t < 0) {
      c.node.opacity(0);
      continue;
    }
    c.node.opacity(255);
    // Flat to the end: a chip leaves by shrinking, never by fading.
    const travel = c.flies ? t : ease.out(t),
      k = c.size * (c.flies || t < 0.6 ? 1 : 1 - 0.75 * ((t - 0.6) / 0.4)),
      cos = Math.cos(c.angle) * k,
      sin = Math.sin(c.angle) * k;
    c.node.transform([cos, -sin, c.x + c.vx * travel, sin, cos, c.y + c.vy * travel + c.fall * t * t, 0, 0, 1]);
  }
  state.chips.length = kept;
  for (const [index, row] of state.rows) {
    if (now - row.last > crowdRules.idle + crowdRules.life) {
      row.slot.detach();
      state.rows.delete(index);
    }
  }
}
