import { regionRenewal } from '../../engine/src/purified-land';
import { isAsh } from './ash-lies';
import { palette } from '../../content/src/midgard-palette';
import { Season } from '../../engine/src/town-models';
import { fieldRows, cropStage, CropStage } from '../../engine/src/field-rows';
import { registerPick } from './world-pick-registry';
import {
  add,
  sub,
  scale,
  normalized,
  distance,
  centroid,
  tileHalfHeight,
  type Point,
} from '../../engine/src/geometry';
import { Layer, Terrain, isWater, isStone, lavaLevel, crestRidge, springSaturation, springWaterLevel } from '../../engine/src/world-types';
import { ShapeNode, SceneNode, type Rgb, type Rgba } from './paint';
import { appendPolygon, fill, mix, opaque, sightDisc } from './vector-paint';
import { shoreLifeOf } from '../../engine/src/shore-life';
import { browOf } from '../../engine/src/brow-shape';
import { groundContours } from './ground-contours';
import { eachCell, appendOutline, RESOLUTION, type Sample } from './contours';
import type { Climate, TerrainMap, TileRegion, River, Sight } from './render-types';
import { drift, Liquid, type Drift } from './water-motion';
import { paintLava } from './lava-motion';
const f = Math.fround;
const seaDrop = f(22 / (2 * tileHalfHeight));
const { sea, water: fresh, land, wild, stone, sand, snow: snowTone, rime, lava: lavaTone, ash, soil: soilTone, turf, thatch, pine } = palette,
  dusk = palette.void.lit;
// The giant's blood is one notch redder than dusk in the deep and wine red toward the strand.
export const openSea: Rgb = sea.shade;
const coast = {
  deep: mix(sea.shade, sea.lit, 0.22), offshore: mix(sea.shade, sea.lit, 0.55), bay: sea.lit,
  shallows: mix(sea.lit, palette.surf.lit, 0.35), surf: palette.surf.lit,
} as const;
// The same bands once the war is over and the blood has run out of the sea (`seaCalm`): a plain blue sea.
const calmCoast = {
  deep: mix(palette.seaBlue.shade, palette.seaBlue.lit, 0.22), offshore: mix(palette.seaBlue.shade, palette.seaBlue.lit, 0.55),
  bay: palette.seaBlue.lit, shallows: mix(palette.seaBlue.lit, rime.lit, 0.35), surf: rime.lit,
} as const;
/**
 * How far band `index` of `count` (0 the deepest) has turned to blue at `calm`: the band nearest the shore first and
 * the deep last, each in two flat steps.
 */
export function bandCalm(calm: number, index: number, count: number): number {
  const turned = calm * (count + 1) - (count - 1 - index);
  return Math.max(0, Math.min(1, Math.floor(turned * 2) / 2));
}
const calmWater = [mix(calmCoast.offshore, dusk, 0.12), calmCoast.offshore, mix(calmCoast.offshore, rime.lit, 0.04), mix(calmCoast.offshore, rime.lit, 0.08)];
/** The open sea beyond the map at `calm`: it turns last, with the deepest band. */
export const openSeaAt = (calm: number): Rgb => mix(openSea, palette.seaBlue.shade, bandCalm(calm, -1, 5));
const freshwater = {
  deep: fresh.shade, offshore: mix(fresh.shade, fresh.lit, 0.5), bay: fresh.lit,
  shallows: mix(fresh.lit, rime.shade, .27),
};
const water = (base: Rgb): readonly Rgb[] => [
  mix(base, dusk, 0.12), base, mix(base, rime.lit, 0.04), mix(base, rime.lit, 0.08),
];
// Keep the relief quiet within a tile. Terrain changes carry the larger jumps in colour.
const earth = (base: Rgb): readonly Rgb[] => [
  mix(base, dusk, 0.07), base, mix(base, sand.lit, 0.04), mix(base, sand.lit, 0.08),
];
const lavaTones = [0, 0.14, 0.28, 0.42].map((k) => mix(lavaTone.shade, lavaTone.lit, k));
const ground: readonly (readonly Rgb[])[] = [
  earth(mix(land.lit, land.shade, 0.45)),
  earth(land.lit),
  earth(mix(land.shade, pine.shade, 0.3)),
  water(freshwater.shallows),
  earth(mix(stone.lit, stone.shade, 0.6)),
  earth(sand.lit),
  water(coast.offshore),
  earth(stone.shade),
  earth(mix(wild.shade, ash.lit, 0.45)),
  earth(mix(snowTone.lit, snowTone.shade, 0.35)),
  water(palette.rimeCrest.lit),
  lavaTones,
];
const wildIce: Rgb = mix(snowTone.lit, wild.lit, 0.45);
// Ground the giant's thought still holds is browned toward dusk; purified, it takes the tones above.
const wildGround = [
  earth(wild.shade), earth(wild.lit), earth(mix(wild.shade, dusk, 0.35)), water(coast.shallows),
  earth(mix(stone.shade, wild.shade, 0.5)), earth(mix(sand.shade, wild.lit, 0.5)), water(coast.offshore), earth(mix(stone.shade, dusk, 0.3)),
  earth(mix(wild.shade, ash.lit, 0.5)), earth(mix(snowTone.shade, wild.lit, 0.5)), earth(wildIce), ground[Terrain.Lava],
];
type ShoreContour = (name: string, field: Sample, strength: number, shift?: Point) => ShapeNode;

