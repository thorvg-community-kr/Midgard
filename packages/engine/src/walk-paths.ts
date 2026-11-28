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
    private cellWalls = new Map<number, Footprint[]>();
    regions = new Int32Array();
    private groundRegions?: Int32Array;
    nearObstacle = new Uint8Array();
    blocked = new BigUint64Array();
    labeled = new BigUint64Array();
    cost(x: number, y: number): number { return this.costs[f32(f32(y * this.columns) + x)]; }
    blockedBy(a: Point, b?: Point): boolean {
        if (!this.obstacles.length) return false;
        if (!b) {
            const x = Math.floor(a.x), y = Math.floor(a.y);
            if (x >= 0 && y >= 0 && x < this.columns && y < this.rows)
                return this.cellWalls.get(y * this.columns + x)?.some(wall => footBlockedBy(a, wall)) ?? false;
            return this.obstacles.some(wall => footBlockedBy(a, wall));
        }
        // A walking step touches at most four adjacent tiles. Only nearby building footprints can intercept it.
        const ax = Math.floor(a.x), ay = Math.floor(a.y), bx = Math.floor(b.x), by = Math.floor(b.y);
        if (Math.abs(ax - bx) <= 1 && Math.abs(ay - by) <= 1 &&
            Math.min(ax, bx) >= 0 && Math.min(ay, by) >= 0 && Math.max(ax, bx) < this.columns && Math.max(ay, by) < this.rows) {
            for (let y = Math.min(ay, by); y <= Math.max(ay, by); ++y)
                for (let x = Math.min(ax, bx); x <= Math.max(ax, bx); ++x) {
                    const walls = this.cellWalls.get(y * this.columns + x);
                    if (walls) for (const wall of walls) if (footSegmentBlockedBy(a, b, wall)) return true;
                }
            return false;
        }
        for (const wall of this.obstacles) {
            const radius = wall.half * Math.SQRT2 + Math.hypot(footBounds.halfX, footBounds.halfY);
            if (Math.max(a.x, b.x) < wall.center.x - radius || Math.min(a.x, b.x) > wall.center.x + radius || Math.max(a.y, b.y) < wall.center.y - radius || Math.min(a.y, b.y) > wall.center.y + radius) continue;
            if (footSegmentBlockedBy(a, b, wall)) return true;
        }
        return false;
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
    private ground = { tiles: null as unknown[] | null, low: 0, high: 0, passage: null as unknown, drifts: -1, roads: '' };
    /** True when a rebuild would read exactly what the last one read: most changes to a town move nothing walkable. */
    private unchanged(map: WorldMap, roads: RoadNetwork, sameWalls: boolean): boolean {
        let low = 0x811c9dc5 | 0,
            high = 0x2545f491 | 0;
        const tiles = map.tiles;
        for (let i = 0; i < tiles.length; ++i) {
            const tile = tiles[i], value = tile.terrain | (tile.trees ? 256 : 0) | (tile.quarried ? 512 : 0);
            low = Math.imul(low ^ value, 0x01000193);
            high = Math.imul(high ^ value ^ (low >>> 13), 0x85ebca6b);
        }
        const passage = map.passageCells;
        if (passage) {
            for (const cell of passage.deepSnow) low = Math.imul(low ^ (cell + 1024), 0x01000193);
            high = Math.imul(high ^ passage.basaltCell, 0x85ebca6b);
        }
        let road = '';
        for (const segment of roads.segments()) {
            const r = roads.road(segment.road);
            road += `${segment.road}:${segment.a.x},${segment.a.y},${segment.b.x},${segment.b.y},${r?.built ?? -1},${r?.wear ?? -1},${r?.paved ? 1 : 0};`;
        }
        for (const segment of roads.builtSegments()) road += `${segment.road}:${segment.a.x},${segment.a.y},${segment.b.x},${segment.b.y}|`;
        const last = this.ground,
            same = sameWalls && last.tiles === tiles && last.low === low && last.high === high && last.passage === passage &&
                last.drifts === (passage?.deepSnow.size ?? -1) && last.roads === road;
        this.ground = { tiles, low, high, passage, drifts: passage?.deepSnow.size ?? -1, roads: road };
        return same;
    }
    rebuild(map: WorldMap, roads: RoadNetwork, buildings: readonly Footprint[] = []): void {
        const sameShape = this.columns === map.width() && this.rows === map.height(), sameWalls = sameShape && this.obstacles.length === buildings.length && this.obstacles.every((f, i) => equal(f.center, buildings[i].center) && f.half === buildings[i].half && f.angle === buildings[i].angle);
        if (this.unchanged(map, roads, sameWalls)) return;
        if (!sameWalls) this.obstacles = buildings.map(b => new Footprint({ ...b.center }, b.half, b.angle));
        this.columns = map.width();
        this.rows = map.height();
        this.costs = new Float32Array(f32(this.columns * this.rows)).fill(1);
        this.blocked = new BigUint64Array(Math.floor(f32((f32(this.costs.length + 63)) / 64)));
        const block = (i: number): void => { this.blocked[Math.floor(f32(i / 64))] |= 1n << BigInt(i % 64); };
        const passage = map.passageCells;
        for (let y = 0; y < this.rows; ++y)
            for (let x = 0; x < this.columns; ++x) {
                const tile = map.at(x, y), i = f32(f32(y * this.columns) + x);
                if (passage?.deepSnow.has(i))
                    this.costs[i] = driftCost;
                else if (tile.terrain === Terrain.Lava)
                    this.costs[i] = lavaCost;
                else if (isWater(tile.terrain) || impassable(tile.terrain) || (i === passage?.basaltCell && !tile.quarried)) {
                    this.costs[i] = 0;
                    block(i);
                }
                else if (tile.terrain === Terrain.Rock)
                    this.costs[i] = rockCost;
                else if (tile.trees)
                    this.costs[i] = forestCost;
            }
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
                        // The edge of a laid road cannot cool a neighboring lava cell.
                        if (c === lavaCost || c === driftCost || (cell === passage?.basaltCell && !map.tiles[cell].quarried)) continue;
                        if (distance(point(f32(x + f32(.5)), f32(y + f32(.5))), p) >= roadReach)
                            continue;
                        if (c <= 0)
                            this.blocked[Math.floor(f32(cell / 64))] &= ~(1n << BigInt(cell % 64));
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
                    if (footBlockedBy(point(f32(x + f32(.5)), f32(y + f32(.5))), f)) {
                        this.costs[f32(f32(y * this.columns) + x)] = 0;
                        block(f32(f32(y * this.columns) + x));
                    }
        }
        if (!sameWalls) {
            this.nearObstacle = new Uint8Array(this.costs.length);
            this.cellWalls.clear();
            for (const f of this.obstacles) {
                const reach = f32(f32(f.half * f32(1.415)) + 1), x0 = Math.max(0, Math.floor(f32(f.center.x - reach))), x1 = Math.min(f32(this.columns - 1), Math.floor(f32(f.center.x + reach))), y0 = Math.max(0, Math.floor(f32(f.center.y - reach))), y1 = Math.min(f32(this.rows - 1), Math.floor(f32(f.center.y + reach)));
                for (let y = y0; y <= y1; ++y)
                    for (let x = x0; x <= x1; ++x) {
                        const cell = y * this.columns + x, walls = this.cellWalls.get(cell);
                        this.nearObstacle[cell] = 1;
                        if (walls) walls.push(f);
                        else this.cellWalls.set(cell, [f]);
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
        if (sameShape && this.regions.length === this.costs.length && this.blocked.length === this.labeled.length && this.blocked.every((v, i) => v === this.labeled[i]))
            return;
        this.labeled = this.blocked.slice();
        this.regions = labelRegions(this.costs, this.columns, false);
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
        const steps = Math.max(1, Math.trunc(f32(distance(a, b) / f32(.25))));
        for (let i = 0; i <= steps; ++i) {
            const p = lerp(a, b, f32(i / steps)), x = Math.floor(p.x), y = Math.floor(p.y);
            if (x < 0 || y < 0 || x >= this.columns || y >= this.rows) return false;
            const cost = footingCost(this.groundCost(x, y), boots);
            if (cost <= 0 || cost > f32(limit + f32(1e-4))) return false;
        }
        return !checkTerrainCorners || this.crossesOnlyWalkableTiles(a, b, limit, boots);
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
        const state = search;
        state.begin(f32(this.columns * this.rows));
        const open = state.open;
        const guess = (x: number, y: number): number => { const dx = Math.abs(f32(x - gx)), dy = Math.abs(f32(y - gy)); return f32((f32(Math.max(dx, dy) + f32((f32(f32(1.4142) - 1)) * Math.min(dx, dy)))) * pavedCost); };
        state.set(start, 0, -1);
        open.push([guess(sx, sy), start]);
        let expanded = 0;
        while (!open.empty() && expanded < searchLimit) {
            const [f, n] = open.pop();
            if (n === goal)
                break;
            const x = n % this.columns, y = Math.floor(f32(n / this.columns)), g = state.scoreAt(n);
            if (f32(f - guess(x, y)) > f32(g + f32(1e-3)))
                continue;
            ++expanded;
            for (let dy = -1; dy <= 1; ++dy)
                for (let dx = -1; dx <= 1; ++dx) {
                    if (!dx && !dy)
                        continue;
                    const nx = f32(x + dx), ny = f32(y + dy);
                    if (nx < 0 || ny < 0 || nx >= this.columns || ny >= this.rows || this.cost(nx, ny) <= 0)
                        continue;
                    if (dx && dy && (this.cost(f32(x + dx), y) <= 0 || this.cost(x, f32(y + dy)) <= 0))
                        continue;
                    const m = index(nx, ny), a = x === sx && y === sy ? from : point(f32(x + f32(.5)), f32(y + f32(.5))), b = nx === gx && ny === gy ? to : point(f32(nx + f32(.5)), f32(ny + f32(.5)));
                    if ((this.nearObstacle[n] || this.nearObstacle[m]) && this.blockedBy(a, b))
                        continue;
                    const step = f32(f32((dx && dy ? f32(1.4142) : 1) * f32(footingCost(this.costs[n], boots) + footingCost(this.costs[m], boots))) / 2);
                    if (f32(g + step) < state.scoreAt(m)) {
                        state.set(m, f32(g + step), n);
                        open.push([f32(f32(g + step) + guess(nx, ny)), m]);
                    }
                }
        }
        if (state.parentAt(goal) < 0)
            return fallback;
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
        return corridor.length && this.travelCost(corridor, boots) <= this.travelCost(smooth, boots) ? fallback : smooth;
    }
}
