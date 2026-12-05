// The play area: the living shore where the game is played. The user wrote on 2026-11-30, "Let's simplify the game.
// The green part now is the starting area: let work happen only in this zone." and "Drop the other lands, the
// volcano, the snowy mountains and so on. Leave those only as stretches seen here and there; all activity is in this
// green area." It is derived from the map (the living shore round the starting point, `shoreLife`), the same rule
// on every map, and never saved. Odin's side walks, works and builds only inside it; the creatures of the thought
// come in from the land beyond by one of its entries, the one on the screen's right (`way`).
import { distance, point, project, type Point } from './geometry';
import { greenRules, shoreLifeOf } from './shore-life';
import { browOf, bottomWayOf } from './brow-shape';
import { hash01 } from './numeric';
import { isWater, Terrain, unsafeGround } from './world-types';
import { PairMinHeap } from './priority-queue';
import { hostileKind } from './place-order';
import type { WorldMap } from './world-map';
import { worldTreeFoot } from './world-tree-bough';
import { odinOf } from './odin-identity';
import type { TownState } from './town-state';
import type { Footprint } from './geometry';
import { Structure } from './building-catalog';
import { walkingObstacles } from './town-models';

export const playAreaRules = {
  /**
   * The shore is in play where it is green enough to be inside the green: the same line a tree child's ground is
   * drawn by (`greenRules.inside`; `homeLeashRules` in `home-leash.ts` reads it too).
   */
  edge: greenRules.inside,
  /** Walkable land beyond the play area counts as the land beyond when at least this many tiles of it hang together. */
  wideLand: 150,
  /**
   * A group comes out of the land beyond where none of the widest views shows it from anywhere in play, so it is seen
   * coming and never pops into view: what each view shows round Odin's feet, in world pixels of the screen, with the
   * view's whole lean toward the rim (`view-lean.ts`, half its half size either way) and the 32 it is aimed above him.
   * A desktop window of 1440x900 and a phone of 390x844 at their widest zoom (`widestZoom`).
   */
  sight: [
    { across: 440, up: 307, down: 243 },
    { across: 275, up: 627, down: 563 },
  ],
  /** Round a mouth's middle, in world pixels: a figure's own width and height and where Odin stands within his tile.
   * A group gathers behind its mouth, farther out (`streamMuster`). */
  mouthMargin: { across: 12 + 23, up: 32 + 12, down: 4 + 12 },
  /** A mouth is searched for this many steps out through the land beyond; past it, the deepest tile is the mouth. */
  mouthMost: 40,
};
/** A way into the play area over ground that can be walked: a pass between the ridges, or a strand of the shore. */
export interface PlayEntry {
  /** The middle of the stretch of the rim that can be crossed, just outside the play area. */
  gate: Point;
  /** Where its groups come out, in the land beyond: the nearest ground out of every view from the play area. */
  mouth: Point;
  /** Tiles of the rim that can be crossed here. */
  width: number;
  /** Those tiles (cells, `y * width + x`), just outside the play area. */
  rim: number[];
  /**
   * The place of the thought whose kind its creatures are (an index of `map.dungeons()`): the nearest hostile place
   * beyond it, each way in another kind while the map has one. -1 on a map without any.
   */
  lair: number;
}
export interface PlayArea {
  width: number;
  height: number;
  /** 1 for each tile in play, by `y * width + x`. */
  inside: Uint8Array;
  /** 1 for each tile in play or touching one: a foe there is still known to Odin's side. */
  near: Uint8Array;
  /** The tiles that hold it: right and bottom are past its last tile. */
  box: { left: number; top: number; right: number; bottom: number };
  /** The ways in, in a fixed order round the starting point. */
  entries: PlayEntry[];
  /**
   * The one way the horde comes in by (an index of `entries`, -1 on a map without any): the one whose gate lies
   * farthest toward the screen's right of the play area's middle. The others stay as land and bring nobody.
   */
  way: number;
  /**
   * The places whose kinds the one way brings in turn (indices of `map.dungeons()`): of every kind of hostile place
   * the map holds, the one nearest the way's mouth, the nearest first. Empty on a map without any.
   */
  lairs: number[];
  /** 1 for each tile in play on the way in's half: the field, cleared of trees as a new game begins and where none
   * grows back (`clearField`, `regrow`). */
  field: Uint8Array;
  /** The ground of the play area nearest where the World Tree rises: where the creatures march. Null on a map without it. */
  shore: Point | null;
  /** Which way the view leans on that shore, on the screen: straight up over the bay, or toward the tree within the brow. */
  lean?: Point;
  /** How far the view leans up the screen everywhere, a share of half the view: within the brow, up the valley. */
  lift?: number;
  /** How far from that shore, in tiles, the view still leans toward the tree: within the brow, from the settlement. */
  treeReach?: number;
  /** Map 3's band on the screen: the highest and lowest of its ground, in world pixels (`project`), so the view keeps it framed. */
  frame?: { top: number; bottom: number; stage?: { mid: number; depth: number } };
  /** Tiles of the play area that can be walked from the starting point. */
  land: number;
}
/**
 * True when a figure whose feet are at `at` would show in any of the widest views (`playAreaRules.sight`) round Odin
 * standing at `odin`, both in world pixels of the screen (`project`), a figure's own size round it included.
 */
