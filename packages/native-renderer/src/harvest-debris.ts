// What flies off work: a few pieces of what a mallet or a shovel works on, chips off a struck stone, splinters off a
// chopped trunk and the leaves its crown sheds. All of it particles (`particles/particle-recipes.ts`: `work-chip`,
// `work-puff`, `stone-chip`, `splinter`, `shed-leaf`).
import type { Climate } from '../../engine/src/climate';
import { Product, structureSpec } from '../../engine/src/building-catalog';
import { hammerTiming } from '../../engine/src/work-timing';
import { project, type Point } from '../../engine/src/geometry';
import { harvestProduct } from '../../engine/src/harvest-material';
import * as mining from '../../engine/src/mining';
import { hash01 } from '../../engine/src/numeric';
import { TreeWorkKind, type TreeWorkEvent } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { depositColors, stoneStageScale } from './mining-stone';
import type { Matrix } from './paint';
import { burstAt } from './particles/particle-emitters';
import { namedTone, toneOf } from './particles/particle-tones';
import { treeCrown, treeAt, TreeKind } from './tree-painter';
import { mix } from './vector-paint';
import { leafColors } from './wind-leaves';
import type { WorldRendererState } from './world-renderer-state';

/** How long after its contact a stroke of building may still throw its pieces. */
export const dustSeconds = 0.32;
/**
 * The dust of building, rationed: the user found the old cloud too much (2026-11-30). A crew's strokes share one site,
 * so its puffs are kept to about `puffs` a period of the hammer whatever the crew, and its pieces to `pieces` a stroke
 * once more than `small` work there; one stroke in the crew's turn is chosen by `hash01`.
 */
export const workDustRules = { puffs: 2, small: 3, pieces: 1 };
const serialOf = (event: TreeWorkEvent) => Number(BigInt.asUintN(32, event.serial));
/** What the stroke works: earth for a road, else the timber or the stone of the site, by its share of the cost. */
function workedMaterial(town: Town, event: TreeWorkEvent, seed: number): 'earth' | 'wood' | 'stone' {
  if (event.road) return 'earth';
  const site = town.building(town.person(event.person)?.taskSite ?? -1),
    cost = site ? structureSpec(site.kind).cost : null,
    wood = (cost?.wood ?? 1) + (cost?.planks ?? 0),
    stone = (cost?.stone ?? 0) + (cost?.cutStone ?? 0);
  return hash01(seed, event.person, 0x5701) * (wood + stone) < stone ? 'stone' : 'wood';
}
/** How many strokes of the same work have landed within one hammer's period before this one: its crew at work. */
function crewOf(town: Town, event: TreeWorkEvent): number {
  const site = town.person(event.person)?.taskSite ?? -1;
  let crew = 0;
  for (const other of town.treeEvents())
    if (other.kind === TreeWorkKind.Hammer && Math.abs(other.at - event.at) < hammerTiming.period && !!other.road === !!event.road &&
      (event.road ? Math.hypot(other.worker.x - event.worker.x, other.worker.y - event.worker.y) < 4 : town.person(other.person)?.taskSite === site))
      crew++;
  return Math.max(1, crew);
}
const cuts = { earth: 'fleck', wood: 'splinter', stone: 'facet' } as const;
const materials = { earth: 'soil', wood: 'wood', stone: 'stone' } as const;
/** A mallet or a shovel at its contact: a few small pieces of what it works, and now and then a short low puff. `at`
 * is the pixel where the tool meets it, `foot` the worker's ground point, `side` the way it faces. */
export function constructionDust(s: WorldRendererState, town: Town, at: Point, foot: Point, side: number, event: TreeWorkEvent): void {
  const base = project(foot.x, foot.y),
    seed = (serialOf(event) * 31 + event.cell) >>> 0,
    crew = crewOf(town, event),
    material = workedMaterial(town, event, seed),
    tone = materials[material],
    burst = { foot, dx: at.x - base.x, dy: at.y - base.y, seed, at: event.at },
    big = crew > workDustRules.small;
  burstAt(s, town, 'work-chip', {
    ...burst,
    angle: -Math.PI / 2 - side * 0.5,
    tones: [namedTone(tone)],
    toneB: namedTone(`${tone}.shade`),
    ground: base.y + 1,
    change: { shape: cuts[material], count: big ? workDustRules.pieces : 3, ...(material === 'stone' ? { size: [0.7, 1] } : {}) },
  });
  if (hash01(seed, event.person, 0x9f1) * crew < workDustRules.puffs)
    burstAt(s, town, 'work-puff', {
      ...burst,
      dy: burst.dy + (event.road ? 0 : 3),
      angle: side > 0 ? Math.PI : 0,
      tones: [namedTone(event.road ? 'soil.shade' : 'bone.shade')],
      toneB: namedTone(event.road ? 'soil' : 'bone'),
    });
}

