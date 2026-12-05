// A boss crashes through the land. The user, 2026-12-06: "When boss-class enemies charge, I'd like the trees and
// resources near them to fly off or be removed (the same for their skills)." So a boss's charge or lunge, as it
// travels, and every heavy strike of its patterns, as it lands, tear out the trees and break the rocks inside it, by the
// same changes of the map as a felled tree and a quarried rock (so the walk grid, the rows drawn and a save see them as
// those, and the play area's renewal brings them back by its own rules). Nothing is gathered: no wood, no stone, no
// load. Buildings, roads and Odin's fire are never touched (a boss wrecks no building on its way). Deterministic (the
// nearest to where the blow comes from first); what the picture reads is kept in memory only.
import { insideShape, shapeMiddle, shapeReach, type MarkShape } from './danger-marks';
import { distance, type Point } from './geometry';
import { sourceGone } from './harvest-trips';
import { deposit, position as rockPosition } from './mining';
import { bounded, inPlay } from './play-area';
import type { TownState } from './town-state';
import { hash01 } from './numeric';
import { treePosition } from './world-map';

export const wreckRules = {
  /** At most this many trees and rocks a strike landing, and a dash's tick. */
  strike: 8,
  /** Surtr's line, all its marks together: it comes every few seconds. */
  line: 4,
  dash: 3,
  /** The patterns whose strikes wreck what they land on (breath, shards, graves and the roar do not). */
  patterns: ['slam', 'hammer', 'shockwave', 'uproot', 'throw', 'axe', 'boulder', 'sweep', 'rain', 'pillars', 'eruption', 'charge', 'lunge'] as readonly string[],
  /** Wrecks the picture can still read. */
  kept: 64,
  /** Surtr's fire sets a tree burning instead (the user, 2026-12-06: "A tree touched by the last boss Surtr's attack
   * should burn ... and after some time it is gone."): it stands alight this many seconds, then falls to ash. Fire does
   * not spread. */
  burn: [4, 6] as const,
};
/** A tree torn out or a rock broken: where it stood, what it was (the map's own tree by its cell and index), and the
 * point the blow came from, so the picture throws it away from there. */
export interface Wreck {
  serial: number;
  item: 'tree' | 'rock';
  cell: number;
  index: number;
  foot: Point;
  from: Point;
  at: number;
  /** Burnt down where it stood (Surtr's fire), not thrown. */
  burnt?: boolean;
}
/** A tree Surtr set alight: it falls to ash at `until`. Kept in memory only: a load finds it standing. */
export interface BurningTree {
  cell: number;
  index: number;
  foot: Point;
  at: number;
  until: number;
}
const burning = new WeakMap<object, BurningTree[]>();
/** The trees burning now, for the picture. */
export const burningTrees = (town: object): readonly BurningTree[] => burning.get(town) ?? [];
const wrecks = new WeakMap<object, { serial: number; list: Wreck[]; trees: number; rocks: number }>();
/** The town's recent wrecks, oldest first, for the picture and the sound. */
export const wrecksOf = (town: object): readonly Wreck[] => wrecks.get(town)?.list ?? [];
/** How many trees and rocks bosses have wrecked in `town`, for the studies. */
export const wreckTotals = (town: object): { trees: number; rocks: number } => ({ trees: wrecks.get(town)?.trees ?? 0, rocks: wrecks.get(town)?.rocks ?? 0 });