export function inWidestView(odin: Point, at: Point): boolean {
  const margin = playAreaRules.mouthMargin, dy = at.y - odin.y;
  for (const view of playAreaRules.sight)
    if (Math.abs(at.x - odin.x) < view.across + margin.across && dy > -(view.up + margin.down) && dy < view.down + margin.up) return true;
  return false;
}
const walkableGround = (terrain: Terrain): boolean => !isWater(terrain) && !unsafeGround(terrain);
const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
const steps8 = [...sides, [1, 1], [1, -1], [-1, 1], [-1, -1]] as const;

function derive(map: WorldMap): PlayArea {
  const width = map.width(), height = map.height(), cells = width * height, camp = map.camp();
  const inside = new Uint8Array(cells), near = new Uint8Array(cells);
  const box = { left: width, top: height, right: 0, bottom: 0 };
  for (let y = 0; y < height; ++y)
    for (let x = 0; x < width; ++x) {
      if (shoreLifeOf(map, x + 0.5, y + 0.5) < playAreaRules.edge) continue;
      inside[y * width + x] = 1;
      box.left = Math.min(box.left, x);
      box.top = Math.min(box.top, y);
      box.right = Math.max(box.right, x + 1);
      box.bottom = Math.max(box.bottom, y + 1);
    }
  if (box.right <= box.left)
    return { width, height, inside, near, box: { left: 0, top: 0, right: 0, bottom: 0 }, entries: [], way: -1, lairs: [], field: new Uint8Array(cells), shore: null, lean: point(0, -1), land: 0 };
  for (let y = Math.max(0, box.top - 1); y < Math.min(height, box.bottom + 1); ++y)
    for (let x = Math.max(0, box.left - 1); x < Math.min(width, box.right + 1); ++x) {
      let touches = false;
      for (let dy = -1; dy <= 1 && !touches; ++dy)
        for (let dx = -1; dx <= 1; ++dx) {
          const nx = x + dx, ny = y + dy;
          if (nx >= 0 && ny >= 0 && nx < width && ny < height && inside[ny * width + nx]) { touches = true; break; }
        }
      if (touches) near[y * width + x] = 1;
    }
  const walks = (cell: number): boolean => walkableGround(map.tiles[cell].terrain);
  // The ground of the play area that hangs together with the starting point.
  const home = new Uint8Array(cells), start = Math.floor(camp.y) * width + Math.floor(camp.x);
  let first = start;
  if (!inside[first] || !walks(first)) {
    // A starting point on a rock or in the shallows: the nearest ground in play.
    let gap = Infinity;
    for (let y = box.top; y < box.bottom; ++y)
      for (let x = box.left; x < box.right; ++x) {
        const cell = y * width + x, d = Math.hypot(x + 0.5 - camp.x, y + 0.5 - camp.y);
        if (inside[cell] && walks(cell) && d < gap) { gap = d; first = cell; }
      }
  }
  const queue: number[] = [];
  let land = 0;
  if (inside[first] && walks(first)) { home[first] = 1; queue.push(first); }
  for (let i = 0; i < queue.length; ++i) {
    const cell = queue[i], x = cell % width, y = Math.floor(cell / width);
    ++land;
    for (const [dx, dy] of sides) {
      const nx = x + dx, ny = y + dy, next = ny * width + nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || home[next] || !inside[next] || !walks(next)) continue;
      home[next] = 1;
      queue.push(next);
    }
  }
  // The land beyond: walkable ground outside the play area, in pieces; only a wide piece sends anyone.
  const piece = new Int32Array(cells).fill(-1), sizes: number[] = [];
  for (let cell = 0; cell < cells; ++cell) {
    if (inside[cell] || piece[cell] >= 0 || !walks(cell)) continue;
    const label = sizes.length, pending = [cell];
    piece[cell] = label;
    let size = 0;
    for (let i = 0; i < pending.length; ++i) {
      const at = pending[i], x = at % width, y = Math.floor(at / width);
      ++size;
      for (const [dx, dy] of sides) {
        const nx = x + dx, ny = y + dy, next = ny * width + nx;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || inside[next] || piece[next] >= 0 || !walks(next)) continue;
        piece[next] = label;
        pending.push(next);
      }
    }
    sizes.push(size);
  }
  // Where the rim can be crossed: tiles of the land beyond that touch the ground in play, gathered into stretches.
  const crossing = new Uint8Array(cells), crossings: number[] = [];
  for (let y = Math.max(0, box.top - 1); y < Math.min(height, box.bottom + 1); ++y)
    for (let x = Math.max(0, box.left - 1); x < Math.min(width, box.right + 1); ++x) {
      const cell = y * width + x;
      if (piece[cell] < 0 || sizes[piece[cell]] < playAreaRules.wideLand) continue;
      for (const [dx, dy] of sides) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= width || ny >= height || !home[ny * width + nx]) continue;
        crossing[cell] = 1;
        crossings.push(cell);
        break;
      }
    }
  // Where Odin can stand, on the screen: a mouth lies out of every view from all of it.
  const stands = queue.map((cell) => project((cell % width) + 0.5, Math.floor(cell / width) + 0.5));
  const seen = (x: number, y: number): boolean => {
    const at = project(x, y);
    for (const odin of stands) if (inWidestView(odin, at)) return true;
    return false;
  };
  const entries: PlayEntry[] = [], stretches: number[][] = [], taken = new Uint8Array(cells);
  const middle = (cell: number): Point => point((cell % width) + 0.5, Math.floor(cell / width) + 0.5);
  for (const seed of crossings) {
    if (taken[seed]) continue;
    const stretch = [seed];
    taken[seed] = 1;
    for (let i = 0; i < stretch.length; ++i) {
      const x = stretch[i] % width, y = Math.floor(stretch[i] / width);
      for (let dy = -1; dy <= 1; ++dy)
        for (let dx = -1; dx <= 1; ++dx) {
          const nx = x + dx, ny = y + dy, next = ny * width + nx;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || taken[next] || !crossing[next]) continue;
          taken[next] = 1;
          stretch.push(next);
        }
    }
    let mx = 0, my = 0;
    for (const cell of stretch) { mx += (cell % width) + 0.5; my += Math.floor(cell / width) + 0.5; }
    mx /= stretch.length;
    my /= stretch.length;
    // The stretch's own tile nearest its middle: the gate is ground that can be stood on.
    let gateCell = stretch[0], gap = Infinity;
    for (const cell of stretch) {
      const d = Math.hypot((cell % width) + 0.5 - mx, Math.floor(cell / width) + 0.5 - my);
      if (d < gap) { gap = d; gateCell = cell; }
    }
    stretches.push(stretch);
    entries.push({ gate: middle(gateCell), mouth: middle(gateCell), width: stretch.length, rim: stretch, lair: -1 });
  }
  // The land beyond belongs to the way in by which a walk from there to the starting point comes in (the cheapest, by
  // the ground's footing), so that what comes out of an entry's mouth walks in by that entry. Its mouth: of its land,
  // the nearest to it that none of the widest views shows from the play area; of the nearest such, the farthest from
  // the starting point. A way in with no such ground within `mouthMost` keeps the farthest of its land.
  const way = new Float64Array(cells).fill(Infinity), beyond = new Float64Array(cells), owner = new Int32Array(cells).fill(-1);
  stretches.forEach((stretch, k) => {
    for (const cell of stretch) owner[cell] = k;
  });
  const footing = (cell: number): number =>
    map.tiles[cell].terrain === Terrain.Rock ? 1.8 : map.tiles[cell].trees ? 1.4 : 1;
  const open = (cell: number): boolean => !!home[cell] || (piece[cell] >= 0 && sizes[piece[cell]] >= playAreaRules.wideLand);
  const heap = new PairMinHeap();
  if (home[first]) { way[first] = 0; heap.add(0, first); }
  while (!heap.empty()) {
    const cell = heap.take(), cost = heap.key;
    if (cost > way[cell]) continue;
    if (!home[cell] && beyond[cell] >= playAreaRules.mouthMost) continue;
    const x = cell % width, y = Math.floor(cell / width);
    for (const [dx, dy] of steps8) {
      const nx = x + dx, ny = y + dy, next = ny * width + nx;
      if (nx < 0 || ny < 0 || nx >= width || ny >= height || !open(next)) continue;
      // Out of the play area only through its rim's stretches, and never across a corner.
      if (home[cell] && !home[next] && (dx && dy || owner[next] < 0)) continue;
      if (dx && dy && (!open(y * width + nx) || !open(ny * width + x))) continue;
      const step = (dx && dy ? Math.SQRT2 : 1) * (home[next] ? 1 : footing(next)),
        total = cost + step;
      if (total >= way[next]) continue;
      way[next] = total;
      if (!home[next]) {
        beyond[next] = home[cell] ? 0 : beyond[cell] + step;
        if (!home[cell]) owner[next] = owner[cell];
      }
      heap.add(total, next);
    }
  }
  const owned: number[][] = entries.map(() => []);
  for (let cell = 0; cell < cells; ++cell) if (owner[cell] >= 0 && !home[cell] && way[cell] < Infinity) owned[owner[cell]].push(cell);
  const best = owned.map((tiles) => {
    const far = (cell: number): number => Math.hypot((cell % width) + 0.5 - camp.x, Math.floor(cell / width) + 0.5 - camp.y);
    tiles.sort((a, b) => beyond[a] - beyond[b] || a - b);
    // Of the nearest hidden ground (within half a step), the farthest from the starting point; else the farthest owned.
    let cell = -1, near = Infinity;
    for (const at of tiles) {
      if (beyond[at] > near + 0.5) break;
      if (seen((at % width) + 0.5, Math.floor(at / width) + 0.5)) continue;
      if (cell < 0) near = beyond[at];
      if (cell < 0 || far(at) > far(cell)) cell = at;
    }
    if (cell < 0) for (const at of tiles) if (cell < 0 || beyond[at] > beyond[cell] + 0.5 || (beyond[at] >= beyond[cell] - 0.5 && far(at) > far(cell))) cell = at;
    return { cell };
  });
  best.forEach((mine, k) => {
    if (mine.cell >= 0) entries[k].mouth = middle(mine.cell);
  });
  // A fixed order: round the starting point, from the screen's left.
  const bearing = (entry: PlayEntry): number => Math.atan2(entry.gate.y - camp.y, entry.gate.x - camp.x);
  entries.sort((a, b) => bearing(a) - bearing(b) || a.gate.x - b.gate.x || a.gate.y - b.gate.y);
  lairsOf(map, entries);
  // Within Ymir's brow the horde comes down through its saddle, the highest way on the screen; with the way below
  // (`bottomWayOf`), up the lowest; else by the way farthest right. Neither has a field cleared of trees.
  const brow = browOf(map), below = bottomWayOf(map),
    one = brow ? (brow.side || brow.long ? leftmost(entries, camp) : topmost(entries)) : below ? lowest(entries) : rightmost(entries, camp), lairs = wayLairs(map, entries, one), field = new Uint8Array(cells);
  if (brow || below) {
    // The land itself decides where trees stand.
  } else if (one >= 0) {
    // The half of the play area toward the way in, split across the line from its middle to the gate on the screen.
    const from = project(camp.x, camp.y), gate = project(entries[one].gate.x, entries[one].gate.y), tx = gate.x - from.x, ty = gate.y - from.y;
    for (let cell = 0; cell < cells; ++cell) {
      if (!inside[cell]) continue;
      const at = project((cell % width) + 0.5, Math.floor(cell / width) + 0.5);
      if ((at.x - from.x) * tx + (at.y - from.y) * ty > 0) field[cell] = 1;
    }
  }
  const foot = worldTreeFoot(map);
  let shore: Point | null = null;
  if (foot) {
    let gap = Infinity;
    for (const cell of queue) {
      const at = point((cell % width) + 0.5, Math.floor(cell / width) + 0.5), d = distance(at, foot);
      if (d < gap) { gap = d; shore = at; }
    }
  }
  // Within the brow the view leans from that shore toward the branch rising on the right, over its first climb.
  let lean = point(0, -1);
  if (brow && foot && shore) {
    const from = project(shore.x, shore.y), to = project(foot.x, foot.y), dx = to.x + 100 - from.x, dy = to.y - 140 - from.y, size = Math.hypot(dx, dy);
    if (size) lean = point(dx / size, dy / size);
  }
  const area: PlayArea = { width, height, inside, near, box, entries, way: one, lairs, field, shore, lean, lift: brow ? browLift : 0, treeReach: brow ? 14 : undefined, land };
  if (brow?.long) {
    let top = Infinity, bottom = -Infinity;
    for (const cell of queue) {
      const y = project((cell % width) + 0.5, Math.floor(cell / width) + 0.5).y;
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    area.frame = { top, bottom };
    if (brow.stage) {
      // Map 4: the lane's middle and depth on the screen, averaged over its length in screen-tile columns.
      const cols = new Map<number, [number, number]>();
      for (const cell of queue) {
        const at = project((cell % width) + 0.5, Math.floor(cell / width) + 0.5), k = Math.round(at.x / 64), was = cols.get(k) ?? [Infinity, -Infinity];
        cols.set(k, [Math.min(was[0], at.y), Math.max(was[1], at.y)]);
      }
      const spans = [...cols.values()];
      area.frame.stage = { mid: spans.reduce((s, [a, b]) => s + (a + b) / 2, 0) / spans.length, depth: spans.reduce((s, [a, b]) => s + b - a + 32, 0) / spans.length };
    }
  }
  return area;
}
/** Within the brow the view leans up the valley this share of half the view, so less of the sea below shows. */
const browLift = 0.25;
/** The way whose gate lies lowest on the screen. */
function lowest(entries: readonly PlayEntry[]): number {
  let pick = -1, most = -Infinity;
  entries.forEach((entry, k) => {
    const y = project(entry.gate.x, entry.gate.y).y;
    if (y > most) { most = y; pick = k; }
  });
  return pick;
}
/** The way whose gate lies highest on the screen. */
function topmost(entries: readonly PlayEntry[]): number {
  let pick = -1, most = Infinity;
  entries.forEach((entry, k) => {
    const y = project(entry.gate.x, entry.gate.y).y;
    if (y < most) { most = y; pick = k; }
  });
  return pick;
}

