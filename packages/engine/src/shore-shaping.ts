// The shape of the shore the horde comes to. The user wrote on 2026-12-01, "on the left side, trees; on the right side,
// the one place the enemies swarm in from. Limit the place the enemies come from to one place." Then, having played
// it: "It is set so that the monsters come out at the lower left. The map needs a slight change, I think. And block
// that place, and make it so that some stone can be gathered there." The rightmost way in of the generated map came
// up a strand that runs down the screen, so the horde was seen climbing in from the lower left. So a game the player
// is in shapes its shore once, derived from the map alone and the same on every load:
// - a strand of sand runs straight out to the screen's right from the play area along the starting point's row on the
//   screen, out of every view, ending in a sandy skerry where the horde rises: the one way in (`PlayArea.way`);
// - every other way in is closed: the rim it crossed turns to crag (impassable rock beyond the play area), and inside
//   the play area, off the field, quarryable rocks stand where it opened, a rocky corner where stone is gathered.
// The map is generated as before; this changes its tiles and land layers the way a save already keeps them.
import { distance, point, type Point } from './geometry';
import { hash01 } from './numeric';
import { forgetPlayArea, playArea, playAreaRules, type PlayArea } from './play-area';
import { shoreLife } from './shore-life';
import { isWater, Layer, Terrain, unsafeGround } from './world-types';
import type { Town } from './town';
import type { WorldMap } from './world-map';
import { experiment } from './experiments';
import { layBrow } from './brow-shaping';
import { layBottomWay } from './bottom-way';
import { shoreDesign } from './brow-shape';

export const shapingRules = {
  /** Diagonal steps the strand runs past the last tile of the play area on its row. */
  beyond: 18,
  /** Half the strand's breadth, and the skerry's radius at its end, in tiles. */
  half: 1.75,
  skerry: 6.5,
  /** Land drawn at the strand's middle (`Layer.Land`; below 0.05 with a beach is sand), falling to the sea over this. */
  land: 0.03,
  fall: 0.6,
  /** Stone stands on the play area's ground within this many tiles of a closed way's rim, off the field. */
  rockReach: 3.2,
  /** A closed rim's crag reaches this far over the land beyond round it. */
  crag: 1.5,
};
/** What shaping changed on a map this session, for maps and tests; not saved. */
export interface Shaping {
  strand: { from: Point; to: Point };
  crag: number[];
  rocks: number[];
  /** The ways closed, their gates and mouths as they were before. */
  closed: { gate: Point; mouth: Point }[];
}
const shaped = new WeakMap<WorldMap, Shaping>();
export const shapingOf = (map: WorldMap): Shaping | undefined => shaped.get(map);

