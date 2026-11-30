import { sagaPalette as saga } from '../../content/src/saga-palette';
import { boneRelief, fireSeam, iceShelf, landShift } from '../../engine/src/first-land';
import { reachableLand } from '../../engine/src/dungeon-sites';
import { placeOn } from '../../engine/src/place-order';
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { WorldMap } from '../../engine/src/world-map';
import { isWater, Layer, Terrain } from '../../engine/src/world-types';
import contours from './assets/first-land.json';
import { appendInk, type Contours } from './cutout-ink';
import type { Peak } from './mountain-peaks';
import { ShapeNode } from './paint';
import { lit as material, shade as materialShade } from '../../content/src/midgard-palette';
import { lump, type Knot } from './thought-parts';

export type Outcrop = keyof typeof contours;
type Formation = Exclude<Outcrop, 'skull'> | 'limestone' | 'buried';
const fossilSites = new WeakMap<WorldMap, Point | null>();
export const skullWidth = 672;
const skullHeight = skullWidth / contours.skull.aspect;

/** Leave the brow, sockets and broken teeth clear of peaks that would rise in front of them. */
export function insideSkullBed(offsetX: number, offsetY: number): boolean {
  const x = offsetX / (.56 * skullWidth), y = offsetY / ((offsetY < 0 ? .21 : .19) * skullWidth);
  return x * x + y * y <= 1;
}

/** A scout on the camp's land can see the front of the face even at night. */
function canVisitSkull(shore: Uint8Array, w: number, x: number, y: number): boolean {
  for (let dy = -2; dy <= 3; dy++) for (let dx = -2; dx <= 3; dx++) {
    if (dx + dy > 0 && dx * dx + dy * dy <= 9 && shore[(y + dy) * w + x + dx]) return true;
  }
  return false;
}

/** The broken cranium rests above the spine, on an existing shelf of stone. */
export function skullSite(map: WorldMap): Point | null {
  if (!map.hasRegions()) return null;
  const cached = fossilSites.get(map);
  if (cached !== undefined) {
    if (!cached || !map.inside(cached)) return null;
    const terrain = map.at(Math.floor(cached.x), Math.floor(cached.y)).terrain;
    return terrain === Terrain.Mountain || terrain === Terrain.Ice ? cached : null;
  }
  const w = map.width(), h = map.height(), shift = landShift(map.seed());
  let best: Point | null = null, score = Infinity, bestOnShelf = false;
  const shore = reachableLand(map, map.origin);
  const landmarks = [map.camp(), map.hvergelmir(), ...map.dungeons().map(d => ({ x: d.origin.x + 1, y: d.origin.y + 1 }))];
  for (let y = 2; y < h - 3; y++) for (let x = 2; x < w - 3; x++) {
    const tile = map.at(x, y);
    if (tile.terrain !== Terrain.Mountain && tile.terrain !== Terrain.Ice) continue;
    if (!canVisitSkull(shore, w, x, y)) continue;
    const p = { x: x + .5, y: y + .5 };
    const across = p.x / w - p.y / h, along = p.x / w + p.y / h - 1;
    // Both cheeks rest on the northern shelf where there is room. A small map may only have a nearer inland ridge.
    const onShelf = along <= 0 && [-4, -2, 2, 4].every(dx => !isWater(map.terrainAt({ x: p.x + dx, y: p.y - dx })));
    const cost = (across + .09 - shift) ** 2 + (along + .426) ** 2 + (tile.terrain === Terrain.Ice ? .0008 : 0);
    if (best && (onShelf === bestOnShelf ? cost >= score : !onShelf)) continue;
    if (landmarks.some(l => {
      const gap = project(l.x - p.x, l.y - p.y);
      return Math.hypot(l.x - p.x, l.y - p.y) < 10 || (Math.abs(gap.x) < skullWidth / 2 + 82 &&
        gap.y > -skullHeight - 52 && gap.y < 102);
    }) ||
        map.giant()?.covers(p) || map.volcano()?.covers(p) || placeOn(map.dungeons(), tile) >= 0) continue;
    score = cost;
    best = p;
    bestOnShelf = onShelf;
  }
  fossilSites.set(map, best);
  return best;
}

