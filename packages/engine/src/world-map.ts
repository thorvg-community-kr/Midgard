import { landRenewal, type PurifiedRegion } from './purified-land';
import { add, sub, scale, point, length, distance, normalized, rotated, lerp, segmentDistance, cubic, type Point } from './geometry';
import { clamp, f32 as toFloat32, hash01, lround, remainder, u32 } from './numeric';
import { DungeonKind, Giant, Layer, Region, Terrain, Volcano, World, unsafeGround, isStone, isWater, lavaFloor, lavaLevel, makeTile, springSaturation, springWaterLevel, volcanicCrest, volcanoFoot, type Dungeon, type River, type Sight, type Tile, type TileCoord } from './world-types';
import { boneRelief, fireSeam, iceShelf, landShift } from './first-land';
import { placeDungeons } from './dungeon-sites';
import { copyNative } from './native-copy';
// Keep this intrinsic local in the generation loops, including in development module builds.
const f32 = toFloat32;
const smooth = (t: number): number => f32(f32(t * t) * (f32(3 - f32(2 * t))));
interface NoiseLattice {
    x: number;
    y: number;
    a: number;
    b: number;
    c: number;
    d: number;
}
const maxNoiseLattices = 256;
// Nearby generation samples reuse a lattice cell. Keep only the most recent
// cell per noise seed, and release the bounded cache when generation ends.
let generationNoiseLattices: Map<number, NoiseLattice> | undefined;
function valueNoise(seed: number, x: number, y: number): number {
    const ix = Math.floor(x), iy = Math.floor(y), fx = smooth(f32(x - ix)), fy = smooth(f32(y - iy));
    let a: number, b: number, c: number, d: number;
    const cache = generationNoiseLattices;
    if (cache) {
        let cell = cache.get(seed);
        if (!cell) {
            if (cache.size >= maxNoiseLattices) cache.clear();
            cell = { x: NaN, y: NaN, a: 0, b: 0, c: 0, d: 0 };
            cache.set(seed, cell);
        }
        if (cell.x !== ix || cell.y !== iy) {
            cell.x = ix;
            cell.y = iy;
            cell.a = hash01(seed, ix, iy);
            cell.b = hash01(seed, ix + 1, iy);
            cell.c = hash01(seed, ix, iy + 1);
            cell.d = hash01(seed, ix + 1, iy + 1);
        }
        a = cell.a;
        b = cell.b;
        c = cell.c;
        d = cell.d;
    } else {
        a = hash01(seed, ix, iy);
        b = hash01(seed, ix + 1, iy);
        c = hash01(seed, ix, iy + 1);
        d = hash01(seed, ix + 1, iy + 1);
    }
    return interpolateNoise(a, b, c, d, fx, fy);
}
function interpolateNoise(a: number, b: number, c: number, d: number, fx: number, fy: number): number {
    const lower = f32(a + f32(f32(b - a) * fx)), upper = f32(c + f32(f32(d - c) * fx));
    return f32(lower + f32(f32(upper - lower) * fy));
}
/** The generator's noise: `octaves` layers of value noise, each 2.03 times finer and half as strong (four by default). */
export function fractalNoise(seed: number, x: number, y: number, octaves = 4): number {
    let sum = 0, amplitude = f32(.5), total = 0;
    for (let octave = 0; octave < octaves; octave++) {
        sum = f32(sum + f32(valueNoise(u32(seed + f32(octave * 101)), x, y) * amplitude));
        total = f32(total + amplitude);
        x = f32(x * f32(2.03));
        y = f32(y * f32(2.03));
        amplitude = f32(amplitude * f32(.5));
    }
    return f32(sum / total);
}
/** A horizontal slice of the same noise field. Only horizontal interpolation varies along the slice. */
export function noiseLine(seed: number, y: number): (x: number) => number {
    // The valley uses the middle of each line most often. Cap the table independently of the map size.
    const extent = 16;
    let span = extent, row = y;
    const octaves = Array.from({ length: 4 }, (_, octave) => {
        const first = Math.floor(-span), last = Math.floor(span) + 1, iy = Math.floor(row);
        const fy = smooth(f32(row - iy)), corners = new Float32Array((last - first + 1) * 2);
        const salt = u32(seed + octave * 101);
        for (let ix = first; ix <= last; ix++) {
            const i = (ix - first) * 2;
            corners[i] = hash01(salt, ix, iy);
            corners[i + 1] = hash01(salt, ix, iy + 1);
        }
        span = f32(span * f32(2.03));
        row = f32(row * f32(2.03));
        return { first, fy, corners };
    });
    return (x) => {
        if (!(Math.abs(x) <= extent)) return fractalNoise(seed, x, y);
        let sum = 0, amplitude = 0.5;
        for (const { first, fy, corners } of octaves) {
            const ix = Math.floor(x), i = (ix - first) * 2;
            const value = interpolateNoise(corners[i], corners[i + 2], corners[i + 1], corners[i + 3], smooth(f32(x - ix)), fy);
            sum = f32(sum + f32(value * amplitude));
            x = f32(x * f32(2.03));
            amplitude *= 0.5;
        }
        return f32(sum / 0.9375); // Sum of the four octave weights.
    };
}
const screenOf = (p: Point, width: number, height: number): Point => { const u = f32(p.x / width), v = f32(p.y / height); return point(f32(u - v), f32(f32(u + v) - 1)); };
const mapOf = (s: Point, width: number, height: number): Point => point(f32(f32(width * (f32(f32(s.x + s.y) + 1))) / 2), f32(f32(height * (f32(f32(s.y - s.x) + 1))) / 2));
const tileSpan = (width: number, height: number): number => f32(f32(2.8284271) / (f32(width + height)));
const fromLogo = (p: Point): Point => point(f32((f32(p.x - f32(86.16))) * f32(.0043)), f32(f32(f32((f32(p.y - f32(92.5))) * f32(.0043)) * f32(1.7)) + f32(.1455)));
const springLogo = point(72, 24), fireLogo = point(89, 142), ymirShoreLogo = point(140, f32(52.9));
const spines = [[point(96, 71), point(80, 86), point(58, 101)], [point(130, 110), point(89, 142), point(70, 172)]];
const spinePoints = spines.map((spine) => spine.map(fromLogo));
const centreLogos = [point(110, 20), point(95, 80), point(88, 152)];
function coastlineEdges(points: Point[]) {
    return points.map((b, index) => {
        const a = points[(index + points.length - 1) % points.length];
        // Leave room for float rounding in closestOnSegment's interpolation of these unit-scale coordinates.
        const pad = 1e-6;
        return { a, b, left: Math.min(a.x, b.x) - pad, right: Math.max(a.x, b.x) + pad,
            top: Math.min(a.y, b.y) - pad, bottom: Math.max(a.y, b.y) + pad };
    });
}
const bolt = (() => {
    const outline: Point[] = [], bay: Point[] = [];
    const curve = (out: Point[], p0: Point, p1: Point, p2: Point, p3: Point): void => { for (let i = 0; i <= 8; i++)
        out.push(fromLogo(cubic(p0, p1, p2, p3, f32(i / 8)))); };
    const tip = point(f32(164.743), f32(10.156)), bend1 = point(f32(144.373), f32(37.052)), bend2 = point(f32(112.597), f32(52.868)), end = point(f32(78.863), f32(52.909));
    curve(outline, tip, bend1, bend2, end);
    for (const p of [point(f32(160.583), f32(52.909)), point(f32(122.846), f32(105.667)), point(f32(146.915), f32(105.667)), point(f32(67.481), f32(184.849))])
        outline.push(fromLogo(p));
    curve(outline, point(f32(67.481), f32(146.468)), point(f32(67.481), f32(123.935)), point(f32(85.748), f32(105.668)), point(f32(108.281), f32(105.667)));
    for (const p of [point(f32(39.202), f32(105.667)), point(f32(69.953), f32(52.91)), point(0, f32(52.91)), point(f32(34.3), f32(.151)), point(f32(172.32), f32(.151))])
        outline.push(fromLogo(p));
    curve(bay, tip, bend1, bend2, end);
    for (const p of [point(f32(160.583), f32(52.909)), point(210, f32(52.909)), point(210, f32(10.156))])
        bay.push(fromLogo(p));
    return { outline: coastlineEdges(outline), bay: coastlineEdges(bay) };
})();
// Working chart coordinates follow the same fixed spring, volcano and founding inlet as the named regions.
const firstCoast = (() => {
    const tip = point(164.743, 10.156), outline = [fromLogo(tip)];
    let last = tip;
    const curve = (ax: number, ay: number, bx: number, by: number, x: number, y: number, steps = 5) => {
        const a = point(ax, ay), b = point(bx, by), end = point(x, y);
        for (let i = 1; i <= steps; i++) outline.push(fromLogo(cubic(last, a, b, end, i / steps)));
        last = end;
    };
    // The inlet below the brow, then the eastern shoulder and two knuckles of the fire coast.
    curve(144.373, 37.052, 112.597, 52.868, 78.863, 52.909, 8);
    curve(102, 53, 141, 53, 160.583, 52.909);
    curve(165, 66, 149, 78, 133, 86);
    curve(148, 83, 166, 72, 172, 82);
    curve(176, 93, 146, 98, 133, 108);
    curve(144, 115, 163, 101, 163, 113);
    curve(165, 124, 132, 135, 116, 140);
    curve(133, 149, 141, 162, 127, 175);
    curve(118, 177, 107, 159, 94, 155);
    curve(89, 173, 79, 191, 63, 185);
    // Magma breaks through the heel. The western ribs end in capes separated by long tidal cuts.
    curve(53, 167, 62, 153, 45, 145);
    curve(24, 136, 12, 132, 21, 121);
    curve(38, 121, 52, 137, 67, 114);
    curve(51, 120, 13, 117, 4, 105);
    curve(8, 98, 37, 112, 54, 92);
    curve(36, 98, 3, 93, -8, 79);
    curve(1, 72, 31, 86, 52, 69);
    curve(27, 73, 0, 67, -10, 55);
    // The frozen head is a wide, tilted shelf. Three uneven bays break its crown.
    curve(-12, 47, 7, 44, 13, 38);
    curve(-6, 32, -13, 17, -1, 8);
    curve(8, 1, 26, 5, 40, -7);
    curve(51, -18, 63, -16, 73, -8);
    curve(89, -13, 98, -15, 110, -5);
    curve(131, -10, 151, -1, tip.x, tip.y);
    return coastlineEdges(outline);
})();
function signedDistance(p: Point, edges: ReturnType<typeof coastlineEdges>): number {
    let nearest = 3.4028234663852886e38, inside = false;
    for (const { a, b, left, right, top, bottom } of edges) {
        if (p.x + nearest >= left && p.x - nearest <= right && p.y + nearest >= top && p.y - nearest <= bottom)
            nearest = Math.min(nearest, segmentDistance(p, a, b));
        if ((a.y > p.y) !== (b.y > p.y) && p.x < f32(a.x + f32(f32((f32(p.y - a.y)) / (f32(b.y - a.y))) * (f32(b.x - a.x)))))
            inside = !inside;
    }
    return inside ? nearest : -nearest;
}
/**
 * The tarn behind the old anchorage, in tiles: half its breadth across the shore, and how far it reaches toward the
 * shore and away from it along the diagonal behind the anchorage.
 */