/** Tears out the trees and breaks the rocks inside `shape`, the nearest to `from` first, at most `most`. */
export function wreckIn(town: TownState, shape: MarkShape, from: Point, most: number, burn = false): number {
  const map = town.world, reach = shapeReach(shape), middle = shapeMiddle(shape), fenced = bounded(town),
    found: { d: number; cell: number; tree: boolean; foot: Point; index: number }[] = [];
  for (let y = Math.floor(middle.y - reach - 1); y <= Math.ceil(middle.y + reach + 1); ++y)
    for (let x = Math.floor(middle.x - reach - 1); x <= Math.ceil(middle.x + reach + 1); ++x) {
      if (!map.inside(x, y)) continue;
      const cell = y * map.width() + x, tile = map.at(x, y);
      if (town.giving?.cell === cell || burningTrees(town).some((b) => b.cell === cell)) continue;
      if (tile.trees > 0) {
        // The tile's trees are counted from the last: only the last can go, then the one before it.
        for (let index = tile.trees - 1; index >= 0; --index) {
          const foot = treePosition(map, x, y, index);
          if (!insideShape(shape, foot) || (fenced && !inPlay(map, foot))) break;
          found.push({ d: distance(foot, from), cell, tree: true, foot, index });
        }
      } else if (cell !== map.basaltCell && deposit(map, x, y)) {
        const foot = rockPosition(x, y);
        if (insideShape(shape, foot) && (!fenced || inPlay(map, foot))) found.push({ d: distance(foot, from), cell, tree: false, foot, index: 0 });
      }
    }
  if (!found.length) return 0;
  // The nearest first, but a tile's trees only from its last.
  found.sort((a, b) => a.d - b.d || a.cell - b.cell || b.index - a.index);
  let state = wrecks.get(town);
  if (!state) wrecks.set(town, (state = { serial: 0, list: [], trees: 0, rocks: 0 }));
  let done = 0;
  for (const thing of found) {
    if (done >= most) break;
    const x = thing.cell % map.width(), y = Math.floor(thing.cell / map.width()), tile = map.at(x, y);
    if (thing.tree) {
      if (tile.trees - 1 !== thing.index) continue;
      if (burn) {
        // Only the tile's last tree burns: the next is behind it in the count.
        if (burningTrees(town).some((b) => b.cell === thing.cell)) continue;
        const [least, longest] = wreckRules.burn, until = town.time + least + (longest - least) * hash01(map.seed(), thing.cell, thing.index, 0xb0e);
        if (!burning.has(town)) burning.set(town, []);
        burning.get(town)!.push({ cell: thing.cell, index: thing.index, foot: thing.foot, at: town.time, until });
        ++state.trees;
        ++done;
        continue;
      }
      --tile.trees;
    } else {
      tile.quarried = true;
      map.setMiningStage(thing.cell, 0);
    }
    sourceGone(town, thing.cell);
    town.sceneryChanged(thing.cell);
    state.list.push({ serial: ++state.serial, item: thing.tree ? 'tree' : 'rock', cell: thing.cell, index: thing.index, foot: thing.foot, from: { ...from }, at: town.time });
    if (thing.tree) ++state.trees;
    else ++state.rocks;
    ++done;
  }
  if (state.list.length > wreckRules.kept) state.list.splice(0, state.list.length - wreckRules.kept);
  return done;
}
/** Once a tick: the burning trees whose time has come fall to ash, removed as a felled tree is (no wood). */
export function settleBurningTrees(town: TownState): void {
  const list = burning.get(town);
  if (!list?.length) return;
  const map = town.world;
  let state = wrecks.get(town);
  if (!state) wrecks.set(town, (state = { serial: 0, list: [], trees: 0, rocks: 0 }));
  for (const tree of list.filter((b) => b.until <= town.time)) {
    const x = tree.cell % map.width(), y = Math.floor(tree.cell / map.width()), tile = map.at(x, y);
    // Felled or given life meanwhile: nothing is left to burn down.
    if (tile.trees - 1 !== tree.index) continue;
    --tile.trees;
    sourceGone(town, tree.cell);
    town.sceneryChanged(tree.cell);
    state.list.push({ serial: ++state.serial, item: 'tree', cell: tree.cell, index: tree.index, foot: tree.foot, from: tree.foot, at: town.time, burnt: true });
  }
  burning.set(town, list.filter((b) => b.until > town.time));
  if (state.list.length > wreckRules.kept) state.list.splice(0, state.list.length - wreckRules.kept);
}
