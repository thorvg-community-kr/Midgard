// Pollution of the play area's ground. The user wrote on 2026-11-30, "And the starting area is what gets purified."
// and "this purified part gets polluted by the enemies (where the enemies walk it is polluted)." The living ground
// of the play area browns where the creatures of the thought walk, and lives again where Odin's side keeps it: round
// his people and his standing buildings, quickest round Odin himself, once no creature stands there. Polluted ground gives nothing to grow from:
// nothing can be built on it and a tree on it cannot be given life.
//
// It is kept on a coarse grid over the play area, read a few times a second, and only what changes is told to the
// picture. It is transient on purpose, like the stream's clock: a load finds the ground living, and the raiders
// that are saved brown it again as they walk.
import type { Point } from './geometry';
import { bounded, playArea } from './play-area';
import { isOdin } from './odin-identity';
import { structureSpec, Structure } from './building-catalog';
import type { TownState } from './town-state';
import { isWater, unsafeGround } from './world-types';

export const pollutionRules = {
  /** Tiles a cell of the ground is wide. */
  cell: 2,
  /** Seconds between two readings of who stands where. */
  step: 0.25,
  /** What each creature standing on a cell adds to it a second: two that cross a cell brown it. */
  perCreature: 0.2,
  /** A cell is polluted from this level, and lives again once it has sunk below `living`, so nothing flickers. */
  polluted: 0.5,
  living: 0.2,
  /** What ground that Odin's side keeps loses a second while no creature stands on it; round Odin himself, more. */
  cleanse: 0.15,
  odinCleanse: 0.5,
  /** Tiles round each of Odin's people within which ground is kept, and round each standing building of his. */
  unitReach: 2,
  buildingReach: 3,
  /** A campfire keeps a wider ring: it is what a camp is kept round. */
  fireReach: 5,
};

/** The pollution of a town's play area. Not saved. */
export class Pollution {
  /** The tile of its first cell, and its size in cells. */
  left = 0;
  top = 0;
  columns = 0;
  rows = 0;
  /** Each cell's pollution, 0 living to 1. */
  level = new Float32Array();
  /** 1 for each polluted cell. */
  polluted = new Uint8Array();
  /** 1 for each cell that holds ground of the play area. */
  ground = new Uint8Array();
  /** Cells that hold ground, and how many of them are polluted. */
  cells = 0;
  count = 0;
  /** Counts the changes of any cell; `rowRevision[row]` is the last one in each row of cells. */
  revision = 0;
  rowRevision = new Uint32Array();
  /** Seconds since the last reading, and the map it was laid out for. */
  clock = 0;
  key = '';
  cellOf(p: Point): number {
    const x = Math.floor((p.x - this.left) / pollutionRules.cell),
      y = Math.floor((p.y - this.top) / pollutionRules.cell);
    return x < 0 || y < 0 || x >= this.columns || y >= this.rows ? -1 : y * this.columns + x;
  }
}
const stood = new Uint8Array(4096),
  kept = new Float32Array(4096);