/** Map 2's way: the one whose gate lies farthest toward the screen's left of the starting point and most nearly level
 * with it (`project`; a screen pixel off its row counts twice one along it). */
function leftmost(entries: readonly PlayEntry[], camp: Point): number {
  const from = project(camp.x, camp.y);
  let pick = -1, least = Infinity;
  entries.forEach((entry, k) => {
    const at = project(entry.gate.x, entry.gate.y), score = at.x - from.x + 2 * Math.abs(at.y - from.y);
    if (score < least) { least = score; pick = k; }
  });
  return pick;
}
/**
 * The one way in: the user wrote on 2026-12-01, "on the left side, trees; on the right side, the one place the enemies
 * swarm in from. Limit the place the enemies come from to one place." Of the ways in, the one whose gate lies farthest
 * toward the screen's right of the play area's middle (`project`); on a tie the first in their order.
 */
function rightmost(entries: readonly PlayEntry[], camp: Point): number {
  const from = project(camp.x, camp.y).x;
  let pick = -1, most = -Infinity;
  entries.forEach((entry, k) => {
    const x = project(entry.gate.x, entry.gate.y).x - from;
    if (x > most) { most = x; pick = k; }
  });
  return pick;
}
/** The kinds the one way brings: of each kind of hostile place on the map, the one nearest the way's mouth, nearest first. */
function wayLairs(map: WorldMap, entries: readonly PlayEntry[], way: number): number[] {
  if (way < 0) return [];
  const sites = map.dungeons(), mouth = entries[way].mouth, kinds = new Set<number>(), lairs: number[] = [],
    middle = (index: number): Point => point(sites[index].origin.x + 1, sites[index].origin.y + 1);
  const hostile = sites.flatMap((site, index) => (hostileKind(site) ? [index] : []))
    .sort((a, b) => distance(middle(a), mouth) - distance(middle(b), mouth) || a - b);
  for (const index of hostile) {
    if (kinds.has(sites[index].kind)) continue;
    kinds.add(sites[index].kind);
    lairs.push(index);
  }
  return lairs;
}
/** True on the field: the tiles of the play area on the way in's half, where trees do not grow back. */
export function onField(map: WorldMap, x: number, y: number): boolean {
  const area = playArea(map);
  return x >= 0 && y >= 0 && x < area.width && y < area.height && !!area.field[y * area.width + x];
}