export const mereShape = (width: number, height: number): { wide: number; front: number; back: number } => ({
    wide: 6,
    front: f32(5.5),
    back: clamp(f32((f32(width + height)) * f32(.037)), f32(8.5), 13),
});
const clearingRadius = (width: number, height: number): number => clamp(f32((f32(width + height)) * f32(.055)), 11, 15);
const northBorder = fromLogo(point(0, 36)).y, southBorder = fromLogo(point(0, f32(105.7))).y;
const borderRange = 0.071; // The two centred noise bands span at most 0.04 + 0.03, with room for float rounding.
function border(seed: number, u: number, north: boolean): number {
    const salt = u32(seed + (north ? 710 : 720)), line = north ? northBorder : southBorder;
    const sway = f32((f32(fractalNoise(salt, f32(f32(u * f32(2.5)) + 20), north ? 3 : 9) - f32(.5))) * f32(.08));
    return f32(f32(line + sway) + f32((f32(fractalNoise(u32(salt + 5), f32(f32(u * 14) + 3), north ? 3 : 9) - f32(.5))) * f32(.06)));
}
const depthOf = (seed: number, s: Point): {
    north: number;
    south: number;
} => ({ north: f32(border(seed, s.x, true) - s.y), south: f32(s.y - border(seed, s.x, false)) });
const seam = (depth: number): number => smooth(clamp(f32(f32(depth / f32(.04)) + f32(.5)), 0, 1));
const within = (gap: number, radius: number, soft: number): number => smooth(clamp(f32((f32(f32(radius + soft) - gap)) / soft), 0, 1));
function landMask(seed: number, x: number, y: number, width: number, height: number, formation: number): number {
    const s = screenOf(point(x, y), width, height);
    const bent = point(f32(f32(f32(s.x + f32((f32(fractalNoise(u32(seed + 310), f32(f32(s.x * 3) + 10), f32(f32(s.y * 3) + 10)) - f32(.5))) * f32(.08))) + f32((f32(fractalNoise(u32(seed + 312), f32(f32(s.x * 7) + 3), f32(f32(s.y * 7) + 3)) - f32(.5))) * f32(.04))) + f32((f32(fractalNoise(u32(seed + 314), f32(f32(s.x * 14) + 7), f32(f32(s.y * 14) + 7)) - f32(.5))) * f32(.035))), f32(f32(f32(s.y + f32((f32(fractalNoise(u32(seed + 311), f32(f32(s.x * 3) + 40), f32(f32(s.y * 3) + 40)) - f32(.5))) * f32(.08))) + f32((f32(fractalNoise(u32(seed + 313), f32(f32(s.x * 7) + 9), f32(f32(s.y * 7) + 9)) - f32(.5))) * f32(.04))) + f32((f32(fractalNoise(u32(seed + 315), f32(f32(s.x * 14) + 2), f32(f32(s.y * 14) + 2)) - f32(.5))) * f32(.035))));
    const spread = f32(f32(.075) + f32((f32(fractalNoise(u32(seed + 300), f32(f32(s.x * f32(2.5)) + 5), f32(f32(s.y * f32(2.5)) + 5)) - f32(.5))) * f32(.06)));
    // The founders keep a sheltered inlet with dry exits as the outer continent rises around them.
    const inlet = formation < 1 ? signedDistance(bent, bolt.outline) + spread : 0;
    const coast = formation > 0 ? signedDistance(bent, firstCoast) + spread * .64 : 0;
    const body = f32(inlet + formation * (coast - inlet)), open = -signedDistance(lerp(s, bent, f32(.3)), bolt.bay);
    const edge = f32((f32(f32(body + open) - f32(Math.sqrt(f32(f32((f32(body - open)) * (f32(body - open))) + f32(.0004)))))) / 2);
    let value = f32(f32(f32(edge * 5) + f32((f32(fractalNoise(u32(seed + 320), f32(x * f32(.06)), f32(y * f32(.06))) - f32(.5))) * f32(.5))) + f32((f32(fractalNoise(u32(seed + 321), f32(x * f32(.15)), f32(y * f32(.15))) - f32(.5))) * f32(.2)));
    value = f32(value + f32(f32(Math.max(0, f32(fractalNoise(u32(seed + 330), f32(x * f32(.13)), f32(y * f32(.13))) - f32(.68))) * 9) * within(-edge, f32(.045), f32(.04))));
    const fjord = f32(Math.max(0, f32(f32(1 - Math.abs(f32(f32(2 * fractalNoise(u32(seed + 331), f32(f32(s.x * 9) + 4), f32(f32(s.y * 9) + 4))) - 1))) - f32(.86))) * 7);
    const northShore = f32(smooth(clamp(f32(f32((f32(fromLogo(point(0, 30)).y - s.y)) * 12) + f32(.5)), 0, 1)) * smooth(clamp(f32(f32((f32(fromLogo(point(145, 0)).x - s.x)) * 12) + f32(.5)), 0, 1)));
    value = f32(value - f32(f32(f32(fjord * 3) * northShore) * within(edge, f32(.03), f32(.05))));
    const rim = f32(Math.min(x, y, f32(width - x), f32(height - y)) / (f32(width * f32(.1))));
    if (rim < 1)
        value = f32(value - f32((f32(1 - rim)) * f32(1.6)));
    if (rim < f32(.25))
        value = Math.min(value, f32((f32(rim - f32(.25))) * 8));
    return value;
}
function ridged(seed: number, x: number, y: number): number {
    const ridge = f32(1 - Math.abs(f32(f32(2 * fractalNoise(u32(seed + 500), f32(x * f32(.032)), f32(y * f32(.032)))) - 1))), range = fractalNoise(u32(seed + 510), f32(f32(x * f32(.022)) + 7), f32(y * f32(.022)));
    return f32(f32(ridge - f32(.86)) + f32((f32(range - f32(.5))) * f32(.35)));
}
function elivagar(seed: number, width: number, height: number): River {
    const river: River = { path: [], width: [] };
    for (const side of [-1, 1]) {
        if (river.path.length) {
            river.path.push({ ...river.path[f32(river.path.length - 1)] });
            river.width.push(0);
        }
        const a = fromLogo(add(springLogo, point(f32(side * 3), 0))), b = fromLogo(side < 0 ? point(50, 30) : point(100, 20)), c = fromLogo(side < 0 ? point(24, 37) : point(136, 13)), d = fromLogo(side < 0 ? point(-60, 44) : point(235, 2));
        const own = u32(seed + (side < 0 ? 900 : 950));
        let last = point(-1e9, -1e9);
        for (let step = 0; step <= 4000; step++) {
            const t = f32(step / 4000), r = f32(1 - t), at = cubic(a, b, c, d, t);
            const along = normalized(add(add(scale(sub(b, a), f32(f32(3 * r) * r)), scale(sub(c, b), f32(f32(6 * r) * t))), scale(sub(d, c), f32(f32(3 * t) * t))));
            const swing = f32(f32((f32(fractalNoise(own, f32(t * 7), 0) - f32(.5))) * f32(.07)) * Math.min(1, f32(t * 6))), p = mapOf(add(at, scale(point(-along.y, along.x), swing)), width, height);
            if (p.x < 0 || p.y < 0 || p.x > width || p.y > height || distance(p, last) < f32(.4))
                continue;
            last = p;
            river.path.push(p);
            river.width.push(f32(f32(.9) + f32(valueNoise(u32(own + 1), f32(t * 30), 3) * f32(1.3))));
        }
    }
    return river;
}
function clearing(map: WorldMap, cx: number, cy: number, radius: number): boolean {
    for (let y = f32(cy - radius); y <= f32(cy + radius); y++)
        for (let x = f32(cx - radius); x <= f32(cx + radius); x++) {
            if (!map.inside(x, y))
                return false;
            const terrain = map.at(x, y).terrain;
            if (isWater(terrain) || isStone(terrain) || unsafeGround(terrain))
                return false;
        }
    return true;
}
export function lavaBearing(seed: number, k: number): number { return f32(f32(f32(.785) + f32((f32(k - 1)) * f32(.5))) + f32((f32(hash01(seed, k, 12, 781) - f32(.5))) * f32(.2))); }
export function wildTrees(map: WorldMap, x: number, y: number): number {
    const pick = hash01(map.seed(), x, y, 11), moisture = map.value(Layer.Moisture, point(f32(x + f32(.5)), f32(y + f32(.5))));
    switch (map.at(x, y).terrain) {
        case Terrain.Forest: return f32(1 + Math.trunc(f32(pick * 3)));
        case Terrain.Frost: return moisture > f32(.6) ? f32(1 + Math.trunc(f32(pick * 3))) : Number(moisture > f32(.4) && pick < f32(.16));
        case Terrain.Ash: return moisture > f32(.2) && pick < f32(.2) ? f32(1 + Number(pick < f32(.06))) : 0;
        default: return 0;
    }
}
export function treePosition(map: WorldMap, x: number, y: number, index: number): Point { return point(f32(f32(x + f32(.2)) + f32(hash01(map.seed(), x, y, 30 + index) * f32(.6))), f32(f32(y + f32(.2)) + f32(hash01(map.seed(), x, y, 40 + index) * f32(.6)))); }
export const worldName = (world: World): string => ['Asgard', 'Vanaheim', 'Alfheim', 'Jotunheim', 'Svartalfheim', 'Niflheim', 'Muspelheim', 'Helheim'][world] || '';
let lastGenerated: { key: string; map: WorldMap } | undefined;
interface MapGeneration {
    steps: Generator<void, WorldMap>;
    lattices: Map<number, NoiseLattice>;
    readers: number;
    failure?: { reason: unknown };
}
const preparing = new Map<string, MapGeneration>();
function advanceGeneration(work: MapGeneration, deadline?: number): IteratorResult<void, WorldMap> {
    const previous = generationNoiseLattices;
    generationNoiseLattices = work.lattices;
    try {
        let step = work.steps.next();
        while (!step.done && (deadline === undefined || performance.now() < deadline)) step = work.steps.next();
        return step;
    } catch (reason) {
        work.failure = { reason };
        throw reason;
    } finally {
        generationNoiseLattices = previous;
    }
}
const untouchedLand: readonly PurifiedRegion[] = [];
const noDrifts: ReadonlySet<number> = new Set();
// Faction views share terrain tiles, including changes to individual boulders.
const miningChanges = new WeakMap<Tile[], { revision: number; rows: number[] }>();
const noMiningRows: readonly number[] = [];
export class WorldMap {
    static readonly resolution = 2;
    columns = 0;
    rows = 0;
    mapSeed = 0;
    /** Rebuilt from sealed dungeons when a town is loaded. */
    restoredSoil?: readonly PurifiedRegion[];
    get purifiedLand(): readonly PurifiedRegion[] { return this.restoredSoil ?? untouchedLand; }
    origin: TileCoord = { x: 0, y: 0 };
    tiles: Tile[] = [];
    /** Counts changes to single trees and rocks; `miningRowRevision[row]` is the last one in each drawing row. */
    get miningRevision(): number { return miningChanges.get(this.tiles)?.revision ?? 0; }
    get miningRowRevision(): readonly number[] { return miningChanges.get(this.tiles)?.rows ?? noMiningRows; }
    /** A pick breaks away part of a boulder without changing the footing beneath it. */
    setMiningStage(cell: number, stage: number): void {
        const tile = this.tiles[cell];
        if ((tile.miningStage ?? 0) === stage) return;
        if (stage) tile.miningStage = stage;
        else delete tile.miningStage;
        this.sceneryChanged(cell);
    }
    /** The trees or the rock of one cell changed: only its drawing row needs redrawing. */
    sceneryChanged(cell: number): void {
        const row = cell % this.columns + Math.floor(cell / this.columns);
        let changes = miningChanges.get(this.tiles);
        if (!changes) miningChanges.set(this.tiles, (changes = { revision: 0, rows: [] }));
        changes.rows[row] = ++changes.revision;
    }
    layers: Float32Array[] = [];
    stream: River = { path: [], width: [] };
    seen: Sight[] = [];
    sites: Dungeon[] = [];
    ymir: Giant | null = null;
    fire: Volcano | null = null;
    /** Special footing on the current gate floor, reconstructed from its plan on load. */
    passageCells?: { deepSnow: Set<number>; basaltCell: number };
    get deepSnow(): ReadonlySet<number> { return this.passageCells?.deepSnow ?? noDrifts; }
    get basaltCell(): number { return this.passageCells?.basaltCell ?? -1; }
    laidOut = true;
    width(): number { return this.columns; }
    height(): number { return this.rows; }
    seed(): number { return this.mapSeed; }
    inside(x: number | Point, y?: number): boolean { if (typeof x !== 'number')
        return this.inside(x.x, x.y); return x >= 0 && y !== undefined && y >= 0 && x < this.columns && y < this.rows; }
    at(x: number, y: number): Tile { return this.tiles[f32(f32(y * this.columns) + x)]; }
    cell(p: Point): Tile | null { const x = Math.floor(p.x), y = Math.floor(p.y); return this.inside(x, y) ? this.at(x, y) : null; }
    start(): TileCoord { return this.origin; }
    camp(): Point { return point(f32(this.origin.x + f32(.5)), f32(this.origin.y + f32(.5))); }
    sights(): Sight[] { return this.seen; }
    dungeons(): Dungeon[] { return this.sites; }
    river(): River { return this.stream; }
    giant(): Giant | null { return this.ymir; }
    /** The deep tarn behind the old anchorage: its middle, and its half breadth across and along the diagonal, in tiles. */
    mere(): { center: Point; across: number; along: number } | null {
        if (!this.ymir) return null;
        const { wide, front, back } = mereShape(this.columns, this.rows), heart = this.ymir.center(), shift = f32(f32(f32(back - front) / 2) * f32(.7071));
        return { center: point(f32(heart.x - shift), f32(heart.y - shift)), across: wide, along: f32(f32(back + front) / 2) };
    }
    volcano(): Volcano | null { return this.fire; }
    hasRegions(): boolean { return this.laidOut; }
    layer(layer: Layer): Float32Array { return this.layers[layer]; }
    sample(layer: Layer, i: number, j: number): number { const stride = f32(f32(this.columns * 2) + 1); if (i < 0 || j < 0 || i >= stride || j > f32(this.rows * 2))
        return layer === Layer.Land ? -1 : 0; return this.layers[layer][f32(f32(j * stride) + i)]; }
    value(layer: Layer, p: Point): number {
        const u = f32(p.x * 2), v = f32(p.y * 2), i = Math.floor(u), j = Math.floor(v), fx = f32(u - i), fy = f32(v - j);
        const a = this.sample(layer, i, j), b = this.sample(layer, f32(i + 1), j), c = this.sample(layer, i, f32(j + 1)), d = this.sample(layer, f32(i + 1), f32(j + 1));
        return f32(f32((f32(a + f32((f32(b - a)) * fx))) * (f32(1 - fy))) + f32((f32(c + f32((f32(d - c)) * fx))) * fy));
    }
    springWaterAt(p: Point): boolean {
        const moisture = this.value(Layer.Moisture, p);
        return moisture > springSaturation && springWaterLevel(this.value(Layer.Land, p), this.value(Layer.Elevation, p), moisture) > 0;
    }
    terrainAt(p: Point): Terrain {
        if (this.ymir?.covers(p) || this.fire?.covers(p))
            return Terrain.Mountain;
        const land = this.value(Layer.Land, p);
        if (land < 0)
            return Terrain.Sea;
        for (let i = 1; i < this.stream.path.length; i++)
            if (this.stream.width[f32(i - 1)] > 0 && this.stream.width[i] > 0 && Math.abs(f32(this.stream.path[i].x - p.x)) < 2 && segmentDistance(p, this.stream.path[f32(i - 1)], this.stream.path[i]) < f32(this.stream.width[i] / 2))
                return Terrain.Water;
        const elevation = this.value(Layer.Elevation, p), moisture = this.value(Layer.Moisture, p), heat = this.value(Layer.Heat, p);
        if (land < f32(.05) && this.value(Layer.Beach, p) > f32(.45))
            return Terrain.Sand;
        if (elevation < f32(.3) && land > f32(.12))
            return heat < f32(.2) ? Terrain.Ice : Terrain.Water;
        const ridge = this.value(Layer.Ridge, p);
        if (volcanicCrest(land, heat, ridge))
            return Terrain.Mountain;
        if (lavaLevel(land, heat, ridge) > 0)
            return Terrain.Lava;
        if (land > f32(.1) && ridge > 0)
            return Terrain.Mountain;
        if (heat < f32(.2) && elevation > f32(.55))
            return Terrain.Ice;
        if (elevation > f32(.7))
            return Terrain.Rock;
        if (heat > f32(.62) && moisture < f32(.5))
            return this.purifiedLand.length && landRenewal(this.purifiedLand,p.x,p.y)>.22 ? Terrain.Meadow : Terrain.Ash;
        if (heat < f32(.25))
            return this.purifiedLand.length && landRenewal(this.purifiedLand,p.x,p.y)>.22 ? Terrain.Meadow : Terrain.Frost;
        if (moisture > f32(.54))
            return Terrain.Forest;
        return moisture < f32(.38) ? Terrain.Meadow : Terrain.Grass;
    }
    regionAt(p: Point): Region {
        if (!this.columns || !this.rows) return Region.Middle;
        const s = screenOf(p, this.columns, this.rows);
        // The regional field is continuous near each border. Away from both noise bands the region is certain.
        if (Math.abs(s.x) <= 1) {
            if (s.y < northBorder - borderRange) return Region.North;
            if (s.y > southBorder + borderRange) return Region.South;
            if (s.y > northBorder + borderRange && s.y < southBorder - borderRange) return Region.Middle;
        }
        const depth = depthOf(this.mapSeed, s);
        return depth.north > 0 ? Region.North : depth.south > 0 ? Region.South : Region.Middle;
    }