/** Chips off a struck stone, from the face the pick struck: a wider scatter for the last blow. */
function stoneChips(s: WorldRendererState, town: Town, foot: Point, size: number, side: number, final: boolean, fracture: boolean, product: Product, basalt: boolean, seed: number, at: number): void {
  const stone = depositColors(product, basalt),
    lit = toneOf(mix(stone.lit, [224, 216, 207], 0.37)),
    seam = stone.seam ? toneOf(mix(stone.seam, [224, 216, 207], 0.37)) : lit;
  burstAt(s, town, 'stone-chip', {
    foot, dx: -side * size * 0.48, dy: -size * (side > 0 ? 0.6 : 0.45), angle: -Math.PI / 2 - side * 0.7, seed, at,
    tones: [seam, lit, lit], toneB: toneOf(stone.shade), ground: project(foot.x, foot.y).y + 2,
    change: {
      count: final ? 7 : 4,
      speed: final ? [55, 100] : [45, 75],
      size: fracture ? [0.83, 1.45 + size * 0.075] : final ? [0.83, 1.45] : [0.67, 1.29],
    },
  });
}

/** Splinters off a chopped trunk and the leaves its crown sheds (more on its fall); a snag sheds no leaves. */
function shakenTree(s: WorldRendererState, town: Town, climate: Readonly<Climate>, event: TreeWorkEvent, x: number, y: number, side: number, final: boolean, wind: Matrix, seed: number): void {
  const map = town.map(),
    tree = treeAt(map, x, y, event.index),
    base = project(tree.foot.x, tree.foot.y),
    vary = (piece: number, salt: number) => hash01(map.seed(), event.cell, seed, piece * 16 + salt);
  burstAt(s, town, 'splinter', {
    foot: tree.foot, dx: -side * tree.size * 2.2, dy: -tree.size * 1.2, angle: side > 0 ? Math.PI : 0, seed, at: event.at,
  });
  const count = tree.kind === TreeKind.Snag ? 0 : (final ? 5 : 2) + Math.floor(2 * vary(0, 0)),
    crown = treeCrown(tree),
    spruce = tree.kind === TreeKind.SnowySpruce;
  for (let i = 0; i < count; i++) {
    const branch = i % 2 ? -side : side,
      bx = base.x + branch * crown.halfWidth * (0.09 + 0.37 * vary(i, 2)),
      by = base.y - 5 * tree.size - crown.height * (0.27 + 0.4 * vary(i, 3)),
      start = { x: wind[0] * bx + wind[1] * by + wind[2], y: wind[3] * bx + wind[4] * by + wind[5] },
      colors = leafColors(spruce ? 0 : climate.autumn, vary(i, 1), tree.shoreLife),
      travel = branch * (8 + 17 * vary(i, 7)) + 32 * climate.wind,
      life = 1.23 + 0.43 * vary(i, 5),
      size = (spruce ? 0.54 : 0.68) + 0.4 * vary(i, 9);
    burstAt(s, town, 'shed-leaf', {
      foot: tree.foot, dx: start.x - base.x, dy: start.y - base.y, angle: 0, seed: seed + i,
      at: event.at + 0.035 + 0.026 * i + 0.035 * vary(i, 4), ground: base.y + 1 + 3 * vary(i, 6),
      tones: [toneOf(colors.face)], toneB: toneOf(colors.fold),
      change: { speed: travel, life, size },
    });
  }
}

/** What a chop or a blow of the pick throws off: `side` is the side the worker stands on (1 right). */
export function harvestDebris(s: WorldRendererState, town: Town, climate: Readonly<Climate>, event: TreeWorkEvent, side: number, final: boolean, wind: Matrix): void {
  const map = town.map(),
    x = event.cell % map.width(),
    y = Math.floor(event.cell / map.width()),
    seed = serialOf(event);
  if (event.kind === TreeWorkKind.Chop) return shakenTree(s, town, climate, event, x, y, side, final, wind, seed);
  const foot = mining.position(x, y),
    product = harvestProduct(map, x, y, true),
    // Fragments leave the face that the pick struck, just before that piece broke off.
    struckStage = final ? 3 : event.stoneStage !== undefined ? event.stoneStage - 1 : (map.at(x, y).miningStage ?? 0),
    size = mining.size(map, x, y) * (product === Product.Stone ? stoneStageScale(struckStage) : 1);
  stoneChips(s, town, foot, size, side, final, event.stoneStage !== undefined, product, map.basaltCell === event.cell, seed, event.at);
}