export type Tint = (climate: Climate) => Rgba;
export interface Tinted {
  shape: ShapeNode;
  color: Tint;
  stroke: boolean;
  drift?: Drift;
}
export interface FogPatch {
  disc: ShapeNode;
  sight: Sight;
}
function drop(p: Point, k = 1): Point {
  return { x: f(p.x + f(seaDrop * k)), y: f(p.y + f(seaDrop * k)) };
}
function layer(map: TerrainMap, which: Layer): Sample {
  const data = map.layer?.(which);
  if (!data) return (i, j) => map.sample(which, i, j);
  const stride = map.width() * RESOLUTION + 1,
    bottom = map.height() * RESOLUTION,
    outside = which === Layer.Land ? -1 : 0;
  return (i, j) => i < 0 || i >= stride || j < 0 || j > bottom ? outside : data[j * stride + i];
}
function paintSea(iso: SceneNode, map: TerrainMap, tints: Tinted[], contour: ReturnType<typeof groundContours>): void {
  const land = layer(map, Layer.Land);
  // The tide runs from deep wine to a pale rose on the strand. Each band drifts on its own loop.
  const bands = [
    [0.32, 'deep', 0.08, 0.24], [0.18, 'offshore', 0.13, 0.2], [0.09, 'bay', 0.18, 0.17],
    [0.04, 'shallows', 0.22, 0.14], [0.012, 'surf', 0.26, 0.11],
  ] as const;
  bands.forEach(([depth, ink, freezes, reach], index) => {
    const field = (i: number, j: number) => f(land(i, j) + depth);
    const shift = drop({ x: 0, y: 0 });
    const shape = contour(`sea-${depth}`, field, 2, shift);
    if (!shape.commands.length) return;
    tints.push({ shape, color: k => opaque(mix(mix(coast[ink], calmCoast[ink], bandCalm(k.seaCalm ?? 0, index, bands.length)), wildIce, freezes * k.frost)), stroke: false,
      drift: drift(Liquid.Water, f(reach), f(11 - index), index + 1) });
    iso.add(shape);
  });
}
function paintCliffs(iso: SceneNode, map: TerrainMap, area?: TileRegion): void {
  const faces: { a: Point; b: Point; depth: number; color: Rgb; molten: boolean }[] = [];
  eachCell(
    map,
    0,
    layer(map, Layer.Land),
    (cell) => {
      for (const { a, b } of cell.edges) {
        const nx = f(b.y - a.y),
          ny = f(a.x - b.x),
          len = f(Math.hypot(nx, ny));
        if (len < f(1e-4) || f(nx + ny) <= 0) continue;
        const side = Math.max(0, Math.min(1, f(f(f(f(nx - ny) / len) * f(0.5)) + f(0.5))));
        const inland = {
          x: f(f(f(a.x + b.x) / 2) - f(f(nx / len) * f(0.3))),
          y: f(f(f(a.y + b.y) / 2) - f(f(ny / len) * f(0.3))),
        };
        const ground = map.terrainAt(inland),
          molten = ground === Terrain.Lava;
        const color = molten
          ? mix(lavaTone.lit, lavaTone.shade, side)
          : ground === Terrain.Sand
            ? mix(mix(sand.shade, wild.lit, 0.5), wild.shade, side)
            : mix(wild.shade, mix(wild.shade, dusk, 0.6), side);
        faces.push({ a, b, depth: f(f(f(f(a.x + b.x) + a.y) + b.y) / 2), color, molten });
      }
    },
    area,
  );
  faces.sort((a, b) => a.depth - b.depth);
  let current: ShapeNode | undefined,
    currentKey = -1;
  for (const face of faces) {
    const key = (face.color[0] << 16) | (face.color[1] << 8) | face.color[2];
    if (!current || key !== currentKey) {
      current = new ShapeNode();
      fill(current, opaque(face.color));
      iso.add(current);
      currentKey = key;
    }
    appendPolygon(current, [face.a, face.b, drop(face.b), drop(face.a)]);
  }
  const lip = new ShapeNode();
  for (const face of faces)
    if (!face.molten) appendPolygon(lip, [face.a, face.b, drop(face.b, f(0.18)), drop(face.a, f(0.18))]);
  fill(lip, opaque(palette.void.shade, 120));
  iso.add(lip);
}
export function riverRibbon(river: River, half: (i: number) => number): ShapeNode {
  const shape = new ShapeNode(),
    path = river.path;
  if (path.length < 2) return shape;
  const left: Point[] = [],
    right: Point[] = [],
    wet: boolean[] = [];
  for (let i = 0; i < path.length; i++) {
    const along = normalized(sub(path[Math.min(i + 1, path.length - 1)], path[i > 0 ? i - 1 : 0])),
      normal = { x: -along.y, y: along.x },
      reach = half(i);
    wet[i] = river.width[i] > 0 && reach > 0;
    left.push(add(path[i], scale(normal, reach)));
    right.push(sub(path[i], scale(normal, reach)));
  }
  for (let first = 0; first < path.length;) {
    while (first < path.length && !wet[first]) first++;
    let end = first;
    while (end < path.length && wet[end]) end++;
    if (end - first >= 2) {
      shape.moveTo(left[first].x, left[first].y);
      for (let i = first + 1; i < end; i++) shape.lineTo(left[i].x, left[i].y);
      for (let i = end - 1; i >= first; i--) shape.lineTo(right[i].x, right[i].y);
      shape.close();
    }
    first = end;
  }
  return shape;
}
export function groundColor(terrain: Terrain, shade: number, climate: Climate, life = 0, spring = false): Rgb {
  if (isWater(terrain)) {
    const fresh = terrain === Terrain.Water && spring;
    let color = fresh ? ground[Terrain.Water][shade] : wildGround[terrain][shade];
    // The sea's own tiles at the strand turn blue with the ending's sea, with its shallows (`seaCalm`).
    if (!fresh && climate.seaCalm) color = mix(color, calmWater[shade], bandCalm(climate.seaCalm, 3, 5));
    return mix(color, fresh ? rime.shade : wildIce, f(.55 * climate.frost));
  }
  // The ending brings the browned land to life (`landCalm`).
  let base = mix(wildGround[terrain][shade], ground[terrain][shade], f(life + (1 - life) * (climate.landCalm ?? 0)));
  const barren =
    terrain === Terrain.Ash ||
    terrain === Terrain.Frost ||
    terrain === Terrain.Ice ||
    terrain === Terrain.Lava;
  const bare = isStone(terrain) || terrain === Terrain.Sand || barren;
  if (!bare) {
    base = mix(base, pine.shade, f(f(0.2) * climate.summer));
    base = mix(base, soilTone.shade, f(f(0.32) * climate.autumn));
  }
  if (terrain === Terrain.Lava) return base;
  // Muspell's lying ash (`ash-lies.ts`) covers as snow does, in its own warm greys; the rock shows darker through it.
  const cover = isAsh(climate) ? (isStone(terrain) ? ashCoverRock : ashCover) : mix(wildIce, rime.lit, life);
  return mix(base, cover, f(climate.snow * (isStone(terrain) ? f(0.55) : f(0.8))));
}
const ashCover: Rgb = mix(palette.ashDrift.lit, palette.ashDrift.shade, 0.25),
  ashCoverRock: Rgb = mix(palette.ashDrift.shade, ash.lit, 0.3);
