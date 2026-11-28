import { sagaPalette as saga } from '../../content/src/saga-palette';
import { boneRelief, fireSeam, iceShelf, landShift } from '../../engine/src/first-land';
import { project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import type { WorldMap } from '../../engine/src/world-map';
import { Layer, Terrain } from '../../engine/src/world-types';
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

/** Leave the brow, sockets and broken teeth clear of peaks that would rise in front of them. */
export function insideSkullBed(offsetX: number, offsetY: number): boolean {
  const x = offsetX / (.56 * skullWidth), y = offsetY / ((offsetY < 0 ? .21 : .19) * skullWidth);
  return x * x + y * y <= 1;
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
  let best: Point | null = null, score = Infinity;
  const landmarks = [map.camp(), map.hvergelmir(), ...map.dungeons().map(d => ({ x: d.origin.x + 1, y: d.origin.y + 1 }))];
  for (let y = Math.floor(.2 * h); y < .49 * h; y++) for (let x = Math.floor(.1 * w); x < .42 * w; x++) {
    const tile = map.at(x, y);
    if (tile.terrain !== Terrain.Mountain && tile.terrain !== Terrain.Ice) continue;
    const p = { x: x + .5, y: y + .5 };
    const across = p.x / w - p.y / h, along = p.x / w + p.y / h - 1;
    const cost = (across + .09 - shift) ** 2 + (along + .426) ** 2 + (tile.terrain === Terrain.Ice ? .0008 : 0);
    if (cost >= score || landmarks.some(l => {
      const gap = project(l.x - p.x, l.y - p.y);
      return Math.hypot(l.x - p.x, l.y - p.y) < 10 || (Math.abs(gap.x) < skullWidth / 2 + 82 &&
        gap.y > skullWidth * (.085 - 1 / contours.skull.aspect) - 22 && gap.y < skullWidth * .085 + 125);
    }) ||
        map.giant()?.covers(p) || map.volcano()?.covers(p) || tile.dungeon >= 0) continue;
    score = cost;
    best = p;
  }
  fossilSites.set(map, best);
  return best;
}

/** A formation belongs to the terrain at its foot. Excavating the tile removes the exposed rock. */
export function formationAt(map: WorldMap, x: number, y: number, peak?: Peak): Formation | undefined {
  if (!map.hasRegions()) return;
  const tile = map.at(x, y), kind = tile.terrain;
  if (tile.dungeon >= 0 || (kind !== Terrain.Mountain && kind !== Terrain.Ice && kind !== Terrain.Lava)) return;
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
/**
 * The skull hill: half buried, found rather than announced. A long dome with one brow ridge across it, a single
 * dark socket under the ridge and moss on its crown.
 */
function skullHill(at: Point, width: number): ShapeNode[] {
  const bottom = at.y + width * .085,
    on = (knots: readonly Knot[]): Knot[] => knots.map(([u, v, corner]) => [at.x + u * width / 2, bottom - v * width, corner]);
  return [
    lump(saga.boneShade, on([[-1, 0], [-.84, .15], [-.46, .29], [0, .335], [.5, .285], [.86, .13], [1, 0], [.5, -.05], [-.5, -.05]])),
    lump(saga.bone, on([[-.88, .11], [-.46, .29], [0, .335], [.44, .3], [.12, .245], [-.3, .2], [-.62, .1]])),
    lump(materialShade('turf'), on([[-.42, .29], [0, .338], [.5, .286], [.34, .262], [.08, .29], [-.16, .262]])),
    lump(material('turf'), on([[-.42, .29], [0, .338], [.3, .31], [.04, .305], [-.2, .275]])),
    lump(saga.deepBlood, on([[-.36, .112], [-.13, .13], [.03, .082], [-.03, .012], [-.27, 0], [-.4, .048]])),
    lump(saga.bone, on([[-.66, .112], [-.3, .185], [.1, .198], [.5, .145], [.6, .092], [.22, .128], [-.25, .118], [-.52, .07]])),
  ];
}
export function paintOutcrop(form: Outcrop, at: Point, width: number, flipped: boolean): ShapeNode[] {
  if (form === 'skull') return skullHill(at, width);
  const part = contours[form];
  const h = width / part.aspect, w = flipped ? -width : width, bottom = at.y + width * .085;
  return (Object.entries(part.inks) as [keyof typeof saga, Contours][]).map(([ink, loops]) => {
    const shape = new ShapeNode().fill(...saga[ink]).fillRule('evenOdd');
    appendInk(shape, loops, at.x - w / 2, bottom - h, w, h);
    return shape;
  });
}
