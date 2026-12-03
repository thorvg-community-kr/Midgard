// Semantic translation of native walk_paths.cpp. Grid/graph iteration and A* ties retain native order.
import { Footprint, Point, point, distance, lerp, segmentDistance } from './geometry';
import { f32 } from './numeric';
import { WorldMap } from './world-map';
import { Terrain, isWater, impassable } from './world-types';
import { RoadNetwork, RoadSegment } from './road-network';
import { RoadGraph } from './road-graph';
import { footBlockedBy, footSegmentBlockedBy, footBounds } from './person-collision';
import { PairMinHeap } from './priority-queue';
const pavedCost = f32(.3), roadCost = f32(.4), forestCost = f32(1.4), rockCost = f32(1.8), searchLimit = 60000;
const roadReach = f32(.75);
/** What crossing a wall tile costs a search, in tiles of open ground (`WalkGrid.tolls`). */
export const wallToll = 14;
// Hazard costs make ordinary residents prefer a safe detour. Protected feet treat the same cells as open ground.
const lavaCost = 96, driftCost = 32;
type Footing = { lavaProof: boolean; snowGrip: number } | null;
function footingCost(cost: number, boots: Footing): number {
    if ((cost === lavaCost && boots?.lavaProof) || (cost === driftCost && boots?.snowGrip)) return 1;
    return cost;
}
export const lavaHealthPerSecond = 0.035;
/** Tiles a second on each kind of ground. */
export const walkSpeed = { paved: f32(2.6), road: f32(2.1), forest: f32(.85), rock: f32(.75), open: f32(1.1) };
const equal = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
/** What of a tile the walking ground reads: its terrain, whether trees stand on it, whether its rock is quarried. */
const tileGround = (tile: { terrain: Terrain; trees: number; quarried: boolean }): number =>
    tile.terrain | (tile.trees ? 256 : 0) | (tile.quarried ? 512 : 0);
/** The cost of walking a cell by its ground alone (`tileGround`), before roads and buildings; 0 where it is blocked. */
function groundCostOf(ground: number, cell: number, passage: WorldMap['passageCells']): number {
    const terrain = (ground & 255) as Terrain;
    if (passage?.deepSnow.has(cell)) return driftCost;
    if (terrain === Terrain.Lava) return lavaCost;
    if (isWater(terrain) || impassable(terrain) || (cell === passage?.basaltCell && !(ground & 512))) return 0;
    if (terrain === Terrain.Rock) return rockCost;
    return ground & 256 ? forestCost : 1;
}
class Search {
    score = new Float32Array();
    parent = new Int32Array();
    stamp = new Uint32Array();
    open = new PairMinHeap();
    current = 0;
    begin(cells: number): void { if (this.stamp.length < cells) {
        this.score = new Float32Array(cells);
        this.parent = new Int32Array(cells);
        this.stamp = new Uint32Array(cells);
    } this.current = (f32(this.current + 1)) >>> 0; if (!this.current) {
        this.stamp.fill(0);
        this.current = 1;
    } this.open.clear(); }
    scoreAt(n: number): number { return this.stamp[n] === this.current ? this.score[n] : f32(1e30); }
    parentAt(n: number): number { return this.stamp[n] === this.current ? this.parent[n] : -1; }
    set(n: number, value: number, from: number): void { this.stamp[n] = this.current; this.score[n] = value; this.parent[n] = from; }
}
const search = new Search();
/** How many corners ahead a way is looked along for a straight cut. */
const pullReach = 8;
/** Dead ends a walk grid remembers at once (`WalkGrid.deadEnds`). */
const deadEndsKept = 16;
/** Kept below 1 so that rounding never lifts the guess above the real cost. */
const guessShare = .999;
/**
 * The least a way can cost over `octile` tiles between two cells `fromRoad` and `toRoad` tiles from the nearest
 * road: all of it over ground (a tile costs 1 at the least: open ground, or lava and drifts to the shod), or a road
 * reached on the way, where the stretches to and from it still cross ground (less the step onto it) and the rest
 * may be paved.
 */
export function roadFloor(octile: number, fromRoad: number, toRoad: number): number {
    const ground = Math.max(0, fromRoad - 1.4143) + Math.max(0, toRoad - 1.4143);
    return Math.min(octile, ground + pavedCost * Math.max(0, octile - ground));
}
/** Counts of the grid searches, for measuring studies; nothing in the game reads them. */
export const searchStats = { searches: 0, expanded: 0, capped: 0 };