const step = point(1, -1);
/** The strand's line: from the starting point along its row on the screen to the right, to its skerry's middle. */
function strandLine(map: WorldMap): { from: Point; to: Point } {
  const camp = map.camp();
  let last = 0;
  for (let k = 1; k < map.width() + map.height(); ++k) {
    const x = camp.x + k * step.x, y = camp.y + k * step.y;
    if (!map.inside(Math.floor(x), Math.floor(y))) break;
    if (shoreLife(camp, x, y) >= playAreaRules.edge) last = k;
  }
  const end = last + shapingRules.beyond;
  return { from: camp, to: point(camp.x + end * step.x, camp.y + end * step.y) };
}
const toSegment = (p: Point, a: Point, b: Point): number => {
  const dx = b.x - a.x, dy = b.y - a.y, t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
  return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
};
/** A smooth swell along the strand, from -1 to 1 (value noise of `hash01` by the world's seed), so its shores bend. */
function swell(seed: number, along: number, salt: number): number {
  const i = Math.floor(along), f = along - i, k = f * f * (3 - 2 * f);
  return (hash01(seed, i, salt, 0x5a1d) * (1 - k) + hash01(seed, i + 1, salt, 0x5a1d) * k) * 2 - 1;
}
/** How far inside the strand or its skerry a point lies: positive inside, by tiles. Its shores swell and bend gently. */
function strandDepth(seed: number, line: { from: Point; to: Point }, p: Point): number {
  const dx = line.to.x - line.from.x, dy = line.to.y - line.from.y, length = Math.hypot(dx, dy) || 1,
    t = Math.max(0, Math.min(1, ((p.x - line.from.x) * dx + (p.y - line.from.y) * dy) / (length * length))),
    along = t * length, side = ((p.x - line.from.x) * -dy + (p.y - line.from.y) * dx) / length,
    // The middle wanders and the breadth swells, both nothing at the start so the strand leaves the shore where it is laid.
    grow = Math.min(1, along / 6), middle = 0.7 * grow * swell(seed, along / 5, 1),
    half = shapingRules.half + 0.45 * grow * swell(seed, along / 3.5, 2),
    across = Math.hypot(Math.abs(side - middle), along - t * length);
  const out = t <= 0 || t >= 1 ? toSegment(p, line.from, line.to) : across;
  return Math.max(half - out, shapingRules.skerry + 0.8 * swell(seed, Math.atan2(p.y - line.to.y, p.x - line.to.x) * 2 + 10, 3) - distance(p, line.to));
}
/** Lays the strand: land layers raised to sand and its water tiles made sand. Laying it again changes nothing. */
function layStrand(map: WorldMap, line: { from: Point; to: Point }): void {
  const reach = shapingRules.skerry + shapingRules.fall + 1,
    left = Math.max(0, Math.floor(Math.min(line.from.x, line.to.x) - reach)), right = Math.min(map.width() - 1, Math.ceil(Math.max(line.from.x, line.to.x) + reach)),
    top = Math.max(0, Math.floor(Math.min(line.from.y, line.to.y) - reach)), bottom = Math.min(map.height() - 1, Math.ceil(Math.max(line.from.y, line.to.y) + reach));
  const stride = map.width() * 2 + 1, land = map.layers[Layer.Land], beach = map.layers[Layer.Beach];
  for (let j = top * 2; j <= bottom * 2 + 2 && j <= map.height() * 2; ++j)
    for (let i = left * 2; i <= right * 2 + 2 && i < stride; ++i) {
      const depth = strandDepth(map.seed(), line, point(i / 2, j / 2));
      if (depth < -shapingRules.fall) continue;
      const k = j * stride + i, raised = shapingRules.land * Math.min(1, (depth + shapingRules.fall) / shapingRules.fall) * 2 - shapingRules.land;
      if (raised > land[k]) land[k] = raised;
      if (depth > -shapingRules.fall / 2 && beach[k] < 0.6) beach[k] = 0.6;
    }
  for (let y = top; y <= bottom; ++y)
    for (let x = left; x <= right; ++x) {
      const tile = map.at(x, y), inPlay = shoreLife(map.camp(), x + 0.5, y + 0.5) >= playAreaRules.edge;
      // In the play area only its water is laid over: its crags and woods stay as the map grew them.
      if (strandDepth(map.seed(), line, point(x + 0.5, y + 0.5)) < 0 || !(isWater(tile.terrain) || (!inPlay && unsafeGround(tile.terrain)))) continue;
      tile.terrain = Terrain.Sand;
      tile.trees = tile.wild = 0;
    }
}
const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]] as const;
/**
 * Closes every way in but the one: its rim and the land beyond round it turn to crag, and on the play area's ground
 * within `rockReach` of it, off the field and free of anything built, rocks stand apart from each other, each one a
 * quarry (`deposit` in `mining.ts`) that comes back like the play area's rocks.
 */
type ShoreTown = Pick<Town, 'world' | 'placed' | 'network'>;