    regionCenter(region: Region): Point { return mapOf(fromLogo(centreLogos[region]), this.columns, this.rows); }
    hvergelmir(): Point { return mapOf(fromLogo(springLogo), this.columns, this.rows); }
    fireMountain(): Point { return mapOf(fromLogo(fireLogo), this.columns, this.rows); }
    nameLabel(): Point | null {
        if (!this.laidOut || !this.columns || !this.rows)
            return null;
        const anchor = this.regionCenter(Region.Middle), cx = Math.floor(anchor.x), cy = Math.floor(anchor.y);
        let best: Point | null = null, nearest = f32(10.75);
        for (let y = f32(cy - 10); y <= f32(cy + 10); y++)
            for (let x = f32(cx - 10); x <= f32(cx + 10); x++) {
                if (!this.inside(x, y) || this.at(x, y).terrain === Terrain.Sea)
                    continue;
                const center = point(f32(x + f32(.5)), f32(y + f32(.5))), gap = distance(center, anchor);
                if (gap < nearest) {
                    nearest = gap;
                    best = center;
                }
            }
        return best;
    }
    onEasternCoast(p: Point, reach = 10): boolean {
        const tile = this.cell(p);
        if (!tile || isWater(tile.terrain) || unsafeGround(tile.terrain) || f32(f32(p.x / this.columns) - f32(p.y / this.rows)) < f32(.12))
            return false;
        for (let step = 1; step <= reach; step++) {
            const shore = this.cell(add(p, point(step, f32(f32(-step * this.rows) / this.columns))));
            if (shore?.terrain === Terrain.Sea)
                return true;
        }
        return false;
    }
    destination(site: Dungeon): World {
        const region = this.regionAt(point(f32(site.origin.x + 1), f32(site.origin.y + 1)));
        switch (site.kind) {
            case DungeonKind.Cave: return region === Region.South ? World.Svartalfheim : World.Jotunheim;
            case DungeonKind.Crypt: return World.Helheim;
            case DungeonKind.Portal: return region === Region.North ? World.Niflheim : hash01(this.mapSeed, site.origin.x, site.origin.y, 97) < f32(.5) ? World.Alfheim : World.Vanaheim;
            case DungeonKind.Ruin: return region === Region.South ? World.Muspelheim : World.Asgard;
            case DungeonKind.GiantHall: return World.Jotunheim;
        }
        return World.Jotunheim;
    }
    reveal(cx: number, cy: number, radius: number): boolean {
        const sight = { center: point(cx, cy), radius };
        let added = this.rememberSight(sight);
        if (this.fire?.inSight(sight))
            for (const slope of this.fire.sights()) if (this.rememberSight(slope)) added = true;
        return added;
    }
    private rememberSight(sight: Sight): boolean {
        const { center, radius } = sight, { x: cx, y: cy } = center;
        if (this.revealedWithin(center, radius)) return false;
        this.seen.push(sight);
        for (let y = f32(Math.trunc(f32(cy - radius)) - 1); y <= f32(Math.trunc(f32(cy + radius)) + 1); y++)
            for (let x = f32(Math.trunc(f32(cx - radius)) - 1); x <= f32(Math.trunc(f32(cx + radius)) + 1); x++)
                if (this.inside(x, y) && f32(Math.hypot(f32(f32(x + f32(.5)) - cx), f32(f32(y + f32(.5)) - cy))) <= radius)
                    this.at(x, y).revealed = true;
        return true;
    }
    revealStart(): void { this.reveal(this.camp().x, this.camp().y, 7); }
    revealedWithin(p: Point, margin: number): boolean { return this.seen.some(s => f32(distance(s.center, p) + margin) <= s.radius); }
    revealed(p: Point): boolean { return this.seen.some(s => distance(s.center, p) <= s.radius); }
    discover(): number[] { const found: number[] = []; for (let i = 0; i < this.sites.length; i++) {
        const site = this.sites[i];
        if (site.discovered || site.retired)
            continue;
        for (let dy = 0; dy < 2 && !site.discovered; dy++)
            for (let dx = 0; dx < 2; dx++)
                if (this.at(f32(site.origin.x + dx), f32(site.origin.y + dy)).revealed) {
                    site.discovered = true;
                    break;
                }
        if (site.discovered)
            found.push(i);
    } return found; }
    static generate(seed: number, width = 176, height = 176, spread = false): WorldMap {
        const key = `${seed}/${width}/${height}/${spread}`;
        if (lastGenerated?.key !== key) {
            // An immediate start can finish the very same rows the title was preparing.
            const work = preparing.get(key) ?? WorldMap.generation(seed, width, height, spread);
            preparing.delete(key);
            const step = advanceGeneration(work);
            if (!step.done) throw new Error('World generation did not finish.');
            lastGenerated = { key, map: step.value };
        }
        return copyNative(lastGenerated.map);
    }
    private static generation(seed: number, width: number, height: number, spread: boolean): MapGeneration {
        return { steps: WorldMap.generateMap(seed, width, height, spread), lattices: new Map(), readers: 0 };
    }
    /** Warm the generation cache between frames. Multiple callers share the work until the last one leaves. */
    static async prepare(seed: number, width = 176, height = 176, spread = false, cancelled?: () => boolean): Promise<void> {
        const key = `${seed}/${width}/${height}/${spread}`;
        if (lastGenerated?.key === key) return;
        const work = preparing.get(key) ?? WorldMap.generation(seed, width, height, spread);
        preparing.set(key, work);
        ++work.readers;
        try {
            while (preparing.get(key) === work && !cancelled?.()) {
                const step = advanceGeneration(work, performance.now() + 8);
                if (step.done) {
                    lastGenerated = { key, map: step.value };
                    preparing.delete(key);
                    return;
                }
                await new Promise<void>((resolve) => setTimeout(resolve, 0));
            }
            if (work.failure) throw work.failure.reason;
        } finally {
            --work.readers;
            if ((!work.readers || work.failure) && preparing.get(key) === work) preparing.delete(key);
        }
    }
    private static *generateMap(seed: number, width: number, height: number, spread: boolean): Generator<void, WorldMap> {
        const map = new WorldMap();
        map.columns = width;
        map.rows = height;
        map.mapSeed = seed >>> 0;
        map.tiles = Array.from({ length: f32(width * height) }, makeTile);
        const stride = f32(f32(width * 2) + 1);
        map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(f32(stride * (f32(f32(height * 2) + 1)))));
        const layer = (l: Layer): Float32Array => map.layers[l];
        const tile = tileSpan(width, height), clear = clearingRadius(width, height), stone = mapOf(add(fromLogo(ymirShoreLogo), point(0, f32(-7 * tile))), width, height);
        map.ymir = new Giant({ x: f32(lround(stone.x) - f32(Giant.size / 2)), y: f32(lround(stone.y) - f32(Giant.size / 2)) });
        const heart = map.ymir.center(), spring = mapOf(fromLogo(springLogo), width, height), fire = mapOf(fromLogo(fireLogo), width, height), lake = Math.max(f32(2.5), f32(f32(.045) / tile));
        map.fire = Volcano.around(fire);
        const formingShift = landShift(seed), haven = add(heart, point(7, 7));
        const havenRadius = Math.min(width, height) * .18;
        const { wide: mereWide, front: mereFront, back: mereBack } = mereShape(width, height);
        // Conservative tile boxes contain the complete falloff of the landmark fields.
        // The spring is stretched by 1.45, volcanic heat extends five tiles past its longest tongue,
        // and the giant's clearing, grove and tarn all fit inside the widest of their reaches.
        const springReach = Math.ceil(2 * lake + 16), fireReach = Volcano.size / 2 + 26,
            giantReach = Math.ceil(Math.max(1.2 * (clear + 4) + 1, 22, 2 * mereBack + 2));
        for (let j = 0; j <= f32(height * 2); j++) {
            for (let i = 0; i <= f32(width * 2); i++) {
                const x = f32(i / 2), y = f32(j / 2), here = screenOf(point(x, y), width, height), depth = depthOf(seed, here);
                const cold = seam(depth.north), hot = seam(depth.south), mild = f32((f32(1 - cold)) * (f32(1 - hot))), north = Math.max(0, depth.north), south = Math.max(0, depth.south);
                const n = f32(fractalNoise(u32(seed + 600), f32(x * f32(.05)), f32(y * f32(.05))) - f32(.5));
                let heat = f32(f32(f32((f32(f32(.45) + f32(n * f32(.12)))) * mild) + f32((f32(f32(f32(.245) - f32(north * f32(.5))) + f32(n * f32(.03)))) * cold)) + f32(Math.min(f32(f32(f32(.7) + f32(south * f32(.9))) + f32(n * f32(.1))), f32(lavaFloor - f32(.025))) * hot));
                let elevation = f32(f32(fractalNoise(seed, f32(x * f32(.07)), f32(y * f32(.07))) + f32(f32(cold * Math.max(0, f32(north - f32(.08)))) * f32(1.3))) + f32(mild * f32(.03)));
                elevation = f32(elevation + f32(hot * Math.max(0, f32(f32(.34) - elevation))));
                let moisture = f32(fractalNoise(u32(seed + 77), f32(f32(x * f32(.09)) + 40), f32(f32(y * f32(.09)) + 40)) - f32(hot * f32(.3)));
                let ridge = f32(f32(f32(ridged(seed, x, y) - f32(f32(.16) * mild)) - f32(f32(.06) * cold)) - f32(f32(.1) * hot));
                // The terrain sample chooses the pass and crest once, shared by every spine.
                const pass = smooth(clamp(f32((f32(fractalNoise(u32(seed + 850), f32(x * f32(.09)), f32(y * f32(.09))) - f32(.3))) * 6), 0, 1)), crest = f32(f32(.04) + f32(f32(.16) * fractalNoise(u32(seed + 860), f32(x * f32(.15)), f32(y * f32(.15)))));
                for (const spine of spinePoints) {
                    const gap = Math.min(segmentDistance(here, spine[0], spine[1]), segmentDistance(here, spine[1], spine[2]));
                    ridge = f32(ridge + f32(f32((f32(crest - ridge)) * within(gap, f32(.016), f32(.022))) * pass));
                }
                elevation = f32(elevation + f32(Math.max(0, f32(ridge + f32(.3))) * f32(.55)));
                const beach = f32(fractalNoise(u32(seed + 330), f32(x * f32(.1)), f32(y * f32(.1))) - f32((f32(cold + hot)) * f32(.6)));
                const formation = smooth(clamp((Math.hypot(x - haven.x, y - haven.y) / havenRadius - 1) / .46, 0, 1));
                let land = landMask(seed, x, y, width, height, formation);
                if (formation > 0 && land > 0) {
                    const fold = boneRelief(here.x, here.y, formingShift) * formation;
                    const shelf = iceShelf(here.x, here.y, formingShift) * formation;
                    const lava = fireSeam(here.x, here.y, formingShift) * formation;
                    if (fold > 0) ridge = Math.max(ridge, f32(.35 * fold - .115));
                    elevation = f32(elevation + Math.max(0, .85 - elevation) * fold);
                    elevation = f32(elevation + Math.max(0, .79 - elevation) * shelf);
                    heat = f32(heat - Math.max(0, heat - .12) * shelf);
                    ridge = f32(ridge + (.025 - ridge) * lava);
                    heat = f32(heat + Math.max(0, .93 - heat) * lava);
                }
                const wobble = (from: Point, salt: number): number => { const angle = f32(Math.atan2(f32(y - from.y), f32(x - from.x))); return f32(f32(.8) + f32(f32(.4) * fractalNoise(u32(seed + salt), f32(f32(f32(Math.cos(angle)) * f32(1.5)) + 5), f32(f32(f32(Math.sin(angle)) * f32(1.5)) + 5)))); };
                if (Math.abs(x - spring.x) <= springReach && Math.abs(y - spring.y) <= springReach) {
                    const rift = f32(Math.hypot(f32(f32((f32(f32(f32(x - spring.x) - y) + spring.y)) * f32(.7071)) / f32(1.45)), f32((f32(f32(f32(x - spring.x) + y) - spring.y)) * f32(.7071)))), lip = f32(Math.atan2(f32(y - spring.y), f32(x - spring.x)));
                    const ragged = f32(wobble(spring, 730) + f32(f32(.16) * (f32(fractalNoise(u32(seed + 731), f32(f32(f32(Math.cos(lip)) * 4) + 9), f32(f32(f32(Math.sin(lip)) * 4) + 9)) - f32(.5))))), pool = within(rift, f32(lake * ragged), f32(1.5));
                    land = f32(land + f32(Math.max(0, f32(f32(.8) - land)) * within(distance(point(x, y), spring), f32(f32(lake * f32(1.45)) + 6), 4)));
                    elevation = f32(elevation + f32((f32(f32(.1) - elevation)) * pool));
                    heat = f32(heat + f32((f32(f32(.3) - heat)) * within(rift, f32(f32(lake * ragged) - f32(.4)), f32(.9))));
                    ridge = f32(ridge + f32((f32(-f32(.5) - ridge)) * within(rift, f32(lake + 3), 2)));
                }
                if (Math.abs(x - fire.x) <= fireReach && Math.abs(y - fire.y) <= fireReach) {
                    const gap = distance(point(x, y), fire), cone = f32(Volcano.size * f32(.5)), heading = f32(Math.atan2(f32(y - fire.y), f32(x - fire.x))), reach = clamp(f32((f32(width + height)) / 352), f32(.5), 1), burning = f32(hot * hot);
                    const tongue = f32(cone + f32((f32(6 + f32(14 * fractalNoise(u32(seed + 795), f32(f32(f32(Math.cos(heading)) * f32(2.2)) + 5), f32(f32(f32(Math.sin(heading)) * f32(2.2)) + 5))))) * reach));
                    const apron = f32(within(gap, tongue, 3) * burning), older = smooth(clamp(f32((f32(fractalNoise(u32(seed + 796), f32(x * f32(.22)), f32(y * f32(.22))) - f32(.62))) * 8), 0, 1));
                    land = f32(land + f32(Math.max(0, f32(f32(.8) - land)) * within(gap, f32(cone + 14), 4)));
                    heat = f32(heat + f32(f32((f32(Math.max(heat, 1) - heat)) * within(gap, f32(tongue + 2), 3)) * burning));
                    let channels = 0;
                    for (let k = 3; k < 5; k++) {
                        let aim = f32(f32(f32(3.9) + f32((f32(k - 3)) * f32(1.2))) + f32((f32(hash01(seed, k, 11, 780) - f32(.5))) * f32(.8)));
                        aim = f32(aim + f32((f32(fractalNoise(u32(u32(seed + 790) + k), f32(gap * f32(.12)), 3) - f32(.5))) * f32(.9)));
                        channels = Math.max(channels, within(f32(Math.abs(remainder(f32(heading - aim), f32(6.2832))) * gap), f32(.9), f32(1.2)));
                    }
                    ridge = f32(ridge + f32(f32((f32(f32(f32(.025) + f32(f32(.03) * channels)) - ridge)) * apron) * (f32(1 - older))));
                    ridge = f32(ridge + f32(f32((f32(-f32(.4) - ridge)) * apron) * older));
                    elevation = f32(elevation + f32((f32(f32(.85) - elevation)) * within(gap, f32(cone + 2), 16)));
                }
                if (Math.abs(x - heart.x) <= giantReach && Math.abs(y - heart.y) <= giantReach) {
                    const front = f32((f32(f32(f32(x - heart.x) + y) - heart.y)) * f32(.7071)), near = f32(within(f32(distance(point(x, y), heart) / wobble(heart, 750)), clear, 4) * smooth(clamp(f32(f32(front / 4) + f32(.5)), 0, 1)));
                    elevation = f32(elevation + f32((f32(f32(.48) - elevation)) * near));
                    moisture = f32(moisture + f32((f32(f32(.44) - moisture)) * near));
                    ridge = f32(ridge + f32((f32(-f32(.6) - ridge)) * near));
                    heat = f32(heat + f32((f32(f32(.45) - heat)) * near));
                    const grove = within(f32(distance(point(x, y), add(heart, point(3, 12))) / wobble(heart, 770)), f32(3.5), f32(1.5));
                    moisture = f32(moisture + f32((f32(f32(.78) - moisture)) * grove));
                    const behind = f32(-(f32(f32(f32(x - heart.x) + y) - heart.y)) * f32(.7071)), across = f32((f32(f32(f32(x - heart.x) - y) + heart.y)) * f32(.7071));
                    const bearing = f32(Math.atan2(f32(y - heart.y), f32(x - heart.x))), shore = f32(f32(.93) + f32(f32(.14) * fractalNoise(u32(seed + 760), f32(f32(f32(Math.cos(bearing)) * f32(1.8)) + 5), f32(f32(f32(Math.sin(bearing)) * f32(1.8)) + 5))));
                    const mere = within(f32(f32(Math.hypot(f32(across / mereWide), f32((f32(behind - f32((f32(mereBack - mereFront)) / 2))) / (f32((f32(mereBack + mereFront)) / 2))))) / shore), 1, f32(.15));
                    land = f32(land - f32(mere * (f32(land + f32(.4)))));
                    ridge = f32(ridge + f32((f32(-f32(.6) - ridge)) * mere));
                }
                const at = f32(f32(j * stride) + i);
                layer(Layer.Land)[at] = land;
                layer(Layer.Elevation)[at] = elevation;
                layer(Layer.Moisture)[at] = moisture;
                layer(Layer.Shade)[at] = fractalNoise(u32(seed + 5), f32(x * f32(.3)), f32(y * f32(.3)));
                layer(Layer.Beach)[at] = beach;
                layer(Layer.Ridge)[at] = ridge;
                layer(Layer.Heat)[at] = heat;
            }
            yield;
        }
        map.stream = elivagar(seed, width, height);
        yield;
        map.carveLava();
        yield;
        yield* map.finishGeneration(spread);
        return map;
    }
    private carveLava(): void {
        if (!this.fire)
            return;
        const seed = this.mapSeed, width = this.columns, height = this.rows, resolution = 2, stride = f32(f32(width * 2) + 1);
        const landAt = (p: Point): number => this.value(Layer.Land, p), foot = this.fire.center();
        for (let k = 0; k < 3; k++) {
            const bearing = lavaBearing(seed, k);
            let heading = point(f32(Math.cos(bearing)), f32(Math.sin(bearing)));
            const run = [add(foot, scale(heading, f32(volcanoFoot - 1)))];
            while (run.length < 240 && this.inside(run[f32(run.length - 1)]) && landAt(run[f32(run.length - 1)]) > -f32(.04)) {
                const at = run[f32(run.length - 1)], downhill = point(f32(landAt(sub(at, point(f32(.6), 0))) - landAt(add(at, point(f32(.6), 0)))), f32(landAt(sub(at, point(0, f32(.6)))) - landAt(add(at, point(0, f32(.6))))));
                const steep = f32(Math.min(1, f32(length(downhill) * 12)) * f32(.8)), wander = f32(bearing + f32((f32(fractalNoise(u32(u32(seed + 900) + k), f32(at.x * f32(.12)), f32(at.y * f32(.12))) - f32(.5))) * f32(1.4)));
                const want = add(scale(point(f32(Math.cos(wander)), f32(Math.sin(wander))), f32(1 - steep)), steep > 0 ? scale(normalized(downhill), steep) : point());
                heading = normalized(add(scale(heading, f32(.75)), scale(normalized(want), f32(.25))));
                run.push(add(at, scale(heading, f32(.5))));
            }
            const along = [0];
            for (let i = 1; i < run.length; i++)
                along.push(f32(along[f32(along.length - 1)] + distance(run[f32(i - 1)], run[i])));
            let open = 0;
            while (open < run.length && this.value(Layer.Heat, run[open]) > f32(.9))
                open++;
            let shore = open;
            while (shore < run.length && landAt(run[shore]) > f32(.02))
                shore++;
            const stretch = open < run.length ? f32(along[Math.min(shore, f32(run.length - 1))] - along[open]) : 0, reach = f32(2.4), roofed = open < run.length;
            let roof = 0, roofHalf = 0;
            if (stretch >= f32(3.8)) {
                roofHalf = Math.min(f32(2.4), f32(stretch / 2));
                roof = f32(along[open] + f32(stretch / 2));
            }
            else if (roofed) {
                roofHalf = f32((f32(f32(along[f32(along.length - 1)] - along[open]) + f32(1.3))) / 2);
                roof = f32(along[f32(along.length - 1)] - roofHalf);
            }
            let low = run[0], high = run[0];
            for (const p of run) {
                low = point(Math.min(low.x, p.x), Math.min(low.y, p.y));
                high = point(Math.max(high.x, p.x), Math.max(high.y, p.y));
            }
            const i0 = Math.max(0, Math.trunc(f32((f32(low.x - reach)) * resolution))), i1 = Math.min(f32(width * resolution), f32(Math.trunc(f32((f32(high.x + reach)) * resolution)) + 1));
            const j0 = Math.max(0, Math.trunc(f32((f32(low.y - reach)) * resolution))), j1 = Math.min(f32(height * resolution), f32(Math.trunc(f32((f32(high.y + reach)) * resolution)) + 1)), span = f32(f32(i1 - i0) + 1);
            const molten = new Float32Array(f32(span * (f32(f32(j1 - j0) + 1)))).fill(1e9), crusted = molten.slice(), mouth = along[Math.min(shore, f32(run.length - 1))];
            for (let s = 1; s < run.length; s++) {
                const roofs = roofed && Math.abs(f32(f32((f32(along[f32(s - 1)] + along[s])) / 2) - roof)) < roofHalf, near = roofs ? crusted : molten;
                const fan = roofs ? 0 : f32(f32(.9) * smooth(clamp(f32((f32(f32(along[s] - mouth) + 3)) / 3), 0, 1)));
                const a0 = Math.max(i0, Math.floor(f32((f32(Math.min(run[f32(s - 1)].x, run[s].x) - reach)) * resolution))), a1 = Math.min(i1, Math.ceil(f32((f32(Math.max(run[f32(s - 1)].x, run[s].x) + reach)) * resolution)));
                const b0 = Math.max(j0, Math.floor(f32((f32(Math.min(run[f32(s - 1)].y, run[s].y) - reach)) * resolution))), b1 = Math.min(j1, Math.ceil(f32((f32(Math.max(run[f32(s - 1)].y, run[s].y) + reach)) * resolution)));
                for (let j = b0; j <= b1; j++)
                    for (let i = a0; i <= a1; i++) {
                        const cell = f32(f32(f32((f32(j - j0)) * span) + i) - i0);
                        near[cell] = Math.min(near[cell], f32(segmentDistance(point(f32(i / resolution), f32(j / resolution)), run[f32(s - 1)], run[s]) - fan));
                    }
            }
            for (let j = j0; j <= j1; j++)
                for (let i = i0; i <= i1; i++) {
                    const cell = f32(f32(f32((f32(j - j0)) * span) + i) - i0), at = f32(f32(j * stride) + i);
                    let heat = this.layers[Layer.Heat][at], ridge = this.layers[Layer.Ridge][at];
                    const warm = Math.max(within(molten[cell], f32(.6), f32(.7)), within(crusted[cell], f32(.6), f32(.7))), core = within(molten[cell], f32(.3), 1);
                    heat = Math.max(heat, f32(heat + f32((f32(2 - heat)) * warm)));
                    ridge = Math.max(ridge, f32(ridge + f32((f32(f32(.07) - ridge)) * core)));
                    ridge = f32(ridge + f32(f32((f32(-f32(.13) - ridge)) * within(crusted[cell], f32(1.4), f32(.8))) * (f32(1 - core))));
                    this.layers[Layer.Heat][at] = heat;
                    this.layers[Layer.Ridge][at] = ridge;
                }
        }
    }
    /** A horseshoe rises inland of the founding shore. Its arms turn back to the water on either side. */
    private raiseFoundingRidges(): Point[] {
        const camp = this.camp(), fromShore = normalized(sub(camp, this.ymir!.center()));
        // Where the shore bends, aim the rear of the bowl at the mainland so both passes come out on land.
        let inland = fromShore, leastWater = Infinity;
        for (const turn of [0, -.18, .18, -.36, .36, -.54, .54, -.72, .72]) {
            const heading = turn ? rotated(fromShore, turn) : fromShore, lateral = point(-heading.y, heading.x);
            let water = 0;
            for (const side of [-6, 0, 6]) for (const forward of [12, 15, 18]) {
                const at = add(camp, add(scale(heading, forward), scale(lateral, side)));
                if (this.value(Layer.Land, at) < .04) ++water;
            }
            if (water < leastWater) { inland = heading; leastWater = water; }
            if (!water) break;
        }
        const across = point(-inland.y, inland.x), depth = 15, reach = 23;
        const shoulder = (side: number): number => {
            // A narrow peninsula gets a closer shoulder so the sea does not cut off that whole arm.
            for (let width = 9; width < 17; ++width) {
                const at = add(camp, add(scale(inland, 5), scale(across, side * width)));
                if (this.value(Layer.Land, at) < .14) return width - 1;
            }
            return 17;
        };
        const leftWidth = shoulder(-1), rightWidth = shoulder(1);
        const passAngle = (side: number, width: number): number => {
            let best = .58, lowest = Infinity;
            for (let n = 0; n < 11; ++n) {
                const angle = .28 + n * .06;
                let score = Math.abs(angle - .58);
                for (const offset of [-.09, 0, .09]) {
                    const direction = add(scale(inland, depth * Math.cos(angle + offset)),
                        scale(across, side * width * Math.sin(angle + offset)));
                    for (let k = 7; k <= 13; ++k) {
                        const tile = this.cell(add(camp, scale(direction, k / 10)));
                        if (!tile || isWater(tile.terrain) || tile.terrain === Terrain.Lava) score += 8;
                        else if (tile.terrain === Terrain.Mountain) score += 1;
                    }
                }
                if (score < lowest) { best = angle; lowest = score; }
            }
            return side * best;
        };
        const leftPass = passAngle(-1, leftWidth), rightPass = passAngle(1, rightWidth);
        const phase = hash01(this.mapSeed, 0, 0, 864) * Math.PI * 2;
        const ridge = this.layers[Layer.Ridge], stride = this.columns * 2 + 1;
        const left = Math.max(0, this.origin.x - reach), right = Math.min(this.columns, this.origin.x + reach + 1);
        const top = Math.max(0, this.origin.y - reach), bottom = Math.min(this.rows, this.origin.y + reach + 1);
        for (let j = 2 * top; j <= 2 * bottom; ++j) {
            for (let i = 2 * left; i <= 2 * right; ++i) {
                const dx = i / 2 - camp.x, dy = j / 2 - camp.y;
                const forward = dx * inland.x + dy * inland.y;
                if (forward < -4) continue;
                const side = dx * across.x + dy * across.y, width = side < 0 ? leftWidth : rightWidth;
                const angle = Math.atan2(side / width, forward / depth);
                const relief = .55 * Math.sin(3 * angle + phase) + .35 * Math.sin(5 * angle - phase);
                const radius = Math.hypot(side / width, forward / depth);
                const gap = Math.abs((radius - 1) * Math.min(width, depth) - relief);
                if (radius > 1.35) continue;
                const index = j * stride + i;
                if (this.layers[Layer.Land][index] < .1 || this.layers[Layer.Heat][index] >= .62) continue;
                // Cut the saddles through an existing ridge too, choosing each route on the dry ground.
                const pass = Math.abs(angle - (side < 0 ? leftPass : rightPass));
                const saddle = smooth(clamp((pass - .10) / .17, 0, 1));
                const shore = smooth(clamp((forward + 4) / 6, 0, 1));
                const crest = Math.max(0, 1 - gap / 2) * saddle * shore;
                const passEnd = smooth(clamp((radius - 1.20) / .15, 0, 1));
                const natural = ridge[index], cut = Math.max(saddle, passEnd);
                let rise = natural > -.06 && cut < 1 ? -.06 + (natural + .06) * cut : natural;
                if (crest > 0) rise = Math.max(rise, .36 * crest - .1);
                if (rise === natural) continue;
                ridge[index] = rise;
                // Where an inland lake meets the crest, its rocky bank rises above the waterline.
                if (crest > 0 && rise > 0) {
                    const heights = this.layers[Layer.Elevation];
                    heights[index] = Math.max(heights[index], .3 + .15 * rise);
                }
                if (i % 2 && j % 2) {
                    const x = (i - 1) / 2, y = (j - 1) / 2, tile = this.at(x, y);
                    tile.terrain = this.terrainAt(point(i / 2, j / 2));
                    tile.wild = tile.trees = wildTrees(this, x, y);
                }
            }
        }
        return [[leftWidth, leftPass], [rightWidth, rightPass]].map(([width, angle]) =>
            add(camp, add(scale(inland, 1.5 * depth * Math.cos(angle)), scale(across, 1.5 * width * Math.sin(angle)))));
    }
    /** A spring fills a small hollow beside the founders. Its dry bank keeps the blood tide and river outside. */
    private carveFoundingLake(exits: Point[]): void {
        const camp = this.camp(), inland = normalized(sub(camp, this.ymir!.center()));
        const compact = Math.min(this.columns, this.rows) < 64;
        const long = compact ? 1.8 : 2.6, short = compact ? 1.25 : 1.75;
        let margin = Math.ceil(long * 1.45), bank = false, best: Point | undefined, lowest = Infinity;
        // A thin peninsula may have no dry clearing wide enough. Widen its nearest dry shoulder just enough for a bank.
        for (const [widen, reach] of [[false, 13], [true, 13], [true, 16]] as const) {
            if (widen) margin = Math.ceil(long + 2.45);
            for (let dy = -reach; dy <= reach; ++dy) for (let dx = -reach; dx <= reach; ++dx) {
                const range = Math.hypot(dx, dy);
                if (range < 7 || range > reach) continue;
                const x = this.origin.x + dx, y = this.origin.y + dy;
                if (!this.inside(x - margin, y - margin) || !this.inside(x + margin, y + margin)) continue;
                const center = point(x + .5, y + .5);
                if (exits.some(exit => segmentDistance(center, camp, exit) < long + 2.3)) continue;
                if (widen && (isWater(this.at(x, y).terrain) || unsafeGround(this.at(x, y).terrain) ||
                    this.stream.path.some((p, k) => k > 0 && this.stream.width[k] > 0 && this.stream.width[k - 1] > 0 &&
                        segmentDistance(center, this.stream.path[k - 1], p) < margin + this.stream.width[k] / 2))) continue;
                // Prefer the two flanks. Leave the camp's building plots and the inland road clear.
                let cost = Math.abs(range - 8) + .8 * Math.abs(dx * inland.x + dy * inland.y - 1);
                for (let j = -margin; j <= margin && cost < lowest; ++j) for (let i = -margin; i <= margin; ++i) {
                    if (Math.hypot(i, j) > (widen ? margin + .5 : long + 1.15)) continue;
                    const p = point(x + i + .5, y + j + .5), tile = this.at(x + i, y + j);
                    if ((!widen && isWater(tile.terrain)) || this.ymir!.covers(p) || this.fire?.covers(p)) { cost = Infinity; break; }
                    if (isWater(tile.terrain)) cost += 40;
                    else if (unsafeGround(tile.terrain) || this.value(Layer.Land, p) < .15) cost += 12;
                    else if (tile.terrain === Terrain.Rock) cost += 4;
                    else if (tile.trees) cost += .7;
                }
                if (cost < lowest) { lowest = cost; best = center; }
            }
            if (best) { bank = widen; break; }
        }
        if (!best) return;
        const stride = this.columns * 2 + 1, left = Math.floor(best.x) - margin, top = Math.floor(best.y) - margin;
        const right = left + 2 * margin + 1, bottom = top + 2 * margin + 1;
        for (let j = top * 2; j <= bottom * 2; ++j) for (let i = left * 2; i <= right * 2; ++i) {
            const dx = i / 2 - best.x, dy = j / 2 - best.y;
            const at = j * stride + i;
            if (bank) {
                const lip = smooth(clamp((long + 2.45 - Math.hypot(dx, dy)) / .7, 0, 1));
                const land = this.layers[Layer.Land], height = this.layers[Layer.Elevation];
                land[at] += Math.max(.28 - land[at], 0) * lip;
                height[at] += Math.max(.42 - height[at], 0) * lip;
            }
            const along = (dx - dy) * Math.SQRT1_2 / long, across = (dx + dy) * Math.SQRT1_2 / short;
            const radius = Math.hypot(along, across + .19 * along * along) + .05 * along;
            if (radius >= 1.45) continue;
            const fill = smooth(clamp((1.45 - radius) / .42, 0, 1));
            const blend = (layer: Layer, target: number) => {
                const data = this.layers[layer];
                data[at] += (target - data[at]) * fill;
            };
            blend(Layer.Land, Math.max(.42, this.layers[Layer.Land][at]));
            blend(Layer.Elevation, .085 + .215 * radius * radius);
            blend(Layer.Moisture, springSaturation + .4);
            blend(Layer.Ridge, -.2);
            blend(Layer.Heat, .43);
        }
        for (let y = top; y < bottom; ++y) for (let x = left; x < right; ++x) {
            const tile = this.at(x, y);
            tile.terrain = this.terrainAt(point(x + .5, y + .5));
            tile.wild = tile.trees = wildTrees(this, x, y);
        }
    }
    private *finishGeneration(spread: boolean): Generator<void> {
        const width = this.columns, height = this.rows, seed = this.mapSeed, heart = this.ymir!.center();
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const center = point(f32(x + f32(.5)), f32(y + f32(.5))), tile = makeTile();
                tile.terrain = this.terrainAt(center);
                tile.shade = Math.trunc(Math.min(3, f32(this.value(Layer.Shade, center) * 4)));
                this.tiles[f32(f32(y * width) + x)] = tile;
                tile.wild = tile.trees = wildTrees(this, x, y);
            }
            yield;
        }
        const settleable = (terrain: Terrain): boolean => !isWater(terrain) && !isStone(terrain) && !unsafeGround(terrain) && terrain !== Terrain.Ash && terrain !== Terrain.Frost;
        const open = new Int32Array(f32((f32(width + 1)) * (f32(height + 1)))), dry = new Int32Array(open.length);
        for (let y = 0; y < height; y++) {
            for (let x = 0; x < width; x++) {
                const at = f32(f32(f32((f32(y + 1)) * (f32(width + 1))) + x) + 1), up = f32(f32(f32(y * (f32(width + 1))) + x) + 1), left = f32(at - 1), corner = f32(up - 1);
                open[at] = f32(f32(f32(Number(settleable(this.at(x, y).terrain)) + open[up]) + open[left]) - open[corner]);
                dry[at] = f32(f32(f32(Number(this.at(x, y).terrain !== Terrain.Sea) + dry[up]) + dry[left]) - dry[corner]);
            }
            yield;
        }
        const count = (sums: Int32Array, cx: number, cy: number, r: number): number => {
            const x0 = Math.max(0, f32(cx - r)), y0 = Math.max(0, f32(cy - r)), x1 = Math.min(width, f32(f32(cx + r) + 1)), y1 = Math.min(height, f32(f32(cy + r) + 1));
            return f32(f32(f32(sums[f32(f32(y1 * (f32(width + 1))) + x1)] - sums[f32(f32(y0 * (f32(width + 1))) + x1)]) - sums[f32(f32(y1 * (f32(width + 1))) + x0)]) + sums[f32(f32(y0 * (f32(width + 1))) + x0)]);
        };
        const openShare = (cx: number, cy: number, r: number): number => { const land = count(dry, cx, cy, r); return land ? f32(count(open, cx, cy, r) / land) : 0; };
        const landShare = (cx: number, cy: number, r: number): number => f32(count(dry, cx, cy, r) / (f32((f32(f32(2 * r) + 1)) * (f32(f32(2 * r) + 1)))));
        let best = { x: Math.trunc(f32(width / 2)), y: Math.trunc(f32(height / 2)) };
        const feet = point(f32(heart.x + 7), f32(heart.y + 7));
        const level = (x: number, y: number): boolean => { for (let dy = -f32(.25); dy <= f32(1.25); dy = f32(dy + f32(.25)))
            for (let dx = -f32(.25); dx <= f32(1.25); dx = f32(dx + f32(.25)))
                if (!settleable(this.terrainAt(point(f32(x + dx), f32(y + dy)))))
                    return false; return true; };
        let found = false;
        for (const near of [true, false])
            for (const [clear, room] of [[3, 9], [3, 6], [3, 3], [2, 3], [1, 1], [0, 0]]) {
                if (found || near && clear < 2)
                    continue;
                let nearest = 3.4028234663852886e38;
                const margin = Math.min(10, f32(clear + 2));
                for (let y = margin; y < f32(height - margin); y++) {
                    for (let x = margin; x < f32(width - margin); x++) {
                        const before = distance(point(f32(x + f32(.5)), f32(y + f32(.5))), heart) <= 13 && f32(f32(f32(f32(x + y) + 1) - heart.x) - heart.y) > 4;
                        if (near && !before || !clearing(this, x, y, clear) || landShare(x, y, room) < f32(.5))
                            continue;
                        const gap = f32(f32(distance(point(f32(x + f32(.5)), f32(y + f32(.5))), feet) + f32((f32(1 - openShare(x, y, 10))) * 40)) + f32(hash01(seed, x, y, 23) * f32(.5)));
                        if (gap < nearest && level(x, y)) {
                            nearest = gap;
                            best = { x, y };
                        }
                    }
                    yield;
                }
                found = nearest < 3.4028234663852886e38;
            }
        this.origin = best;
        this.carveFoundingLake(this.raiseFoundingRidges());
        for (let y = f32(best.y - 2); y <= f32(best.y + 2); y++)
            for (let x = f32(best.x - 2); x <= f32(best.x + 2); x++)
                if (this.inside(x, y))
                    this.at(x, y).trees = this.at(x, y).wild = 0;
        const origin = this.ymir!.origin;
        for (let y = f32(origin.y - 3); y < f32(f32(origin.y + Giant.size) + 3); y++)
            for (let x = f32(origin.x - 3); x < f32(f32(origin.x + Giant.size) + 3); x++)
                if (this.inside(x, y))
                    this.at(x, y).trees = this.at(x, y).wild = 0;
        placeDungeons(this, this.sites, best, spread);
        this.revealStart();
        if (this.sites.length)
            this.sites[0].discovered = true;
        this.discover();
    }
}