/** A formation belongs to the terrain at its foot. Excavating the tile removes the exposed rock. */
export function formationAt(map: WorldMap, x: number, y: number, peak?: Peak): Formation | undefined {
  if (!map.hasRegions()) return;
  const tile = map.at(x, y), kind = tile.terrain;
  if (placeOn(map.dungeons(), tile) >= 0 || (kind !== Terrain.Mountain && kind !== Terrain.Ice && kind !== Terrain.Lava)) return;
  const seed = map.seed(), p = { x: x + .5, y: y + .5 };
  const spacing = kind === Terrain.Mountain ? 4 : 6;
  const bx = Math.floor(x / spacing), by = Math.floor(y / spacing);
  const scattered = x % spacing === Math.floor(hash01(seed, bx, by, 909) * spacing) &&
    y % spacing === Math.floor(hash01(seed, bx, by, 910) * spacing);
  if ((!scattered && !peak) || map.giant()?.covers(p) || map.volcano()?.covers(p)) return;
  const across = p.x / map.width() - p.y / map.height(), along = p.x / map.width() + p.y / map.height() - 1;
  const shift = landShift(seed);
  if (kind === Terrain.Ice && iceShelf(across, along, shift) > .22) return 'ice';
  if (kind === Terrain.Lava && (fireSeam(across, along, shift) > .18 || map.value(Layer.Heat, p) > .86)) return 'vent';
  if (kind !== Terrain.Mountain || peak?.volcanic) return;
  const fold = boneRelief(across, along, shift);
  if (fold <= .28) return;
  const heat = map.value(Layer.Heat, p);
  if (heat < .22 || heat >= .62) return;
  // A third of the ribs that once broke the surface still do; the folds they stood on stay as landforms.
  if (peak?.summit && fold > .58 && hash01(seed, x, y, 914) > .77) return 'rib';
  if (scattered && fold > .45 && hash01(seed, x, y, 916) < .34) return 'rib';
  if (!peak) return;
  // Between the crests, the continuous limestone painted into the ground shows through.
  return peak.summit || hash01(seed, x, y, 915) < .24 ? 'limestone' : 'buried';
}

/** A long, rounded bedding plane runs up toward the nearest exposed rib. Both faces share the same crest. */
export function limestone(peak: Peak, west: boolean): ShapeNode[] {
  const at = project(peak.foot.x, peak.foot.y), w = peak.half * (west ? -1 : 1);
  const h = peak.height * (.64 + .13 * peak.rise), dip = peak.drop;
  const x = (u: number) => at.x + u * w, y = (v: number) => at.y - v * h;
  const edge = (s: ShapeNode) => s.moveTo(x(-1), at.y)
    .cubicTo(x(-.63), y(.23), x(-.19), y(.87), x(.29), y(.99))
    .cubicTo(x(.46), y(1.03), x(.75), y(.91), x(.79), y(.78));
  const face = edge(new ShapeNode()).cubicTo(x(.73), y(.38), x(.89), y(.15), x(1), at.y)
    .cubicTo(x(.57), at.y + dip, x(-.41), at.y + dip, x(-1), at.y).close().fill(...saga.boneShade);
  const crown = edge(new ShapeNode()).cubicTo(x(.39), y(.82), x(.19), y(.56), x(-.17), y(.34))
    .cubicTo(x(-.44), y(.17), x(-.73), y(.09), x(-1), at.y).close().fill(...saga.bone);
  return [face, crown];
}

/** Each cutout fits over the relief at its foot and joins the ordinary depth, fog and scenery batches. */
export function outcropShapes(form: Outcrop, foot: Point, width: number, flipped: boolean): ShapeNode[] {
  return paintOutcrop(form, project(foot.x, foot.y), width, flipped);
}
export function paintOutcrop(form: Outcrop, at: Point, width: number, flipped: boolean): ShapeNode[] {
  const part = contours[form];
  const h = width / part.aspect, w = flipped ? -width : width;
  const bottom = form === 'skull' ? at.y : at.y + width * .085;
  const x = at.x - w / 2, y = bottom - h;
  const layer = (ink: keyof typeof saga, loops: Contours) => {
    const shape = new ShapeNode().fill(...saga[ink]).fillRule('evenOdd');
    appendInk(shape, loops, x, y, w, h);
    return shape;
  };
  if (form === 'skull') {
    // The broken jaw is buried. Earth fills the far orbit, while the eye and nasal cavity stay hollow.
    const { cinder, boneShade, deepBlood: [eye, farEye, nose], bone } = contours.skull.inks;
    const on = (knots: readonly Knot[]): Knot[] => knots.map(([u, v]) => [x + u * w, y + v * h]);
    return [
      layer('cinder', cinder), layer('boneShade', boneShade), layer('deepBlood', [eye, nose]),
      layer('cinder', [farEye]), layer('bone', bone),
      lump(materialShade('turf'), on([[.36, .06], [.43, .026], [.48, .007], [.53, .001], [.59, .006], [.633, .023],
        [.596, .041], [.58, .059], [.568, .099], [.553, .108], [.56, .068], [.549, .047], [.51, .05], [.475, .043], [.422, .054]])),
      lump(material('turf'), on([[.36, .06], [.425, .027], [.481, .005], [.533, .001], [.584, .007],
        [.607, .016], [.565, .025], [.542, .039], [.511, .033], [.475, .033], [.437, .047]])),
    ];
  }
  return (Object.entries(part.inks) as [keyof typeof saga, Contours][]).map(([ink, loops]) => layer(ink, loops));
}