function closeWays(town: ShoreTown, area: PlayArea, shaping: Shaping): void {
  const map = town.world, width = map.width(), seed = map.seed();
  const held = new Set<number>();
  for (const b of town.placed) for (const c of b.footprint().corners().concat([b.center])) held.add(Math.floor(c.y) * width + Math.floor(c.x));
  const walkable = (cell: number) => !isWater(map.tiles[cell].terrain) && !unsafeGround(map.tiles[cell].terrain);
  area.entries.forEach((entry, k) => {
    if (k === area.way) return;
    shaping.closed.push({ gate: entry.gate, mouth: entry.mouth });
    const rim = entry.rim.map((cell) => point((cell % width) + 0.5, Math.floor(cell / width) + 0.5));
    const near = (p: Point) => Math.min(...rim.map((r) => distance(r, p)));
    const reach = Math.ceil(shapingRules.rockReach) + 1;
    const xs = rim.map((r) => r.x), ys = rim.map((r) => r.y);
    const stone: { cell: number; gap: number }[] = [];
    for (let y = Math.max(0, Math.floor(Math.min(...ys)) - reach); y <= Math.min(map.height() - 1, Math.floor(Math.max(...ys)) + reach); ++y)
      for (let x = Math.max(0, Math.floor(Math.min(...xs)) - reach); x <= Math.min(width - 1, Math.floor(Math.max(...xs)) + reach); ++x) {
        const cell = y * width + x, gap = near(point(x + 0.5, y + 0.5));
        if (!walkable(cell)) continue;
        if (!area.inside[cell]) {
          if (gap > shapingRules.crag) continue;
          const tile = map.tiles[cell];
          tile.terrain = Terrain.Mountain;
          tile.trees = tile.wild = 0;
          shaping.crag.push(cell);
        } else if (gap <= shapingRules.rockReach && !area.field[cell] && !held.has(cell) && hash01(seed, x, y, 60) < 0.55)
          stone.push({ cell, gap });
      }
    // Nearest the rim first, each standing alone so that each is a rock of its own.
    stone.sort((a, b) => a.gap - b.gap || a.cell - b.cell);
    for (const { cell } of stone) {
      const x = cell % width, y = Math.floor(cell / width);
      if (sides.some(([dx, dy]) => map.inside(x + dx, y + dy) && map.at(x + dx, y + dy).terrain === Terrain.Rock)) continue;
      if (town.network.distance(point(x + 0.5, y + 0.55)).distance < 1) continue;
      const tile = map.tiles[cell];
      tile.terrain = Terrain.Rock;
      tile.trees = tile.wild = 0;
      tile.quarried = false;
      shaping.rocks.push(cell);
    }
  });
}
/**
 * Shapes the shore of a game the player is in: lays the strand on the right and closes every other way in. Derived
 * from the map alone and done again on every start and load, where it finds the work done and changes nothing. The
 * play area is found again after; the caller rebuilds the ground (`keepToPlayArea`).
 */
/** The shore a new game lays now, by the experiments: Map 2 (`side`), Ymir's brow, the way below or the strand. */
export const designNow = (): ShoreDesign =>
  experiment('arena') ? (experiment('sideMap') && shoreDesign.mode === 'brow' ? 'side' : shoreDesign.mode) : 'strand';
/** `side-wide` is Map 2 as laid before 2026-12-05, kept for its saves. */
export type ShoreDesign = 'strand' | 'brow' | 'bottom' | 'side' | 'side-wide';
export function shapeShore(town: ShoreTown, design: ShoreDesign = designNow()): void {
  // Ymir's brow (experiment): the shore within a ring of mountains, the horde coming down through its saddle at the top.
  // No strand and no ways closed: the land itself guides them. The title's still scene is laid the same way.
  // Or, the user's proposal: the generated shore, its lowest way open and the others closed by mountain (`bottom-way.ts`).
  // Only on a generated founding shore (a map read from a file without Ymir's body keeps the strand).
  if (design !== 'strand' && town.world.giant()) {
    if (design === 'bottom') layBottomWay(town.world);
    else layBrow(town.world, design);
    forgetPlayArea(town.world);
    return;
  }
  const map = town.world, line = strandLine(map),
    shaping: Shaping = shaped.get(map) ?? { strand: line, crag: [], rocks: [], closed: [] };
  layStrand(map, line);
  forgetPlayArea(map);
  const area = playArea(map);
  if (area.entries.length > 1) {
    closeWays(town, area, shaping);
    forgetPlayArea(map);
  }
  shaped.set(map, shaping);
}
/**
 * Raiders of an older save left in the land beyond a way now closed would stand there for good: they come out at the
 * one way's mouth instead.
 */
export function bringRaidersToTheWay(town: Town): void {
  const area = playArea(town.world), entry = area.entries[area.way], open = town.home.open ?? town.grid;
  if (!entry) return;
  for (const m of town.beasts) {
    if (!m.raider || m.health <= 0 || open.reaches(m.position, entry.gate)) continue;
    m.position = open.nearestWalkable(entry.mouth);
    m.home = { ...m.position };
    m.path = [];
  }
}