const edgeNeighbours = [[-1, 0], [1, 0], [0, -1], [0, 1]] as const;
const touchingNeighbours = [...edgeNeighbours, [-1, -1], [1, -1], [-1, 1], [1, 1]] as const;
function labelRegions(costs: Float32Array, columns: number, allowCorners: boolean): Int32Array<ArrayBuffer> {
    const labels = new Int32Array(costs.length).fill(-1), pending: number[] = [];
    const neighbours = allowCorners ? touchingNeighbours : edgeNeighbours;
    for (let first = 0, label = 0; first < costs.length; ++first) {
        if (costs[first] <= 0 || labels[first] >= 0) continue;
        labels[first] = label;
        pending.push(first);
        while (pending.length) {
            const cell = pending.pop()!, x = cell % columns;
            for (const [dx, dy] of neighbours) {
                const next = cell + dx + dy * columns;
                if (x + dx < 0 || x + dx >= columns || next < 0 || next >= costs.length ||
                    costs[next] <= 0 || labels[next] >= 0) continue;
                labels[next] = label;
                pending.push(next);
            }
        }
        ++label;
    }
    return labels;
}
/** The eight steps of the search, in the order it tries them. */
const stepX = [-1, 0, 1, -1, 1, -1, 0, 1] as const, stepY = [-1, -1, -1, 0, 0, 1, 1, 1] as const;
/** Tiles a side of the stretches of land walls are filed under for long walks (`WalkGrid.wallsBy`). */
const wallStretchTiles = 8;
/** The stretch a coordinate lies in, held to the land's stretches: a wall or a walk beyond the edge files at the edge. */
const wallStretch = (at: number, last: number): number => Math.max(0, Math.min(last, Math.floor(at / wallStretchTiles)));
/** The cells that cannot be walked, one bit each, only ever compared with the bits of the last regions labelled. */
function closedCells(costs: Float32Array): BigUint64Array<ArrayBuffer> {
    const words = new BigUint64Array(Math.ceil(costs.length / 64)), bits = new Uint32Array(words.buffer);
    for (let i = 0; i < costs.length; ++i) if (costs[i] <= 0) bits[i >>> 5] |= 1 << (i & 31);
    return words;
}
export class WalkGrid {
    columns = 0;
    rows = 0;
    costs = new Float32Array();
    // Terrain/laid-road access is independent of the coarse A* center samples.
    // A building may cover a cell center while leaving its road and doorway clear.
    groundCosts = new Float32Array();
    private narrowRoads = false;
    roadSegments: RoadSegment[] = [];
    roadGraph = new RoadGraph();
    private accessSegments: RoadSegment[] = [];
    private accessGraph = new RoadGraph();
    obstacles: Footprint[] = [];
    /** The walls near each cell, by cell; undefined where none is. */
    private cellWalls: (Footprint[] | undefined)[] = [];
    regions = new Int32Array();
    private groundRegions?: Int32Array;
    nearObstacle = new Uint8Array();
    blocked = new BigUint64Array();
    labeled = new BigUint64Array();
    /** Counts the rebuilds that may open or close ground; a patched tile's cost leaves it, so a route kept stays walkable. */
    shape = 0;
    /**
     * The tiles this ground may be walked on, 1 each: the play area, for the ground of Odin's side (`play-area.ts`).
     * Null where nothing fences the land. Set before `rebuild`.
     */
    fence: Uint8Array | null = null;
    /** The same land without the fence, where the creatures of the thought walk; kept by `rebuild` while a fence stands. */
    open: WalkGrid | null = null;
    /**
     * The tiles of standing walls, 1 each, on the ground of the creatures of the thought (the `walls` experiment): a
     * search goes round a wall where a way round costs less than `wallToll` tiles and through it otherwise, and a walk
     * (`clear`) never steps into one, so a raider stands at it and tears it down. Null where no wall stands.
     */
    tolls: Uint8Array | null = null;
    /** The walls the open twin is given at its next rebuild (`tolls`), and the footprints it is given in their stead: walls
     * stand in the way of Odin's side as any building does, while the creatures go round them or tear them down. */
    openTolls: Uint8Array | null = null;
    openObstacles: readonly Footprint[] | null = null;
    private tollsKey = '';
    private tollsLaid: Uint8Array | null = null;
    private reachable = new Map<number, boolean>();
    private reachableShape = -1;
    /** True when a route leads from `from` to `to`; asked again for the same two tiles, the answer is remembered. */
    reaches(from: Point, to: Point): boolean {
        if (this.reachableShape !== this.shape) {
            this.reachable.clear();
            this.reachableShape = this.shape;
        }
        const cells = this.columns * this.rows,
            at = (p: Point) => Math.min(cells - 1, Math.max(0, Math.floor(p.y) * this.columns + Math.floor(p.x))),
            key = at(from) * cells + at(to),
            known = this.reachable.get(key);
        if (known !== undefined) return known;
        const found = this.path(from, to).length > 0;
        if (this.reachable.size > 4096) this.reachable.clear();
        this.reachable.set(key, found);
        return found;
    }
    /**
     * The ground reached by searches that found no way, kept while the ground keeps its shape (`shape`): every cell a
     * search from one point reached. The search steps between cell centres but for its first steps, from the start's
     * point, and its last, onto the goal's point. So that ground holds any later search starting in it whose first steps
     * all lead into it, from the first one's cell (a search never steps out of its own start again), or from any cell of
     * it once it is widened by the steps out of the first start as from its centre (`closeFrom`, `anyStart`); unless the
     * first search's goal cell lay beside it (`goal`), when it holds only searches for that cell. Such a search finds no
     * way when its goal lies outside that ground and no cell of it beside the goal steps onto the goal's point, and is not
     * made: a horde asking for a way into ground walled off by buildings, each of its members for each place round a
     * wall, or for a foe standing just past a wall, searches once.
     */
    private deadEnds: { shape: number; reached: Uint8Array; start: number; anyStart: boolean; goal: number }[] = [];
    /** The step the search takes from cell `n` (from point `a`) to its neighbour `m` (to point `b`) is open. */
    private steps(n: number, m: number, a: Point, b: Point): boolean {
        const columns = this.columns, x = n % columns, y = (n - x) / columns, mx = m % columns, my = (m - mx) / columns;
        if (this.costs[m] <= 0) return false;
        if (mx !== x && my !== y && (this.costs[y * columns + mx] <= 0 || this.costs[my * columns + x] <= 0)) return false;
        return !((this.nearObstacle[n] || this.nearObstacle[m]) && this.blockedBy(a, b));
    }
    private centre(n: number): Point {
        const x = n % this.columns;
        return point(f32(x + f32(.5)), f32(f32((n - x) / this.columns) + f32(.5)));
    }
    /** Every step the search can take out of `cell`, from the point `at`, ends in `reached` (onto `goal`, at `to`). */
    private stepsOnlyInto(cell: number, at: Point, reached: Uint8Array, goal: number, to: Point): boolean {
        const columns = this.columns, x = cell % columns, y = (cell - x) / columns;
        for (const [dx, dy] of touchingNeighbours) {
            const nx = x + dx, ny = y + dy, m = ny * columns + nx;
            if (nx >= 0 && ny >= 0 && nx < columns && ny < this.rows && !reached[m] && this.steps(cell, m, at, m === goal ? to : this.centre(m))) return false;
        }
        return true;
    }
    /**
     * Widens `reached`, the ground a search from a point of `start` found, by what that search did not try: the steps out
     * of `start` as from its centre, and on from there as the search steps. False when that leads onto the goal's point
     * (the ground then holds for no other start).
     */
    private closeFrom(start: number, goal: number, to: Point, reached: Uint8Array): boolean {
        const columns = this.columns, pending = [start];
        while (pending.length) {
            const n = pending.pop()!, x = n % columns, y = (n - x) / columns, at = this.centre(n);
            for (const [dx, dy] of touchingNeighbours) {
                const nx = x + dx, ny = y + dy, m = ny * columns + nx;
                if (nx < 0 || ny < 0 || nx >= columns || ny >= this.rows || reached[m]) continue;
                if (!this.steps(n, m, at, m === goal ? to : this.centre(m))) continue;
                if (m === goal) return false;
                reached[m] = 1;
                pending.push(m);
            }
        }
        return true;
    }
    /** A cell of `reached` beside `goal` steps onto the point `to` in it, as a centre: all but the search's `start`. */
    private entered(goal: number, to: Point, reached: Uint8Array, start: number): boolean {
        const columns = this.columns, x = goal % columns, y = (goal - x) / columns;
        for (const [dx, dy] of touchingNeighbours) {
            const nx = x + dx, ny = y + dy, n = ny * columns + nx;
            if (nx >= 0 && ny >= 0 && nx < columns && ny < this.rows && reached[n] && n !== start && this.steps(n, goal, this.centre(n), to)) return true;
        }
        return false;
    }
    /** A cell of `reached`, or one beside it. */
    private touches(cell: number, reached: Uint8Array): boolean {
        const x = cell % this.columns, y = (cell - x) / this.columns;
        for (let dy = -1; dy <= 1; ++dy)
            for (let dx = -1; dx <= 1; ++dx) {
                const nx = x + dx, ny = y + dy;
                if (nx >= 0 && ny >= 0 && nx < this.columns && ny < this.rows && reached[ny * this.columns + nx]) return true;
            }
        return false;
    }
    private knownApart(from: Point, start: number, goal: number, to: Point): boolean {
        for (const dead of this.deadEnds) {
            // The cheap tests first: most searches are short and succeed.
            if (dead.shape !== this.shape || dead.reached.length !== this.costs.length || dead.reached[goal] || !dead.reached[start]) continue;
            if (!(dead.anyStart || dead.start === start) || (dead.goal >= 0 && dead.goal !== goal)) continue;
            if (this.stepsOnlyInto(start, from, dead.reached, goal, to) && !this.entered(goal, to, dead.reached, start)) return true;
        }
        return false;
    }
    private noteDeadEnd(start: number, goal: number, to: Point, state: Search): void {
        this.deadEnds = this.deadEnds.filter(dead => dead.shape === this.shape && dead.reached.length === this.costs.length);
        const reached = this.deadEnds.length >= deadEndsKept ? this.deadEnds.shift()!.reached.fill(0) : new Uint8Array(this.costs.length);
        for (let n = 0; n < this.costs.length; ++n) if (state.stamp[n] === state.current) reached[n] = 1;
        // What the search found from its own cell is kept for that cell whatever the widening finds.
        const own = reached.slice(), anyStart = this.closeFrom(start, goal, to, reached);
        const kept = anyStart ? reached : own;
        this.deadEnds.push({ shape: this.shape, reached: kept, start, anyStart, goal: this.touches(goal, kept) ? goal : -1 });
    }
    cost(x: number, y: number): number { return this.costs[f32(f32(y * this.columns) + x)]; }
    blockedBy(a: Point, b?: Point): boolean {
        if (!this.obstacles.length) return false;
        if (!b) {
            const x = Math.floor(a.x), y = Math.floor(a.y);
            if (x >= 0 && y >= 0 && x < this.columns && y < this.rows) {
                const walls = this.cellWalls[y * this.columns + x];
                if (walls) for (let i = 0; i < walls.length; ++i) if (footBlockedBy(a, walls[i])) return true;
                return false;
            }
            return this.obstacles.some(wall => footBlockedBy(a, wall));
        }
        // A walking step touches at most four adjacent tiles. Only nearby building footprints can intercept it.
        const ax = Math.floor(a.x), ay = Math.floor(a.y), bx = Math.floor(b.x), by = Math.floor(b.y);
        if (ax === bx && ay === by && ax >= 0 && ay >= 0 && ax < this.columns && ay < this.rows) {
            const walls = this.cellWalls[ay * this.columns + ax];
            if (walls) for (let i = 0; i < walls.length; ++i) if (footSegmentBlockedBy(a, b, walls[i])) return true;
            return false;
        }
        if (Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1 &&
            Math.min(ax, bx) >= 0 && Math.min(ay, by) >= 0 && Math.max(ax, bx) < this.columns && Math.max(ay, by) < this.rows) {
            for (let y = Math.min(ay, by); y <= Math.max(ay, by); ++y)
                for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); ++x) {
                    const walls = this.cellWalls[y * this.columns + x];
                    if (walls) for (let i = 0; i < walls.length; ++i) if (footSegmentBlockedBy(a, b, walls[i])) return true;
                }
            return false;
        }
        return this.blockedAlong(a, b);
    }
    /** A longer walk asks only the walls filed under the stretches of land its box crosses (`wallsBy`). */
    private blockedAlong(a: Point, b: Point): boolean {
        const columns = this.wallColumns, last = this.wallsBy.length / columns - 1, seen = ++this.wallStamp;
        const x0 = wallStretch(Math.min(a.x, b.x), columns - 1), x1 = wallStretch(Math.max(a.x, b.x), columns - 1),
            y0 = wallStretch(Math.min(a.y, b.y), last), y1 = wallStretch(Math.max(a.y, b.y), last);
        for (let y = y0; y <= y1; ++y)
            for (let x = x0; x <= x1; ++x)
                for (const k of this.wallsBy[y * columns + x]) {
                    if (this.wallSeen[k] === seen) continue;
                    this.wallSeen[k] = seen;
                    if (footSegmentBlockedBy(a, b, this.obstacles[k])) return true;
                }
        return false;
    }
    /**
     * Whether a wall stands across the step from the centre of cell `n` toward its neighbour `k` (`stepX`, `stepY`), as
     * `blockedBy` answers it, remembered while the walls stand (`shape`): 1 open, 2 walled, 0 not yet asked.
     */
    private walled = new Uint8Array();
    private walledShape = -1;
    private wallBetween(n: number, k: number): boolean {
        if (this.walledShape !== this.shape || this.walled.length !== this.costs.length * 8) {
            if (this.walled.length === this.costs.length * 8) this.walled.fill(0);
            else this.walled = new Uint8Array(this.costs.length * 8);
            this.walledShape = this.shape;
        }
        const known = this.walled[n * 8 + k];
        if (known) return known === 2;
        const x = n % this.columns, y = (n - x) / this.columns, nx = x + stepX[k], ny = y + stepY[k];
        const blocked = this.blockedBy(point(f32(x + f32(.5)), f32(y + f32(.5))), point(f32(nx + f32(.5)), f32(ny + f32(.5))));
        this.walled[n * 8 + k] = blocked ? 2 : 1;
        return blocked;
    }
    /** The walls by stretch of land (`wallStretch`), each under every stretch its reach crosses; asked by a long walk. */
    private wallsBy: number[][] = [[]];
    private wallColumns = 1;
    private wallSeen = new Uint32Array();
    private wallStamp = 0;
    private fileWalls(): void {
        const columns = Math.max(1, Math.ceil(this.columns / wallStretchTiles)), rows = Math.max(1, Math.ceil(this.rows / wallStretchTiles));
        this.wallColumns = columns;
        this.wallsBy = Array.from({ length: columns * rows }, () => []);
        this.wallSeen = new Uint32Array(this.obstacles.length);
        this.wallStamp = 0;
        this.obstacles.forEach((wall, k) => {
            const radius = wall.half * Math.SQRT2 + Math.hypot(footBounds.halfX, footBounds.halfY);
            for (let y = wallStretch(wall.center.y - radius, rows - 1); y <= wallStretch(wall.center.y + radius, rows - 1); ++y)
                for (let x = wallStretch(wall.center.x - radius, columns - 1); x <= wallStretch(wall.center.x + radius, columns - 1); ++x)
                    this.wallsBy[y * columns + x].push(k);
        });
    }
    private groundCost(x: number, y: number): number {
        return this.groundCosts[y * this.columns + x] ?? this.cost(x, y);
    }
    private rasterGap(at: Point): boolean {
        const x = Math.floor(at.x), y = Math.floor(at.y);
        return x >= 0 && y >= 0 && x < this.columns && y < this.rows && this.cost(x, y) <= 0 && this.groundCost(x, y) > 0;
    }
    /** A walkable foot can share its cell with a wall. Join the grid by a laid road or across a
     * clear edge to a neighbouring centre. Another side may lead to a different connected region. */
    private gridEntries(at: Point, boots: Footing): Point[] {
        if (!this.rasterGap(at)) return [at];
        const snap = this.roadGraph.snap(at), on = snap.point;
        const x = Math.floor(at.x), y = Math.floor(at.y);
        const entries = edgeNeighbours.map(([dx, dy]) => point(x + dx + .5, y + dy + .5))
            .filter(p => this.walkable(p) && this.cost(Math.floor(p.x), Math.floor(p.y)) > 0 &&
                this.clear(at, p, Infinity, true, boots))
            .sort((a, b) => distance(a, at) - distance(b, at));
        if (snap.distance < roadReach && this.walkable(on) && this.cost(Math.floor(on.x), Math.floor(on.y)) > 0 &&
            this.clear(at, on, Infinity, true, boots)) entries.unshift(on);
        return entries;
    }
    private crossesRasterGap(a: Point, b: Point): boolean {
        const steps = Math.max(1, Math.ceil(distance(a, b) / .25));
        for (let i = 0; i <= steps; ++i) if (this.rasterGap(lerp(a, b, i / steps))) return true;
        return false;
    }
    private travelCost(path: readonly Point[], boots: Footing): number {
        let total = 0;
        for (let i = 1; i < path.length; ++i) {
            const a = path[i - 1], b = path[i], span = distance(a, b), steps = Math.max(1, Math.ceil(span / .25));
            for (let k = 0; k < steps; ++k) {
                const p = lerp(a, b, (k + .5) / steps);
                total += span / steps * footingCost(this.groundCost(Math.floor(p.x), Math.floor(p.y)), boots);
            }
        }
        return total;
    }
    /**
     * Cuts the corners of a way that a straight walk crosses at no more cost: the cell-by-cell search bends at every
     * change of ground (a forest's edge, a road's side), and a walker following it zigzags. A cut is taken only where
     * the line is clear and costs no more than the bends it replaces, so roads stay preferred and nothing is crossed
     * that the way did not cross.
     */
    private pulled(path: Point[], checkTerrainCorners: boolean, boots: Footing): Point[] {
        if (path.length < 3) return path;
        const out = [path[0]];
        for (let i = 0; i < path.length - 1;) {
            let next = i + 1;
            for (let j = Math.min(path.length - 1, i + pullReach); j > i + 1; --j) {
                if (!this.clear(path[i], path[j], Infinity, checkTerrainCorners, boots)) continue;
                if (this.travelCost([path[i], path[j]], boots) <= this.travelCost(path.slice(i, j + 1), boots) + 1e-4) {
                    next = j;
                    break;
                }
            }
            out.push(path[next]);
            i = next;
        }
        return out;
    }
    /** Admit the authored road centerline before coarse regions can reject it. */
    private corridorPath(from: Point, to: Point, checkTerrainCorners: boolean, boots: Footing): Point[] {
        if (!this.obstacles.length) return [];
        let candidate: Point[] = [];
        if (this.narrowRoads) {
            // A short planned bridge can be impassable while a longer laid
            // bridge remains usable. Rejecting that shortcut must not hide the
            // completed network's independently valid route.
            const graphs = this.accessGraph === this.roadGraph ? [this.roadGraph] : [this.roadGraph, this.accessGraph];
            for (const graph of graphs) {
                const route = graph.route(from, to);
                let crossed = false, valid = route.length > 0;
                for (let i = 1; i < route.length; ++i) {
                    if (!this.clear(route[i - 1], route[i], Infinity, checkTerrainCorners, boots)) { valid = false; break; }
                    crossed ||= this.crossesRasterGap(route[i - 1], route[i]);
                }
                if (valid && crossed && (!candidate.length || this.travelCost(route, boots) < this.travelCost(candidate, boots)))
                    candidate = route.filter((p, i) => !i || !equal(p, route[i - 1]));
            }
        }
        // Construction fronts and door aprons may be in the same partial cells
        // before any road has been laid. This is an exact clear segment, not an
        // exemption for crossing buildings or impassable terrain.
        if (this.crossesRasterGap(from, to) && this.clear(from, to, Infinity, checkTerrainCorners, boots)) {
            const direct = [from, to];
            if (!candidate.length || this.travelCost(direct, boots) <= this.travelCost(candidate, boots)) return direct;
        }
        return candidate;
    }
    /** What the last rebuild read: the tiles' walking ground, the passage cells and the roads. */
    private ground = { tiles: null as unknown[] | null, passage: null as unknown, drifts: -1, roads: '', fence: null as Uint8Array | null };
    /** Each tile's `tileGround` as the last rebuild read it, and the tiles found changed since, with their former ground. */
    private tileGrounds = new Uint16Array();
    private changedTiles: number[] = [];
    /**
     * Compares what a rebuild would read with what the last one read: 'same' when nothing walkable moved (most changes
     * to a town), 'tiles' when only some tiles' ground changed (`changedTiles`), else 'changed'.
     */
    private unchanged(map: WorldMap, roads: RoadNetwork, sameWalls: boolean): 'same' | 'tiles' | 'changed' {
        const tiles = map.tiles, changed = this.changedTiles,
            sameTiles = this.ground.tiles === tiles && this.tileGrounds.length === tiles.length;
        changed.length = 0;
        if (!sameTiles) this.tileGrounds = new Uint16Array(tiles.length);
        const grounds = this.tileGrounds;
        for (let i = 0; i < tiles.length; ++i) {
            const value = tileGround(tiles[i]);
            if (grounds[i] === value) continue;
            if (sameTiles) changed.push(i, grounds[i]);
            grounds[i] = value;
        }
        const passage = map.passageCells;
        let road = '';
        for (const segment of roads.segments()) {
            const r = roads.road(segment.road);
            road += `${segment.road}:${segment.a.x},${segment.a.y},${segment.b.x},${segment.b.y},${r?.built ?? -1},${r?.wear ?? -1},${r?.paved ? 1 : 0};`;
        }
        for (const segment of roads.builtSegments()) road += `${segment.road}:${segment.a.x},${segment.a.y},${segment.b.x},${segment.b.y}|`;
        const last = this.ground,
            same = sameWalls && sameTiles && last.passage === passage && last.fence === this.fence &&
                last.drifts === (passage?.deepSnow.size ?? -1) && last.roads === road;
        this.ground = { tiles, passage, drifts: passage?.deepSnow.size ?? -1, roads: road, fence: this.fence };
        return !same ? 'changed' : changed.length ? 'tiles' : 'same';
    }
    /**
     * A felled tree or a quarried rock: the changed tiles take their new ground cost in place, so long as none of them
     * lies under a road or a building or opens or closes ground. False when a whole rebuild is needed.
     */
    private patchTiles(map: WorldMap): boolean {
        const changed = this.changedTiles, passage = map.passageCells, fence = this.fence;
        if (this.groundCosts.length !== this.costs.length) return false;
        for (let k = 0; k < changed.length; k += 2) {
            const cell = changed[k], before = groundCostOf(changed[k + 1], cell, passage),
                after = groundCostOf(this.tileGrounds[cell], cell, passage);
            // Beyond the fence a tile stays closed whatever grows or falls on it.
            if (fence && !fence[cell]) continue;
            if (this.groundCosts[cell] !== before || this.costs[cell] !== before || (before > 0) !== (after > 0)) return false;
        }
        for (let k = 0; k < changed.length; k += 2) {
            const cell = changed[k];
            if (fence && !fence[cell]) continue;
            this.costs[cell] = this.groundCosts[cell] = groundCostOf(this.tileGrounds[cell], cell, passage);
        }
        return true;
    }
    rebuild(map: WorldMap, roads: RoadNetwork, buildings: readonly Footprint[] = []): void {
        // Fenced ground keeps its open twin in step: every change of the land is read by both.
        const fence = this.fence;
        if (fence) {
            this.open ??= new WalkGrid();
            this.open.tolls = this.openTolls;
            this.open.rebuild(map, roads, this.openObstacles ?? buildings);
        } else this.open = null;
        let tollsKey = '';
        if (this.tolls) for (let i = 0; i < this.tolls.length; ++i) if (this.tolls[i]) tollsKey += i + ',';
        const tollsChanged = tollsKey !== this.tollsKey, tollsBefore = this.tollsLaid;
        this.tollsKey = tollsKey;
        this.tollsLaid = this.tolls?.slice() ?? null;
        const sameShape = this.columns === map.width() && this.rows === map.height(), sameWalls = sameShape && this.obstacles.length === buildings.length && this.obstacles.every((f, i) => equal(f.center, buildings[i].center) && f.half === buildings[i].half && f.angle === buildings[i].angle);
        const ground = this.unchanged(map, roads, sameWalls);
        if (!tollsChanged && (ground === 'same' || (ground === 'tiles' && this.patchTiles(map)))) return;
        // A wall tile raised or torn down only changes what crossing that tile costs: no ground opens or closes.
        if (tollsChanged && ground === 'same' && this.costs.length === map.tiles.length) {
            for (let i = 0; i < this.costs.length; ++i) {
                const was = !!tollsBefore?.[i], now = !!this.tolls?.[i];
                if (was !== now && this.costs[i] > 0) this.costs[i] = f32(this.costs[i] + (now ? wallToll : -wallToll));
            }
            this.reachable.clear();
            return;
        }
        ++this.shape;
        if (!sameWalls) this.obstacles = buildings.map(b => new Footprint({ ...b.center }, b.half, b.angle));
        this.columns = map.width();
        this.rows = map.height();
        this.costs = new Float32Array(f32(this.columns * this.rows)).fill(1);
        const passage = map.passageCells, grounds = this.tileGrounds;
        // `unchanged` has just read every tile's ground into `tileGrounds`.
        for (let i = 0; i < this.costs.length; ++i) this.costs[i] = fence && !fence[i] ? 0 : groundCostOf(grounds[i], i, passage);
        const laid = roads.builtSegments().filter(segment => { const road = roads.road(segment.road); return !(road && road.wear >= 1); });
        if (laid.length !== this.roadSegments.length || laid.some((s, i) => s.road !== this.roadSegments[i].road || !equal(s.a, this.roadSegments[i].a) || !equal(s.b, this.roadSegments[i].b))) {
            this.roadGraph = RoadGraph.build(laid);
            this.roadSegments = laid;
        }
        for (const segment of this.roadSegments) {
            const road = roads.road(segment.road), cost = road?.paved ? pavedCost : roadCost, samples = f32(1 + Math.ceil(f32(distance(segment.a, segment.b) / f32(.4))));
            for (let i = 0; i <= samples; ++i) {
                const p = lerp(segment.a, segment.b, f32(i / samples));
                for (let dy = -1; dy <= 1; ++dy)
                    for (let dx = -1; dx <= 1; ++dx) {
                        const x = f32(Math.floor(p.x) + dx), y = f32(Math.floor(p.y) + dy);
                        if (x < 0 || y < 0 || x >= this.columns || y >= this.rows)
                            continue;
                        const cell = f32(f32(y * this.columns) + x), c = this.costs[cell];
                        if (fence && !fence[cell]) continue;
                        // The edge of a laid road cannot cool a neighboring lava cell.
                        if (c === lavaCost || c === driftCost || (cell === passage?.basaltCell && !map.tiles[cell].quarried)) continue;
                        if (distance(point(f32(x + f32(.5)), f32(y + f32(.5))), p) >= roadReach)
                            continue;
                        this.costs[cell] = c > 0 && c < cost ? c : cost;
                    }
            }
        }
        const sameGround = sameShape && this.groundCosts.length === this.costs.length && this.costs.every((cost, i) => (cost > 0) === (this.groundCosts[i] > 0));
        if (!sameGround) this.groundRegions = undefined;
        this.groundCosts = this.costs.slice();
        for (const f of this.obstacles) {
            const x0 = Math.floor(f32(f.center.x - f32(f.half * f32(1.5)))), x1 = Math.floor(f32(f.center.x + f32(f.half * f32(1.5)))), y0 = Math.floor(f32(f.center.y - f32(f.half * f32(1.5)))), y1 = Math.floor(f32(f.center.y + f32(f.half * f32(1.5))));
            for (let y = Math.max(0, y0); y <= Math.min(f32(this.rows - 1), y1); ++y)
                for (let x = Math.max(0, x0); x <= Math.min(f32(this.columns - 1), x1); ++x)
                    if (footBlockedBy(point(f32(x + f32(.5)), f32(y + f32(.5))), f))
                        this.costs[f32(f32(y * this.columns) + x)] = 0;
        }
        if (this.tolls) for (let i = 0; i < this.costs.length; ++i) if (this.tolls[i] && this.costs[i] > 0) this.costs[i] = f32(this.costs[i] + wallToll);
        if (!sameWalls) {
            this.fileWalls();
            this.nearObstacle = new Uint8Array(this.costs.length);
            this.cellWalls = new Array(this.costs.length);
            for (const f of this.obstacles) {
                const reach = f32(f32(f.half * f32(1.415)) + 1), x0 = Math.max(0, Math.floor(f32(f.center.x - reach))), x1 = Math.min(f32(this.columns - 1), Math.floor(f32(f.center.x + reach))), y0 = Math.max(0, Math.floor(f32(f.center.y - reach))), y1 = Math.min(f32(this.rows - 1), Math.floor(f32(f.center.y + reach)));
                for (let y = y0; y <= y1; ++y)
                    for (let x = x0; x <= x1; ++x) {
                        this.nearObstacle[y * this.columns + x] = 1;
                    }
                // A foot can only meet the wall within its rotated outline, expanded by the width of the foot.
                const span = f.half * (Math.abs(Math.cos(f.angle)) + Math.abs(Math.sin(f.angle)));
                const left = Math.max(0, Math.floor(f.center.x - span - footBounds.halfX));
                const right = Math.min(this.columns - 1, Math.floor(f.center.x + span + footBounds.halfX));
                const top = Math.max(0, Math.floor(f.center.y - span - footBounds.halfY));
                const bottom = Math.min(this.rows - 1, Math.floor(f.center.y + span + footBounds.halfY));
                for (let y = top; y <= bottom; y++) for (let x = left; x <= right; x++) {
                    const cell = y * this.columns + x;
                    (this.cellWalls[cell] ??= []).push(f);
                }
            }
        }
        // Route only through traversable geometry. Rejecting a shortest route
        // afterward can hide a longer dry route around an unfinished bridge.
        // Planned ground grants neither bridge access nor laid-road speed.
        const planned = roads.segments();
        if (!sameWalls || !sameGround || planned.length !== this.accessSegments.length || planned.some((s, i) => s.road !== this.accessSegments[i].road || !equal(s.a, this.accessSegments[i].a) || !equal(s.b, this.accessSegments[i].b))) {
            const traversable = planned.filter(s => this.clear(s.a, s.b, Infinity));
            const matchesLaid = traversable.length === laid.length && traversable.every((s, i) => s.road === laid[i].road && equal(s.a, laid[i].a) && equal(s.b, laid[i].b));
            this.accessGraph = matchesLaid ? this.roadGraph : RoadGraph.build(traversable);
            // RoadGraph also joins nearby endpoints. Those synthesized links
            // must obey the same clearance as the authored segments.
            if (this.accessGraph.links.some((links, i) => links.some(link => link.to > i && !this.clear(this.accessGraph.points[i], this.accessGraph.points[link.to], Infinity)))) {
                if (this.accessGraph === this.roadGraph) this.accessGraph = RoadGraph.build(traversable);
                this.accessGraph.links = this.accessGraph.links.map((links, i) => links.filter(link => this.clear(this.accessGraph.points[i], this.accessGraph.points[link.to], Infinity)));
            }
            this.accessSegments = planned;
        }
        this.narrowRoads = this.accessGraph.nodes().some(p => this.rasterGap(p) && !this.blockedBy(p));
        this.blocked = closedCells(this.costs);
        if (sameShape && this.regions.length === this.costs.length && this.blocked.length === this.labeled.length && this.blocked.every((v, i) => v === this.labeled[i]))
            return;
        this.labeled = this.blocked.slice();
        this.regions = labelRegions(this.costs, this.columns, false);
    }
    private roadReach = new Float32Array();
    private roadReachOf: Float32Array | null = null;
    /** Each cell's straight distance (octile, in tiles) to the nearest cell of laid road; Infinity with no road. */
    roadDistances(): Float32Array {
        if (this.roadReachOf === this.costs) return this.roadReach;
        const columns = this.columns, rows = this.rows, reach = new Float32Array(this.costs.length).fill(Infinity);
        for (let i = 0; i < this.costs.length; ++i) if (this.costs[i] > 0 && this.costs[i] <= roadCost) reach[i] = 0;
        // Two sweeps of a chamfer transform give the octile distance over the open plane (walls do not lengthen it).
        const relax = (i: number, j: number, step: number) => { if (reach[j] + step < reach[i]) reach[i] = reach[j] + step; };
        for (let y = 0; y < rows; ++y)
            for (let x = 0; x < columns; ++x) {
                const i = y * columns + x;
                if (x > 0) relax(i, i - 1, 1);
                if (y > 0) {
                    relax(i, i - columns, 1);
                    if (x > 0) relax(i, i - columns - 1, 1.4142);
                    if (x + 1 < columns) relax(i, i - columns + 1, 1.4142);
                }
            }
        for (let y = rows - 1; y >= 0; --y)
            for (let x = columns - 1; x >= 0; --x) {
                const i = y * columns + x;
                if (x + 1 < columns) relax(i, i + 1, 1);
                if (y + 1 < rows) {
                    relax(i, i + columns, 1);
                    if (x + 1 < columns) relax(i, i + columns + 1, 1.4142);
                    if (x > 0) relax(i, i + columns - 1, 1.4142);
                }
            }
        this.roadReach = reach;
        this.roadReachOf = this.costs;
        return reach;
    }
    /** Cheap rejection for targets on another island. Exact feet, narrow streets and corners can
     * join cells the centre-based route grid separates, so the fallback only looks at the ground. */
    sharesLand(a: Point, b: Point): boolean {
        const cell = Math.floor(a.y) * this.columns + Math.floor(a.x);
        const other = Math.floor(b.y) * this.columns + Math.floor(b.x);
        if (this.regions[cell] >= 0 && this.regions[cell] === this.regions[other]) return true;
        this.groundRegions ??= labelRegions(this.groundCosts, this.columns, true);
        return this.groundRegions[cell] >= 0 && this.groundRegions[cell] === this.groundRegions[other];
    }
    walkable(p: Point): boolean { const x = Math.floor(p.x), y = Math.floor(p.y); return x >= 0 && y >= 0 && x < this.columns && y < this.rows && this.groundCost(x, y) > 0 && !this.blockedBy(p); }
    speedAt(p: Point, boots: Footing = null): number {
        const x = Math.floor(p.x), y = Math.floor(p.y);
        if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return walkSpeed.open;
        switch (footingCost(this.groundCost(x, y), boots)) {
            case lavaCost: return walkSpeed.open * 0.5;
            case driftCost: return walkSpeed.open * 0.55;
            case pavedCost: return walkSpeed.paved;
            case roadCost: return walkSpeed.road;
            case forestCost: return walkSpeed.forest;
            case rockCost: return walkSpeed.rock;
            default: return walkSpeed.open;
        }
    }
    nearestWalkable(p: Point): Point { if (this.walkable(p))
        return p; let nearest = p, gap = 1e30; for (let dy = -4; dy <= 4; ++dy)
        for (let dx = -4; dx <= 4; ++dx) {
            const q = point(f32(f32(Math.floor(p.x) + dx) + f32(.5)), f32(f32(Math.floor(p.y) + dy) + f32(.5))), candidate = distance(p, q);
            if (candidate < gap && this.walkable(q)) {
                nearest = q;
                gap = candidate;
            }
        } return nearest; }
    clear(a: Point, b: Point, limit: number, checkTerrainCorners = false, boots: Footing = null): boolean {
        if (this.blockedBy(a, b)) return false;
        if (this.tolls && this.tollAlong(a, b) >= 0) return false;
        const steps = Math.max(1, Math.trunc(f32(distance(a, b) / f32(.25))));
        // `lerp(a, b, i / steps)` written out, the same f32 steps, without three points a sample.
        const dx = f32(b.x - a.x), dy = f32(b.y - a.y);
        for (let i = 0; i <= steps; ++i) {
            const t = f32(i / steps), x = Math.floor(f32(a.x + f32(dx * t))), y = Math.floor(f32(a.y + f32(dy * t)));
            if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return false;
            const cost = footingCost(this.groundCost(x, y), boots);
            if (cost <= 0 || cost > f32(limit + f32(1e-4))) return false;
        }
        return !checkTerrainCorners || this.crossesOnlyWalkableTiles(a, b, limit, boots);
    }
    /**
     * The first wall tile (`tolls`) a straight walk from `a` to `b` steps into, as a cell, or -1; the tile `a` stands on
     * does not count, so one caught on a wall as it rose can step off it.
     */
    tollAlong(a: Point, b: Point): number {
        const tolls = this.tolls;
        if (!tolls) return -1;
        let x = Math.floor(a.x), y = Math.floor(a.y);
        const endX = Math.floor(b.x), endY = Math.floor(b.y), dx = b.x - a.x, dy = b.y - a.y, stepX = Math.sign(dx), stepY = Math.sign(dy);
        const at = (cx: number, cy: number) => (cx >= 0 && cy >= 0 && cx < this.columns && cy < this.rows ? cy * this.columns + cx : -1);
        for (let guard = 0; (x !== endX || y !== endY) && guard < 4096; ++guard) {
            const crossX = x === endX ? Infinity : ((stepX > 0 ? x + 1 : x) - a.x) / dx;
            const crossY = y === endY ? Infinity : ((stepY > 0 ? y + 1 : y) - a.y) / dy;
            // Through a corner both tiles beside it are touched: a wall's corner is not a gap.
            if (crossX === crossY) for (const cell of [at(x + stepX, y), at(x, y + stepY)]) if (cell >= 0 && tolls[cell]) return cell;
            if (crossX <= crossY) x += stepX;
            if (crossY <= crossX) y += stepY;
            const cell = at(x, y);
            if (cell >= 0 && tolls[cell]) return cell;
        }
        return -1;
    }
    /** Quarter-tile cost samples can miss a sliver of impassable ground on a resident's route. */
    private crossesOnlyWalkableTiles(a: Point, b: Point, limit: number, boots: Footing): boolean {
        let x = Math.floor(a.x), y = Math.floor(a.y);
        const endX = Math.floor(b.x), endY = Math.floor(b.y);
        const dx = b.x - a.x, dy = b.y - a.y, stepX = Math.sign(dx), stepY = Math.sign(dy);
        // clear() has checked both endpoints. Walk the grid lines between them in order.
        while (x !== endX || y !== endY) {
            const crossX = x === endX ? Infinity : ((stepX > 0 ? x + 1 : x) - a.x) / dx;
            const crossY = y === endY ? Infinity : ((stepY > 0 ? y + 1 : y) - a.y) / dy;
            // A point exactly on a vertex belongs to the positive side of both grid lines.
            if (crossX === crossY && stepX !== stepY && this.groundCost(Math.max(x, x + stepX), Math.max(y, y + stepY)) <= 0)
                return false;
            if (crossX <= crossY) x += stepX;
            if (crossY <= crossX) y += stepY;
            const cost = this.groundCost(x, y);
            if (cost <= 0 || ((cost === lavaCost || cost === driftCost) && footingCost(cost, boots) > limit)) return false;
        }
        return true;
    }
    path(from: Point, to: Point, checkTerrainCorners = false, boots: Footing = null): Point[] {
        if (!this.costs.length)
            return [];
        const origin = from;
        from = this.nearestWalkable(from);
        if (!this.walkable(from) || !this.walkable(to))
            return [];
        const sx = Math.floor(from.x), sy = Math.floor(from.y), gx = Math.floor(to.x), gy = Math.floor(to.y);
        if (sx < 0 || sy < 0 || sx >= this.columns || sy >= this.rows)
            return [];
        if (sx === gx && sy === gy) {
            if (this.blockedBy(from, to))
                return [];
            return equal(origin, from) ? [from, to] : [origin, from, to];
        }
        const corridor = this.corridorPath(from, to, checkTerrainCorners, boots);
        const fallback = corridor.length && !equal(origin, from) ? [origin, ...corridor] : corridor;
        const index = (x: number, y: number): number => f32(f32(y * this.columns) + x), start = index(sx, sy), goal = index(gx, gy);
        if (this.costs[start] <= 0 || this.costs[goal] <= 0) {
            if (fallback.length) return fallback;
            const entries = this.gridEntries(from, boots), exits = this.gridEntries(to, boots);
            for (const entry of entries) for (const exit of exits) {
                const route = this.path(entry, exit, checkTerrainCorners, boots);
                if (!route.length) continue;
                if (!equal(from, entry)) route.unshift(from);
                if (!equal(origin, from)) route.unshift(origin);
                if (!equal(to, exit)) route.push(to);
                return route;
            }
            return [];
        }
        if (this.regions[start] !== this.regions[goal])
            return fallback;
        if (this.deadEnds.length && this.knownApart(from, start, goal, to))
            return fallback;
        const state = search;
        state.begin(f32(this.columns * this.rows));
        const open = state.open;
        // A lower bound of the cost left: the straight way over open ground, unless a road could be reached on the way
        // (roadFloor). Exact routes as before; far fewer cells looked at where the way is mostly open ground.
        const toRoads = this.roadDistances(), goalToRoad = toRoads[goal];
        const guess = (x: number, y: number): number => {
            const dx = Math.abs(x - gx), dy = Math.abs(y - gy), octile = Math.max(dx, dy) + .4142 * Math.min(dx, dy);
            return f32(roadFloor(octile, toRoads[y * this.columns + x], goalToRoad) * guessShare);
        };
        state.set(start, 0, -1);
        open.add(guess(sx, sy), start);
        let expanded = 0;
        const costs = this.costs, near = this.nearObstacle, columns = this.columns, rows = this.rows;
        while (!open.empty() && expanded < searchLimit) {
            const n = open.take(), f = open.key;
            if (n === goal)
                break;
            const x = n % columns, y = Math.floor(f32(n / columns)), g = state.scoreAt(n);
            if (f32(f - guess(x, y)) > f32(g + f32(1e-3)))
                continue;
            ++expanded;
            const here = footingCost(costs[n], boots), fromStart = x === sx && y === sy;
            for (let k = 0; k < 8; ++k) {
                const dx = stepX[k], dy = stepY[k], nx = x + dx, ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= columns || ny >= rows)
                    continue;
                const m = n + dx + dy * columns;
                if (costs[m] <= 0)
                    continue;
                if (dx && dy && (costs[n + dx] <= 0 || costs[n + dy * columns] <= 0))
                    continue;
                if (near[n] || near[m]) {
                    const toGoal = nx === gx && ny === gy;
                    if (fromStart || toGoal ? this.blockedBy(fromStart ? from : point(f32(x + f32(.5)), f32(y + f32(.5))), toGoal ? to : point(f32(nx + f32(.5)), f32(ny + f32(.5)))) : this.wallBetween(n, k))
                        continue;
                }
                const step = f32(f32((dx && dy ? f32(1.4142) : 1) * f32(here + footingCost(costs[m], boots))) / 2);
                if (f32(g + step) < state.scoreAt(m)) {
                    state.set(m, f32(g + step), n);
                    open.add(f32(f32(g + step) + guess(nx, ny)), m);
                }
            }
        }
        ++searchStats.searches;
        searchStats.expanded += expanded;
        if (expanded >= searchLimit) ++searchStats.capped;
        if (state.parentAt(goal) < 0) {
            if (expanded < searchLimit) this.noteDeadEnd(start, goal, to, state);
            return fallback;
        }
        const cellsOnPath: Point[] = [];
        for (let n = goal; n >= 0; n = state.parentAt(n))
            cellsOnPath.push(point(f32(n % this.columns + f32(.5)), f32(Math.floor(f32(n / this.columns)) + f32(.5))));
        cellsOnPath.reverse();
        cellsOnPath[0] = from;
        cellsOnPath[f32(cellsOnPath.length - 1)] = to;
        const costAt = (p: Point): number => footingCost(this.cost(Math.floor(p.x), Math.floor(p.y)), boots), smooth: Point[] = [];
        if (!equal(origin, from))
            smooth.push(origin);
        smooth.push(from);
        let i = 0;
        while (f32(i + 1) < cellsOnPath.length) {
            const ground = costAt(cellsOnPath[i]);
            if (ground <= roadCost && !this.roadGraph.empty()) {
                let end = i, span = 0;
                while (f32(end + 1) < cellsOnPath.length && costAt(cellsOnPath[f32(end + 1)]) <= roadCost) {
                    span = f32(span + distance(cellsOnPath[end], cellsOnPath[f32(end + 1)]));
                    ++end;
                }
                if (end > i) {
                    const route = this.roadGraph.route(cellsOnPath[i], cellsOnPath[end]);
                    let length = 0, valid = !!route.length;
                    for (let k = 1; k < route.length; ++k) {
                        length = f32(length + distance(route[f32(k - 1)], route[k]));
                        if (!this.clear(route[f32(k - 1)], route[k], roadCost, checkTerrainCorners, boots)) {
                            valid = false;
                            break;
                        }
                    }
                    if (valid && length <= f32(f32(span * f32(1.25)) + f32(1.5))) {
                        // A* cell centers only identify where a road is reached. Joining
                        // through that cell center before its projected road point can
                        // overshoot the road and make walkers double back. Connect the
                        // preceding/following ground legs directly when they are clear.
                        if (smooth.length > 1 && route.length > 2) {
                            const previous = smooth[smooth.length - 2];
                            if (this.clear(previous, route[1], Math.max(costAt(previous), roadCost), checkTerrainCorners, boots)) {
                                smooth.pop();
                                route[0] = previous;
                            }
                        }
                        if (end + 1 < cellsOnPath.length && route.length > 2) {
                            const next = cellsOnPath[end + 1], exit = route[route.length - 2];
                            if (this.clear(exit, next, Math.max(costAt(next), roadCost), checkTerrainCorners, boots)) {
                                route.pop();
                                cellsOnPath[end] = exit;
                            }
                        }
                        const keep = new Uint8Array(route.length);
                        keep[0] = keep[f32(keep.length - 1)] = 1;
                        const pending: [
                            number,
                            number
                        ][] = [[0, f32(route.length - 1)]];
                        while (pending.length) {
                            const [first, last] = pending.pop()!;
                            let split = first, error = f32(.02);
                            for (let k = f32(first + 1); k < last; ++k) {
                                const gap = segmentDistance(route[k], route[first], route[last]);
                                if (gap > error) {
                                    error = gap;
                                    split = k;
                                }
                            }
                            if (split === first && last > f32(first + 1) && !this.clear(route[first], route[last], roadCost, checkTerrainCorners, boots))
                                split = Math.floor(f32((f32(first + last)) / 2));
                            if (split !== first) {
                                keep[split] = 1;
                                pending.push([first, split], [split, last]);
                            }
                        }
                        for (let k = 1; k < route.length; ++k)
                            if (keep[k] && !equal(smooth[f32(smooth.length - 1)], route[k]))
                                smooth.push(route[k]);
                        i = end;
                        continue;
                    }
                }
            }
            let best = f32(i + 1);
            for (let j = f32(i + 1); j < cellsOnPath.length && f32(j - i) <= 24; ++j) {
                if (costAt(cellsOnPath[j]) !== ground)
                    break;
                if (this.clear(cellsOnPath[i], cellsOnPath[j], ground, checkTerrainCorners, boots))
                    best = j;
            }
            smooth.push(cellsOnPath[best]);
            i = best;
        }
        // A narrow road is another valid route, not a reason to ignore a much
        // shorter ordinary route. Compare using the existing terrain/road costs.
        const pulled = this.pulled(smooth, checkTerrainCorners, boots);
        return corridor.length && this.travelCost(corridor, boots) <= this.travelCost(pulled, boots) ? fallback : pulled;
    }
}