/**
 * Which place's kind comes in by each entry: the nearest hostile place beyond its mouth whose kind no nearer way in
 * has taken yet, the ways in taken nearest first, so each way in has a character of its own while the map has kinds
 * enough, and its creatures come from where they lay.
 */
function lairsOf(map: WorldMap, entries: PlayEntry[]): void {
  const sites = map.dungeons(),
    hostile = sites.map((site, index) => ({ site, index })).filter(({ site }) => hostileKind(site)),
    middle = (index: number): Point => point(sites[index].origin.x + 1, sites[index].origin.y + 1);
  if (!hostile.length) return;
  const near = entries.map((entry, at) => ({
    at,
    sites: [...hostile].sort((a, b) => distance(middle(a.index), entry.mouth) - distance(middle(b.index), entry.mouth) || a.index - b.index),
  }));
  near.sort((a, b) => distance(middle(a.sites[0].index), entries[a.at].mouth) - distance(middle(b.sites[0].index), entries[b.at].mouth) || a.at - b.at);
  const kinds = new Set<number>();
  for (const { at, sites: order } of near) {
    const pick = order.find(({ site }) => !kinds.has(site.kind)) ?? order[0];
    kinds.add(pick.site.kind);
    entries[at].lair = pick.index;
  }
}

const derived = new WeakMap<WorldMap, { x: number; y: number; area: PlayArea }>();
/** Forgets a map's play area, to be found again: its land has been shaped (`shore-shaping.ts`). */
export const forgetPlayArea = (map: WorldMap): void => void derived.delete(map);
/** The play area of a map: found once and kept while the map's size and starting point stay. Asked per creature a tick. */
export function playArea(map: WorldMap): PlayArea {
  const known = derived.get(map);
  if (known && known.x === map.origin.x && known.y === map.origin.y && known.area.width === map.width() && known.area.height === map.height())
    return known.area;
  const area = derive(map);
  derived.set(map, { x: map.origin.x, y: map.origin.y, area });
  return area;
}
const cellOf = (area: PlayArea, p: Point): number => {
  const x = Math.floor(p.x), y = Math.floor(p.y);
  return x < 0 || y < 0 || x >= area.width || y >= area.height ? -1 : y * area.width + x;
};
/** True where a point lies in the play area. */
export function inPlay(map: WorldMap, p: Point): boolean {
  const area = playArea(map), cell = cellOf(area, p);
  return cell >= 0 && !!area.inside[cell];
}
/** True in the play area and on the tiles that touch it. */
export function nearPlay(map: WorldMap, p: Point): boolean {
  const area = playArea(map), cell = cellOf(area, p);
  return cell >= 0 && !!area.near[cell];
}