function layOut(town: TownState): Pollution {
  const area = playArea(town.world),
    ground = town.pollution,
    size = pollutionRules.cell,
    key = `${town.world.seed()}:${area.box.left},${area.box.top},${area.box.right},${area.box.bottom}`;
  if (ground.key === key) return ground;
  ground.key = key;
  ground.left = area.box.left;
  ground.top = area.box.top;
  ground.columns = Math.ceil((area.box.right - area.box.left) / size);
  ground.rows = Math.ceil((area.box.bottom - area.box.top) / size);
  const cells = ground.columns * ground.rows;
  ground.level = new Float32Array(cells);
  ground.polluted = new Uint8Array(cells);
  ground.ground = new Uint8Array(cells);
  ground.rowRevision = new Uint32Array(ground.rows);
  ground.cells = ground.count = 0;
  ++ground.revision;
  for (let cy = 0; cy < ground.rows; ++cy)
    for (let cx = 0; cx < ground.columns; ++cx) {
      let holds = false;
      for (let dy = 0; dy < size && !holds; ++dy)
        for (let dx = 0; dx < size; ++dx) {
          const x = ground.left + cx * size + dx,
            y = ground.top + cy * size + dy;
          if (x >= area.width || y >= area.height || !area.inside[y * area.width + x]) continue;
          const terrain = town.world.at(x, y).terrain;
          if (!isWater(terrain) && !unsafeGround(terrain)) {
            holds = true;
            break;
          }
        }
      if (!holds) continue;
      ground.ground[cy * ground.columns + cx] = 1;
      ++ground.cells;
    }
  return ground;
}
/** Marks the cells any ground of which lies within `reach` tiles of `at` as kept, at `rate` a second. */
function keep(ground: Pollution, at: Point, reach: number, rate: number): void {
  const size = pollutionRules.cell,
    x0 = Math.max(0, Math.floor((at.x - reach - ground.left) / size)),
    x1 = Math.min(ground.columns - 1, Math.floor((at.x + reach - ground.left) / size)),
    y0 = Math.max(0, Math.floor((at.y - reach - ground.top) / size)),
    y1 = Math.min(ground.rows - 1, Math.floor((at.y + reach - ground.top) / size));
  for (let cy = y0; cy <= y1; ++cy)
    for (let cx = x0; cx <= x1; ++cx) {
      // The nearest point of the cell to `at`.
      const left = ground.left + cx * size,
        top = ground.top + cy * size,
        dx = at.x - Math.max(left, Math.min(left + size, at.x)),
        dy = at.y - Math.max(top, Math.min(top + size, at.y));
      if (dx * dx + dy * dy <= reach * reach && kept[cy * ground.columns + cx] < rate) kept[cy * ground.columns + cx] = rate;
    }
}
/** One reading: creatures brown the cells they stand on, and what Odin's side keeps lives again. */
function read(town: TownState, ground: Pollution, seconds: number): void {
  const cells = ground.columns * ground.rows;
  if (cells > stood.length) return;
  stood.fill(0, 0, cells);
  kept.fill(0, 0, cells);
  for (const beast of town.beasts) {
    if (beast.health <= 0 || beast.insideLair) continue;
    const cell = ground.cellOf(beast.position);
    if (cell < 0 || !ground.ground[cell]) continue;
    stood[cell] = 1;
    ground.level[cell] = Math.min(1, ground.level[cell] + pollutionRules.perCreature * seconds);
  }
  for (const p of town.folk)
    if (p.faction === town.controlFaction && p.health > 0 && p.downedAt < 0 && !p.inside)
      keep(ground, p.position, pollutionRules.unitReach, isOdin(p) ? pollutionRules.odinCleanse : pollutionRules.cleanse);
  for (const b of town.placed) {
    if (b.faction !== town.controlFaction || !b.built() || b.health <= 0 || b.kind === Structure.Torch) continue;
    const reach = b.kind === Structure.Campfire ? pollutionRules.fireReach : pollutionRules.buildingReach;
    keep(ground, b.center, reach + structureSpec(b.kind).size / 2, pollutionRules.cleanse);
  }
  for (let cell = 0; cell < cells; ++cell) {
    if (!ground.ground[cell]) continue;
    let level = ground.level[cell];
    if (kept[cell] && !stood[cell] && level > 0) ground.level[cell] = level = Math.max(0, level - kept[cell] * seconds);
    const now = ground.polluted[cell] ? level > pollutionRules.living : level >= pollutionRules.polluted;
    if (now === !!ground.polluted[cell]) continue;
    ground.polluted[cell] = now ? 1 : 0;
    ground.count += now ? 1 : -1;
    ground.rowRevision[Math.floor(cell / ground.columns)] = ++ground.revision;
  }
}
/** Each tick: the ground is read again every `step` seconds. A town without bounds has no pollution. */
export function stepPollution(town: TownState, dt: number): void {
  if (!bounded(town)) {
    if (town.pollution.key) town.pollution = new Pollution();
    return;
  }
  const ground = layOut(town);
  ground.clock += dt;
  if (ground.clock < pollutionRules.step) return;
  // A long step (a game at speed, a paused tab) is one reading of the time it took.
  const seconds = Math.min(ground.clock, pollutionRules.step * 8);
  ground.clock = 0;
  read(town, ground, seconds);
}
/** True where the ground is polluted. */
export function pollutedAt(town: TownState, p: Point): boolean {
  const ground = town.pollution,
    cell = ground.key ? ground.cellOf(p) : -1;
  return cell >= 0 && !!ground.polluted[cell];
}
/** The share of the play area's ground that is polluted, 0 to 1. */
export const pollutedShare = (town: TownState): number => (town.pollution.cells ? town.pollution.count / town.pollution.cells : 0);
/** Pollutes the ground round `at` at once: for a test, a study or a capture. */
export function pollute(town: TownState, at: Point, reach = 0): void {
  const ground = layOut(town),
    size = pollutionRules.cell;
  for (let cell = 0; cell < ground.columns * ground.rows; ++cell) {
    if (!ground.ground[cell] || ground.polluted[cell]) continue;
    const dx = ground.left + ((cell % ground.columns) + 0.5) * size - at.x,
      dy = ground.top + (Math.floor(cell / ground.columns) + 0.5) * size - at.y;
    if (cell !== ground.cellOf(at) && dx * dx + dy * dy > reach * reach) continue;
    ground.level[cell] = 1;
    ground.polluted[cell] = 1;
    ++ground.count;
    ground.rowRevision[Math.floor(cell / ground.columns)] = ++ground.revision;
  }
}