export function paintGround(iso: SceneNode, map: TerrainMap, area?: TileRegion, contoursOnly = false): Tinted[] {
  const tints: Tinted[] = [];
  const bounded = groundContours(map, area);
  const camp = map.camp?.();
  const zone = camp && {
    left: Math.max(Math.floor(camp.x - 24), area?.left ?? -2), right: Math.min(Math.ceil(camp.x + 24), area?.right ?? map.width() + 2),
    top: Math.max(Math.floor(camp.y - 24), area?.top ?? -2), bottom: Math.min(Math.ceil(camp.y + 24), area?.bottom ?? map.height() + 2),
  };
  const shore: ShoreContour = (name, field, strength, shift) =>
    camp && zone && zone.left < zone.right && zone.top < zone.bottom
      ? bounded(`${name}:${browOf(map) ? 'brow:' : ''}${camp.x},${camp.y}:${strength}`, (i, j) => Math.min(field(i, j),
        shoreLifeOf(map, i / RESOLUTION, j / RESOLUTION) - strength), 2, shift, zone)
      : new ShapeNode();
  paintSea(iso, map, tints, bounded);
  if (!contoursOnly) paintCliffs(iso, map, area);
  const land = layer(map, Layer.Land),
    elevation = layer(map, Layer.Elevation),
    moisture = layer(map, Layer.Moisture),
    beach = layer(map, Layer.Beach),
    shade = layer(map, Layer.Shade);
  const addTint = (shape: ShapeNode, color: Tint) => {
    if (!shape.commands.length) return;
    tints.push({ shape, color, stroke: false });
    iso.add(shape);
  };
  const onLand =
    (sample: Sample): Sample =>
    (i, j) =>
      Math.min(sample(i, j), land(i, j));
  const tone =
    (terrain: Terrain, life = 0): Tint =>
    (k) =>
      opaque(groundColor(terrain, 1, k, life));
  // Low ice shelves weld themselves to the blood shore. The outer faces end before the open water.
  const heat = layer(map, Layer.Heat);
  addTint(bounded('shelf-edge', (i, j) => Math.min(.19 - heat(i, j), land(i, j) + .057)), () => opaque(mix(snowTone.shade, wild.shade, 0.6)));
  addTint(bounded('shelf-rime', (i, j) => Math.min(.183 - heat(i, j), land(i, j) + .039)), () => opaque(wildIce));
  const regionalGround = (name: string, field: Sample, terrain: Terrain) => {
    addTint(bounded(name, field), tone(terrain));
    for (const [edge, life] of [[.07, .28], [.32, .64], [.59, 1]])
      addTint(shore(name, field, edge), tone(terrain, life));
  };
  regionalGround('land', land, Terrain.Grass);
  regionalGround('meadow', onLand((i, j) => f(.38 - moisture(i, j))), Terrain.Meadow);
  regionalGround('forest', onLand((i, j) => f(moisture(i, j) - .54)), Terrain.Forest);
  addTint(bounded('frost', onLand((i, j) => f(f(0.25) - heat(i, j)))), tone(Terrain.Frost));
  addTint(
    bounded('ash', onLand((i, j) => Math.min(f(heat(i, j) - f(0.62)), f(f(0.5) - moisture(i, j))))),
    tone(Terrain.Ash),
  );
  for (const region of map.purifiedLand ?? []) {
    const zone = {
      left: Math.max(area?.left ?? 0, Math.floor(region.x - region.radius)),
      top: Math.max(area?.top ?? 0, Math.floor(region.y - region.radius)),
      right: Math.min(area?.right ?? map.width(), Math.ceil(region.x + region.radius)),
      bottom: Math.min(area?.bottom ?? map.height(), Math.ceil(region.y + region.radius)),
    };
    if (zone.left >= zone.right || zone.top >= zone.bottom) continue;
    for (const [edge, life] of [[.09,.48],[.38,.76],[.7,1]]) {
      const name = `purified-${region.x}-${region.y}-${region.radius}-${edge}`;
      const meadow = bounded(name, (i,j) => Math.min(
        land(i,j) - .06, elevation(i,j) - .3, .7 - elevation(i,j),
        regionRenewal(region, i / RESOLUTION, j / RESOLUTION) - edge,
      ), 2, undefined, zone);
      addTint(meadow, tone(Terrain.Meadow, life));
    }
  }
  addTint(bounded('rock', onLand((i, j) => f(elevation(i, j) - f(0.7)))), tone(Terrain.Rock));
  addTint(
    bounded('ice', onLand((i, j) => Math.min(f(f(0.2) - heat(i, j)), f(elevation(i, j) - f(0.55))))),
    tone(Terrain.Ice),
  );
  // Ice runs in broad ledges, while the warmer ash shows through the cooled basalt around each flow.
  addTint(bounded('glacier-face', onLand((i, j) => Math.min(.19 - heat(i, j), elevation(i, j) - .64))),
    () => opaque(mix(snowTone.shade, wild.lit, 0.5)));
  addTint(bounded('glacier-crown', onLand((i, j) => Math.min(.175 - heat(i, j), elevation(i, j) - .72))),
    () => opaque(wildIce));
  const ridge = layer(map, Layer.Ridge);
  addTint(bounded('mountain', onLand((i, j) => Math.min(ridge(i, j), f(land(i, j) - f(0.1))))), tone(Terrain.Mountain));
  const limestone = (i: number, j: number) => Math.min(land(i, j) - .1, heat(i, j) - .25, .62 - heat(i, j), ridge(i, j));
  addTint(bounded('limestone', (i, j) => Math.min(limestone(i, j), ridge(i, j) - .11)),
    (k) => opaque(mix(palette.bone.shade, isAsh(k) ? palette.ashDrift.shade : rime.shade, k.snow * .5)));
  addTint(bounded('limestone-crest', (i, j) => Math.min(limestone(i, j), ridge(i, j) - .185)),
    (k) => opaque(mix(palette.bone.lit, isAsh(k) ? palette.ashDrift.lit : rime.lit, k.snow)));
  addTint(bounded('basalt-bank', onLand((i, j) => Math.min(heat(i, j) - .70, land(i, j) - .045))),
    (k) => opaque(mix(ash.lit, rime.shade, k.snow * .16)));
  const lava = (inset: number): Sample =>
    onLand((i, j) => f(lavaLevel(land(i, j), heat(i, j), ridge(i, j)) - f(inset)));
  addTint(bounded('outer-crust', lava(-0.12)), (k) => opaque(mix(ash.shade, snowTone.shade, f(k.snow * f(0.3)))));
  addTint(bounded('inner-crust', lava(-0.03)), () => opaque(mix(ash.shade, palette.void.shade, 0.5)));
  paintLava(iso, map, tints, lava, tone(Terrain.Lava), bounded, area);
  addTint(
    bounded('crest',
      onLand((i, j) =>
        Math.min(f(land(i, j) - f(0.1)), f(heat(i, j) - f(0.62)), f(ridge(i, j) - crestRidge)),
      ),
    ),
    tone(Terrain.Mountain),
  );
  // Freed fire country: the ash and the crust round the flows cool to dark rock and the first green takes hold
  // on it. What still runs molten stays.
  for (const region of map.purifiedLand ?? []) {
    const zone = {
      left: Math.max(area?.left ?? 0, Math.floor(region.x - region.radius)),
      top: Math.max(area?.top ?? 0, Math.floor(region.y - region.radius)),
      right: Math.min(area?.right ?? map.width(), Math.ceil(region.x + region.radius)),
      bottom: Math.min(area?.bottom ?? map.height(), Math.ceil(region.y + region.radius)),
    };
    if (zone.left >= zone.right || zone.top >= zone.bottom) continue;
    const key = `${region.x}-${region.y}-${region.radius}`,
      cooled: Sample = (i, j) => Math.min(
        land(i, j) - .045, heat(i, j) - .62, ridge(i, j) < 0 ? 1 : -1,
        -lavaLevel(land(i, j), heat(i, j), ridge(i, j)),
        regionRenewal(region, i / RESOLUTION, j / RESOLUTION) - .25,
      );
    addTint(bounded(`cooled-${key}`, cooled, 2, undefined, zone), () => opaque(palette.ash.lit));
    addTint(bounded(`cooled-green-${key}`, (i, j) => Math.min(
      cooled(i, j) - .04,
      regionRenewal(region, i / RESOLUTION, j / RESOLUTION) - .45,
      Math.sin(i * .21 + j * .13) * Math.sin(j * .17 - i * .09) + .12,
    ), 2, undefined, zone), tone(Terrain.Meadow, .62));
  }
  regionalGround('sand', onLand((i, j) => Math.min(.05 - land(i, j), beach(i, j) - .45)), Terrain.Sand);
  // Wet sand follows the generated beach as a narrow ribbon at the waterline.
  addTint(
    bounded('wet-sand', onLand((i, j) => Math.min(f(.018 - land(i, j)), f(beach(i, j) - .45)))),
    (k) => opaque(mix(groundColor(Terrain.Sand, 1, k), coast.shallows, .28)),
  );
  for (const level of [0.25, 0.5, 0.75])
    addTint(bounded(`shade-${level}`, onLand((i, j) => f(shade(i, j) - f(level)))), () => [255, 255, 240, 6]);
  const facing = (i: number, j: number) =>
    f(
      f(
        f(elevation(i + 2, j) - elevation(i - 2, j)) +
          f(f(0.35) * f(elevation(i, j + 2) - elevation(i, j - 2))),
      ) / 2,
    );
  for (const [step, lit] of [
    [0.012, true],
    [0.03, true],
    [0.012, false],
    [0.03, false],
  ] as const)
    addTint(bounded(`slope-${lit}-${step}`, onLand((i, j) => f((lit ? facing(i, j) : -facing(i, j)) - f(step)))), () =>
      lit ? [255, 250, 235, 18] : [12, 14, 26, 26],
    );
  const lake: Sample = (i, j) => Math.min(f(land(i, j) - f(0.12)), f(f(0.3) - elevation(i, j)));
  const spring: Sample = (i, j) => springWaterLevel(land(i, j), elevation(i, j), moisture(i, j));
  const water: Tint = (k) => opaque(groundColor(Terrain.Water, 2, k)),
    bank: Tint = (k) =>
      opaque(mix(groundColor(Terrain.Sand, 1, k), groundColor(Terrain.Water, 2, k), f(0.35)));
  addTint(
    bounded('lake-bank', (i, j) => f(lake(i, j) + f(0.025))),
    bank,
  );
  addTint(bounded('spring-bank', (i, j) => Math.min(lake(i, j) + .025, moisture(i, j) - springSaturation)),
    k => opaque(mix(groundColor(Terrain.Sand, 1, k, 1), freshwater.shallows, .24)));
  addTint(bounded('lake', lake), water);
  addTint(bounded('spring', spring), k => opaque(groundColor(Terrain.Water, 2, k, 0, true)));
  const deeper =
    (color: Rgb, frost: Rgb): Tint =>
    (k) =>
      opaque(mix(color, frost, f(f(0.55) * k.frost)));
  const depths = [[.03, 'bay'], [.08, 'offshore'], [.14, 'deep']] as const;
  depths.forEach(([depth, ink], index) => {
    const field = (i: number, j: number) => lake(i, j) - depth;
    for (const [shape, color, frost] of [
      [bounded(`lake-${depth}`, field), coast[ink], wildIce],
      [bounded(`spring-${depth}`, (i, j) => spring(i, j) - depth), freshwater[ink], rime.shade],
    ] as const) {
      if (!shape.commands.length) continue;
      tints.push({ shape, color: deeper(color, frost), stroke: false, drift: drift(Liquid.Water, .07, 9 + index, 11 + index) });
      iso.add(shape);
    }
  });
  addTint(
    bounded('lake-ice', (i, j) => Math.min(lake(i, j), f(f(0.2) - heat(i, j)))),
    tone(Terrain.Ice),
  );
  const river = map.river();
  const paintRiver = (half: (i: number) => number, color: Tint, motion?: Drift) => {
    const cut = bounded('land', land);
    if (!cut.commands.length) return;
    const shape = riverRibbon(river, half);
    tints.push({ shape, color, stroke: false, drift: motion });
    iso.add(shape.clip(cut.fill(255, 255, 255)));
  };
  paintRiver(i => river.width[i] / 2 + .22, bank);
  paintRiver(i => river.width[i] / 2, water);
  const inland = (p: Point) => {
    const pond = Math.min(f(map.value(Layer.Land, p) - f(0.12)), f(f(0.3) - map.value(Layer.Elevation, p)));
    return f(
      Math.max(0, Math.min(1, f(f(map.value(Layer.Land, p) - f(0.02)) / f(0.1)))) *
        Math.max(0, Math.min(1, f(-pond / f(0.03)))),
    );
  };
  for (const [share, ink, salt] of [[.55, 'bay', 15], [.25, 'offshore', 16]] as const)
    paintRiver(i => river.width[i] / 2 * share * inland(river.path[i]), deeper(coast[ink], wildIce),
      drift(Liquid.Water, .06, 7, salt));
  return tints;
}
export function tintGround(tints: Tinted[], climate: Climate): void {
  for (const tint of tints) {
    const color = tint.color(climate);
    if (tint.stroke) tint.shape.strokeFill(...color);
    else fill(tint.shape, color);
  }
}
export interface FieldTown {
  calendar(): { season: number };
  climate(): Climate;
  fields(): readonly { id?: number; outline: Point[]; tilled?: number; cropProgress?: number }[];
  buildings(): readonly { id?: number; built(): boolean; footprint(): { corners(): Point[] } }[];
}
const cropColors: Record<CropStage, { ground: Rgb; furrow: Rgb }> = {
  [CropStage.Tilling]: { ground: soilTone.shade, furrow: mix(soilTone.shade, palette.void.shade, 0.4) },
  [CropStage.Sowing]: { ground: soilTone.lit, furrow: soilTone.shade },
  [CropStage.Watering]: { ground: mix(soilTone.shade, dusk, 0.25), furrow: turf.shade },
  [CropStage.Tending]: { ground: turf.shade, furrow: turf.lit },
  [CropStage.Harvesting]: { ground: mix(soilTone.lit, thatch.lit, 0.3), furrow: thatch.lit },
};
/** Seed marks, paired leaves and ripe ears share one stroke per plot. */
function plantedRows(rows: ReturnType<typeof fieldRows>, outline: Point[], stage: CropStage, color: Rgb): ShapeNode {
  const marks = new ShapeNode(), { along, across, center, reach } = rows;
  const offsets = outline.map(p => sub(p, center));
  const lengths = offsets.map(p => p.x * along.x + p.y * along.y);
  const widths = offsets.map(p => p.x * across.x + p.y * across.y);
  const start = Math.min(...lengths), end = Math.max(...lengths);
  const first = Math.ceil((Math.min(...widths) + reach) * 2), last = Math.floor((Math.max(...widths) + reach) * 2);
  const spacing = Math.max(1, Math.ceil(Math.sqrt((end - start) * (last - first) / 130)));
  // In the isometric projection moving both map coordinates back raises the tip on screen.
  const height = stage === CropStage.Harvesting ? 0.20 : 0.12;
  for (let row = first; row <= last; row += spacing) {
    const middle = add(center, scale(across, row * 0.5 - reach));
    for (let s = start + (row % 2) * 0.24; s <= end; s += 0.58 * spacing) {
      const foot = add(middle, scale(along, s));
      if (stage === CropStage.Sowing || stage === CropStage.Watering) {
        const tip = add(foot, scale(along, stage === CropStage.Sowing ? 0.035 : 0.075));
        marks.moveTo(foot.x, foot.y).lineTo(tip.x, tip.y);
      } else {
        const x = foot.x, y = foot.y, h = height;
        marks.moveTo(x, y).cubicTo(x - h * .44, y - h * .32, x - h * .84, y - h * .98, x - h * .72, y - h * 1.12);
        marks.moveTo(x - h * .24, y - h * .2).cubicTo(x - h * .52, y - h * .22, x - h * .66, y - h * .32, x - h * .76, y - h * .44);
        if (stage === CropStage.Harvesting)
          marks.moveTo(x - h * .66, y - h * .83).lineTo(x - h * .62, y - h * .96);
      }
    }
  }
  return marks.strokeWidth(0.035).strokeCap('round').strokeFill(...color);
}
export function paintFields(iso: SceneNode, town: FieldTown): void {
  const winter = town.calendar().season === Season.Winter, snow = town.climate().snow;
  for (const field of town.fields()) {
    const stage = cropStage(field), colors = cropColors[stage],
      ground = mix(winter ? stone.shade : colors.ground, snowTone.shade, f(snow * f(0.85))),
      furrow = mix(winter ? mix(stone.shade, dusk, 0.3) : colors.furrow, mix(snowTone.shade, stone.shade, 0.3), f(snow * f(0.85)));
    const outline = field.outline,
      tilled = field.tilled ?? 1,
      rows = fieldRows(outline),
      plot = new ShapeNode();
    appendOutline(plot, outline);
    if (tilled >= 1) {
      fill(plot, opaque(ground));
      plot.strokeWidth(f(0.06)).strokeJoin('round').strokeFill(46, 34, 26);
    } else {
      // A staked plot: the ground shows through until the hoe has been over it.
      plot.fill(...palette.void.shade, 70);
      plot
        .strokeWidth(f(0.05))
        .strokeDash([f(0.18), f(0.12)])
        .strokeFill(214, 186, 120, 200);
    }
    iso.add(plot);
    if (field.id !== undefined)
      registerPick(plot, {
        ref: { kind: 'field', id: field.id },
        body: [plot],
        foot: centroid(outline),
        groundOutline: outline,
      });
    const { along, across, center: c, reach } = rows,
      front = f(reach * f(2 * tilled - 1)),
      clip = () => {
        const shape = new ShapeNode();
        appendOutline(shape, outline);
        shape.fill(255, 255, 255);
        return shape;
      };
    if (tilled > 0 && tilled < 1) {
      const soil = new ShapeNode(),
        corner = (offset: number, side: number) => add(add(c, scale(across, offset)), scale(along, side * reach));
      appendOutline(soil, [corner(-reach, -1), corner(-reach, 1), corner(front, 1), corner(front, -1)]);
      fill(soil, opaque(mix(soilTone.shade, snowTone.shade, f(snow * f(0.85)))));
      iso.add(new SceneNode().add(soil).clip(clip()));
    }
    const furrows = new ShapeNode();
    for (let offset = -reach; offset <= (tilled >= 1 ? reach : front); offset = f(offset + f(0.25))) {
      const mid = add(c, scale(across, offset)),
        a = sub(mid, scale(along, reach)),
        b = add(mid, scale(along, reach));
      furrows.moveTo(a.x, a.y).lineTo(b.x, b.y);
    }
    if (tilled >= 1) {
      const width = !winter && stage >= CropStage.Tending ? 0.12 : 0.06;
      furrows.strokeWidth(f(width)).strokeFill(...furrow);
    }
    else furrows.strokeWidth(f(0.06)).strokeFill(56, 42, 30);
    if (tilled > 0) {
      const planting = new SceneNode().add(furrows);
      if (!winter && stage > CropStage.Tilling) {
        const leaves: Rgb = stage === CropStage.Harvesting ? thatch.lit
          : stage === CropStage.Sowing ? soilTone.lit : turf.lit;
        planting.add(plantedRows(rows, outline, stage, mix(leaves, snowTone.shade, snow * 0.85)));
      }
      iso.add(planting.clip(clip()));
    }
  }
  for (const item of town.buildings()) {
    if (item.built()) continue;
    const corners = item.footprint().corners(),
      line = new ShapeNode();
    appendOutline(line, corners);
    line
      .strokeWidth(f(0.05))
      .strokeDash([f(0.18), f(0.12)])
      .strokeFill(214, 186, 120, 200);
    iso.add(line);
    const stakes = new ShapeNode();
    for (const p of corners) stakes.appendCircle(p.x, p.y, f(0.07), f(0.07));
    stakes.fill(...palette.wood.lit);
    if (item.id !== undefined)
      registerPick(line, {
        ref: { kind: 'building', id: item.id },
        body: [line, stakes],
        foot: centroid(corners),
        groundOutline: corners,
      });
    iso.add(stakes);
  }
}
export function coveredSights(seen: Sight[]): boolean[] {
  const covered = seen.map(() => false),
    indexed = seen.every(
      (s) =>
        Number.isFinite(s.center.x) &&
        Number.isFinite(s.center.y) &&
        Number.isFinite(s.radius) &&
        Math.abs(s.center.x) <= 1e6 &&
        Math.abs(s.center.y) <= 1e6 &&
        s.radius >= 0 &&
        s.radius <= 1e6,
    );
  if (!indexed) {
    for (let i = 0; i < seen.length; i++)
      for (let j = 0; j < seen.length && !covered[i]; j++)
        covered[i] =
          j !== i &&
          f(distance(seen[i].center, seen[j].center) + seen[i].radius) <= seen[j].radius &&
          (seen[j].radius > seen[i].radius || j < i);
    return covered;
  }
  const order = seen.map((_, i) => i).sort((a, b) => seen[b].radius - seen[a].radius);
  if (!order.length) return covered;
  const cell = (p: Point) => ({ x: Math.floor(f(p.x / 8)), y: Math.floor(f(p.y / 8)) }),
    buckets = new Map<string, number[]>(),
    previous: number[] = [],
    largest = seen[order[0]].radius;
  for (const i of order) {
    const s = seen[i],
      padding = f(
        f(1e-4) +
          f(f(4 * f(1.1920928955078125e-7)) * f(f(Math.abs(s.center.x) + Math.abs(s.center.y)) + largest)),
      ),
      reach = f(f(largest - s.radius) + padding);
    const low = cell(sub(s.center, { x: reach, y: reach })),
      high = cell(add(s.center, { x: reach, y: reach })),
      contains = (j: number) => f(distance(s.center, seen[j].center) + s.radius) <= seen[j].radius;
    if ((high.x - low.x + 1) * (high.y - low.y + 1) > 4096) covered[i] = previous.some(contains);
    else
      for (let y = low.y; y <= high.y && !covered[i]; y++)
        for (let x = low.x; x <= high.x && !covered[i]; x++)
          covered[i] = (buckets.get(`${x},${y}`) ?? []).some(contains);
    const key = cell(s.center),
      name = `${key.x},${key.y}`,
      bucket = buckets.get(name) ?? [];
    bucket.push(i);
    buckets.set(name, bucket);
    previous.push(i);
  }
  return covered;
}
export function paintFog(iso: SceneNode, map: TerrainMap, patches?: FogPatch[]): ShapeNode[] {
  if (patches) patches.length = 0;
  const veil = new ShapeNode().appendRect(-2, -2, f(map.width() + 4), f(map.height() + 4)).fill(0, 0, 0),
    sight = new SceneNode(),
    seen = map.sights(),
    covered = coveredSights(seen);
  for (let i = 0; i < seen.length; i++) {
    if (covered[i]) continue;
    const s = seen[i],
      radius = f(s.radius + 1),
      disc = sightDisc(radius).translate(s.center.x, s.center.y);
    sight.add(disc);
    patches?.push({ disc, sight: { center: s.center, radius } });
  }
  veil.mask(sight, 'inverseAlpha');
  iso.add(veil);
  return [veil];
}