/**
 * True in a game the player is in: Odin's side keeps to the play area. The Combat Simulator's field, the title's
 * still scene and a stand-in town without Odin (a test's, a tool's) have no bounds.
 */
export const bounded = (town: TownState): boolean => !town.combatField && !town.titleShowcase && !!odinOf(town);
/** The fence of a town's ground: the tiles of its play area, or null where it has no bounds. */
export const groundFence = (town: TownState): Uint8Array | null => (bounded(town) ? playArea(town.world).inside : null);
/** Reads the land again into the town's ground, fenced as the town is now. */
export function rebuildGround(town: TownState, walls: readonly Footprint[]): void {
  town.home.fence = groundFence(town);
  const tolls = town.home.fence ? wallTiles(town) : null;
  town.home.openTolls = tolls;
  town.home.openObstacles = tolls ? walkingObstacles(town.placed.filter((b) => b.kind !== Structure.Wall)) : null;
  town.home.rebuild(town.world, town.network, walls);
}
/**
 * The tiles of the standing walls (the `walls` experiment), which the creatures of the thought must go round or tear
 * down (`WalkGrid.tolls`); null where none stands.
 */
function wallTiles(town: TownState): Uint8Array | null {
  let tiles: Uint8Array | null = null;
  const width = town.world.width();
  for (const b of town.placed) {
    if (b.kind !== Structure.Wall || !b.built() || b.health <= 0) continue;
    const x = Math.floor(b.center.x), y = Math.floor(b.center.y);
    if (!town.world.inside(x, y)) continue;
    (tiles ??= new Uint8Array(width * town.world.height()))[y * width + x] = 1;
  }
  return tiles;
}
/** True where Odin's side may be: anywhere in a town without bounds, else in the play area. */
export const inBounds = (town: TownState, p: Point): boolean => !bounded(town) || inPlay(town.world, p);
/** True where Odin's side still knows a foe: in the play area or touching it. */
export const withinSight = (town: TownState, p: Point): boolean => !bounded(town) || nearPlay(town.world, p);
