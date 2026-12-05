import { campfireScale, hearthStones, makeHearth } from './hearth-fire';
import { isAsh } from './ash-lies';
import { point, project, add, rotated, tileHalfWidth, type Point } from '../../engine/src/geometry';
import { f32, hash01 } from '../../engine/src/numeric';
import { Town } from '../../engine/src/town';
import { clearMarkOf } from '../../engine/src/town-clearing';
import { Traffic } from '../../engine/src/traffic';
import { Structure } from '../../engine/src/building-catalog';
import { Terrain, Layer, DungeonKind, isWater, World, type Dungeon } from '../../engine/src/world-types';
import type { Building } from '../../engine/src/town-models';
import type { Climate } from '../../engine/src/climate';
import { SceneNode, AnimationNode, type PaintNode, type Rgb } from './paint';
import { ellipse, glow, opaque, detach, mix } from './vector-paint';
import { worldGlimpse } from './realm-palette';
import { buildingAppearanceRevision, riseAnimation } from './building-assets';
import { WorldRendererState, builds, pool, type Pool, type Landmark, type Visual } from './world-renderer-state';
import { rowOf, drawRow, volcanoFootprint, registerDepth } from './world-depth';
import { Footprint } from '../../engine/src/geometry';
import { boughLeaves } from './world-tree-bough';
import { branchPlan, paintWorldTreeSteps } from './world-tree';
import { wreathArt } from './world-wreath';
import { boughGrowth, worldTreeFoot } from '../../engine/src/world-tree-bough';
import { lightVolcano, paintVolcano, paintSteam, volcanoHeight, volcanoSmoke } from './volcano-painter';
import { Flicker } from './light-flicker';
import { gateSprite, gateBody, gateBounds } from './gate-sprites';
import { gateSealed } from '../../engine/src/gate-seals';
import { gateActive, gateOrder } from '../../engine/src/gate-progression';
import { registerPick } from './world-pick-registry';
import { paintOrnaments } from './world-ground';
import { sprout, buildTreeRow, shapesBounds } from './world-trees';
import { outcropShapes, skullSite, skullWidth } from './first-land-scenery';
import { settlePeaks } from './mountain-peaks';
import { Rect } from '../../native-ui/src/types';
import { damagePaint } from './building-damage';
import { paintPastureFence, paintPastureGround } from './pasture-paint';
import { paintWallRuns } from './wall-paint';
import { castStanding } from './standing-shadows';
const arcaneWisp: Rgb = [130, 240, 220],
  violetWisp: Rgb = [200, 150, 255],
  warmLight: Rgb = [232, 150, 64];
const worldWisp = (world: World): Rgb => mix(worldGlimpse(world), [255, 244, 220], f32(0.45));
function renew(landmark: Landmark, key: bigint): boolean {
  if (landmark.paint && landmark.key === key) return false;
  landmark.paint = new SceneNode();
  landmark.key = key;
  return true;
}
export function addPool(s: WorldRendererState, p: Pool): void {
  if (p.glow) p.glowAt = p.glow.matrix;
  s.pools.push(p);
}
export function syncVisuals(s: WorldRendererState, town: Town, seconds: number): void {
  for (const [id, item] of s.visuals) {
    const b = town.building(id);
    if (
      b &&
      b.version === item.version &&
      b.center.x === item.center.x &&
      b.center.y === item.center.y &&
      b.angle === item.angle
    )
      continue;
    detach(s.objects, item.picture);
    s.visuals.delete(id);
  }
  for (const b of town.buildings()) {
    // Playing a merged building backwards must never bring its former buildings back.
    const old = s.visuals.get(b.id),
      stages =
        b.replaced.length && (old?.appearances.length === 1 || clearMarkOf(town, 'building', b.id))
          ? []
          : b.replaced,
      appearances = [
        buildingAppearanceRevision(b.kind),
        ...stages.map((stage) => buildingAppearanceRevision(stage.kind)),
      ];
    if (
      old &&
      appearances.length === old.appearances.length &&
      appearances.every((r, i) => r === old.appearances[i])
    )
      continue;
    const complete = !!old && old.frame >= old.layout.frames,
      fraction = old && old.layout.frames > 0 ? f32(old.frame / old.layout.frames) : 0,
      layout = riseAnimation(b.kind, b.variant, stages, b.angle),
      picture = new AnimationNode(layout.json);
    // Validate the replacement before releasing an accepted native animation.
    s.adapter.sync(picture);
    if (old) detach(s.objects, old.picture);
    const frame =
        s.sceneView && b.built()
          ? layout.frames
          : !b.built()
            ? f32(f32(b.progress * layout.frames) * f32(0.92))
            : complete
              ? layout.frames
              : f32(fraction * layout.frames),
      item: Visual = {
        picture,
        rise: picture,
        layout: { ...layout, json: '' },
        version: b.version,
        center: { ...b.center },
        angle: b.angle,
        appearances,
        start: seconds,
        frame,
      };
    picture.frame(Math.min(frame, f32(layout.frames - 1)));
    const corner = b.corner(),
      anchor = project(corner.x, corner.y);
    picture.translate(f32(anchor.x - layout.originX), f32(anchor.y - layout.originY));
    s.visuals.set(b.id, item);
  }
}
export function addVolcano(s: WorldRendererState, map: ReturnType<Town['map']>): void {
  const volcano = map.volcano()!;
  const heart = volcano.center(), footprint = volcanoFootprint(volcano),
    row = rowOf(footprint, s.rowBuildings.length),
    key = BigInt(map.seed()) | (BigInt(volcano.origin.x >>> 0) << 32n) | (BigInt(volcano.origin.y >>> 0) << 48n);
  if (renew(s.volcanoPaint, key))
    s.volcanoLight = paintVolcano(s.volcanoPaint.paint!, project(heart.x, heart.y), map.seed());
  const paint = s.volcanoPaint.paint!,
    corners = footprint.corners().map((p) => project(p.x, p.y)),
    left = Math.min(...corners.map((p) => p.x)) - 240,
    right = Math.max(...corners.map((p) => p.x)) + 240,
    top = Math.min(...corners.map((p) => p.y)) - volcanoHeight - volcanoSmoke - 200,
    bottom = Math.max(...corners.map((p) => p.y)) + 160;
  // Its cone, crater light and smoke stand within this box: off the screen it is left out of the scene.
  registerDepth(paint, footprint, 'landmark:volcano', new Rect(left, top, right - left, bottom - top));
  registerPick(paint, {
    ref: { kind: 'landmark', id: 1 }, body: [paint], foot: heart, groundOutline: footprint.corners(),
  });
  s.rowBuildings[row].add(paint);
  lightVolcano(s.lights, s.volcanoLight!);
  s.fireRow = row;
}
function addSkull(s: WorldRendererState, map: ReturnType<Town['map']>): void {
  const site = skullSite(map);
  s.skullRow = site ? rowOf(site, s.rowBuildings.length) : -1;
  if (!site) return;
  const key = (BigInt(Math.floor(site.y)) << 32n) | BigInt(Math.floor(site.x));
  if (renew(s.skullPaint, key)) {
    const paint = s.skullPaint.paint!, shapes = outcropShapes('skull', site, skullWidth, false);
    for (const shape of shapes) paint.add(shape);
    const footprint = new Footprint(site, skullWidth / (4 * tileHalfWidth), 0);
    registerDepth(paint, footprint, 'landmark:skull', shapesBounds(shapes));
    registerPick(paint, { ref: null, body: [paint], foot: site });
  }
  s.rowBuildings[s.skullRow].add(s.skullPaint.paint!);
}
const around = (a: Rect, b: Rect): Rect => {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return new Rect(x, y, Math.max(a.x + a.w, b.x + b.w) - x, Math.max(a.y + a.h, b.y + b.h) - y);
};
/** The campfire's ring of hearth stones, its flame and smoke, and its light at night, at the middle of its tile. */
function lightCampfire(s: WorldRendererState, map: ReturnType<Town['map']>, b: Building, here: SceneNode): PaintNode[] {
  const at = project(b.center.x, b.center.y),
    k = campfireScale;
  // Sized to the small people round it, its light and its ring of stones with it.
  const fireGlow = glow(at, 80 * k, 40 * k, [236, 140, 56], 50);
  s.lights.add(fireGlow);
  addPool(s, pool(at, 120 * k, 60 * k, [160, 96, 40], Flicker.Fire, fireGlow));
  const stones = hearthStones(here, at);
  const fire = makeHearth(here, at, b.center, `campfire:${b.id}`, true, hash01(map.seed(), b.id, 0, 902));
  s.hearths.push(fire);
  s.lastFlicker = -1;
  return [...stones, fire.outer!];
}
/** The ground's ornaments read only whether snow lies and whether autumn has thinned the flowers. */
const ornamentLook = (climate: Readonly<Climate>): bigint =>
  (BigInt(climate.snow > f32(0.3)) << 1n) | BigInt(climate.autumn > f32(0.5));
/** Paints the ground's ornaments again when what they show of the season has changed. */
export function settleOrnaments(s: WorldRendererState, map: ReturnType<Town['map']>, climate: Readonly<Climate>): void {
  const spring = map.hvergelmir(),
    springSeen = (s.mistLifted || map.revealed(spring)) && isWater(map.terrainAt(spring)),
    key = ornamentLook(climate) | (BigInt(springSeen) << 40n);
  if (key === s.ornamentLook) return;
  s.ornamentLook = key;
  paintOrnaments(s, map, climate);
}
/** The season's look of trees. */
function treeLook(climate: Readonly<Climate>): bigint {
  return (
    (BigInt(Math.trunc(f32(climate.autumn * 8))) << 1n) |
    (BigInt(Math.trunc(f32(climate.snow * 8))) << 5n) |
    (BigInt(isAsh(climate)) << 9n) |
    BigInt(climate.snow > f32(0.3))
  );
}
/**
 * Redraws one row's trees and rocks when they changed since it was drawn: on a rebuild, and alone when a single tree
 * or rock changed (`WorldMap.sceneryChanged`), so felling a tree does not rebuild every object on the map.
 */
export function refreshTreeRow(s: WorldRendererState, map: ReturnType<Town['map']>, climate: Readonly<Climate>, row: number): void {
  const tiles = map.tiles,
    width = map.width(),
    look = treeLook(climate);
  // Two 32-bit lanes of the row's trees and quarries over the look: a BigInt a tile cost milliseconds a rebuild.
  let low = Number(look & 0xffffffffn) | 0,
    high = Number(look >> 32n) | 0;
  for (let x = Math.max(0, f32(f32(row - map.height()) + 1)); x <= Math.min(row, f32(map.width() - 1)); x++) {
    const tile = tiles[(row - x) * width + x],
      value = tile.trees | (Number(tile.quarried) << 8);
    low = Math.imul(low ^ value, 0x01000193);
    high = Math.imul(high ^ value ^ (low >>> 16), 0x85ebca6b) + x;
  }
  const key = (BigInt(high >>> 0) << 32n) | BigInt(low >>> 0);
  if (key === s.treeKeys[row] && (map.miningRowRevision[row] ?? 0) <= s.miningRevision) return;
  const fresh = s.treeKeys[row] === -1n;
  s.treeKeys[row] = key;
  // Kept for a sweep of the season's look (`look-sweep.ts`): a rebuild before the sweep reaches the row keeps its look.
  s.rowLook[row] = Object.assign(Object.create(Object.getPrototypeOf(climate)) as Climate, climate);
  if (s.treeCounts.length !== f32(map.width() * map.height())) s.treeCounts = new Uint8Array(f32(map.width() * map.height()));
  for (let x = Math.max(0, f32(f32(row - map.height()) + 1)); x <= Math.min(row, f32(map.width() - 1)); x++) {
    const cell = f32(f32(f32(row - x) * map.width()) + x),
      now = map.at(x, f32(row - x)).trees;
    if (!fresh && !s.editorView)
      for (let index = s.treeCounts[cell]; index < now; index++) sprout(s, map, climate, x, f32(row - x), index, row);
    s.treeCounts[cell] = now;
  }
  buildTreeRow(s, map, climate, row);
}
export function buildObjects(s: WorldRendererState, town: Town, climate: Readonly<Climate>): void {
  for (const _ of buildObjectSteps(s, town, climate));
}
/** `buildObjects` a row at a time, so a first drawing can be built over several frames. */
export function* buildObjectSteps(s: WorldRendererState, town: Town, climate: Readonly<Climate>): Generator<void, void> {
  settlePeaks(town.map(), town.realmGate >= 0 ? town.realmArea : null);
  s.lights.remove();
  s.effects.remove();
  s.pools = [];
  s.pulses = [];
  s.worldTree = null;
  s.worldTreeRow = -1;
  s.fireRow = -1;
  s.wisps = [];
  s.wispPaints = [];
  s.hearths.length = 0;
  const map = town.map(),
    count = f32(f32(map.width() + map.height()) - 1);
  if (!s.rows.length) {
    for (let row = 0; row < count; row++)
      for (const list of [s.rowBuildings, s.rowLamps, s.rowTrees, s.rows]) {
        const scene = new SceneNode();
        list.push(scene);
      }
    s.treeKeys = Array(count).fill(-1n);
    s.rowCanopies = Array.from({ length: count }, () => []);
    s.treeBounds = Array.from({ length: count }, () => new Rect());
  }
  for (const scene of s.rowBuildings) scene.remove();
  addSkull(s, map);
  const buildingRows: Building[][] = Array.from({ length: count }, () => []),
    dungeonRows: Dungeon[][] = Array.from({ length: count }, () => []);
  for (const b of town.buildings()) {
    if (!builds(s, Math.floor(b.center.x), Math.floor(b.center.y))) continue;
    buildingRows[drawRow(map, b.footprint(), count)].push(b);
    if (b.kind === Structure.ChickenCoop || b.kind === Structure.Cowshed) {
      paintPastureGround(s.farmland, b);
      paintPastureFence(s.rowBuildings, b);
    }
  }
  paintWallRuns(s.rowBuildings, town.buildings().filter((b) => builds(s, Math.floor(b.center.x), Math.floor(b.center.y))));
  // Without fog of war what stands on the map is drawn from the start, found or not yet found.
  for (const site of map.dungeons())
    if (!site.retired && (site.discovered || s.mistLifted) && builds(s, site.origin.x, site.origin.y))
      dungeonRows[Math.min(f32(count - 1), f32(f32(site.origin.x + site.origin.y) + 2))].push(site);
  // The World Tree stands where its foot is drawn, a little off the old anchorage toward the founding shore.
  const treeFoot = worldTreeFoot(map),
    treeFootprint = treeFoot && new Footprint(treeFoot, 1.5, 0),
    giantRow = treeFootprint ? rowOf(treeFootprint, count) : -1,
    volcano = map.volcano(),
    volcanoRow = volcano && (s.mistLifted || map.revealed(volcano.center())) ? rowOf(volcanoFootprint(volcano), count) : -1,
    spring = map.hvergelmir(),
    springRow =
      (s.mistLifted || map.revealed(spring)) && isWater(map.terrainAt(spring))
        ? Math.min(f32(count - 1), f32(Math.trunc(spring.x) + Math.trunc(spring.y)))
        : -1;
  settleOrnaments(s, map, climate);
  // The wreath's pieces lie in the sea, each in the row of its tile: holders only, filled when first seen.
  s.wreath = s.editorView ? null : wreathArt(map, town.realmGate >= 0 ? town.realmArea : null, s.wreath);
  const wreathRows = new Map<number, number[]>();
  s.wreath?.pieces.forEach((piece, i) => {
    if (builds(s, Math.floor(piece.at.x), Math.floor(piece.at.y))) wreathRows.set(piece.row, [...(wreathRows.get(piece.row) ?? []), i]);
  });
  for (let row = 0; row < count; row++) {
    const here = s.rowBuildings[row];
    for (const i of wreathRows.get(row) ?? []) {
      const piece = s.wreath!.pieces[i];
      registerDepth(s.wreath!.holders[i], piece.at, `wreath:${i}`, piece.bounds);
      here.add(s.wreath!.holders[i]);
    }
    if (row === giantRow) {
      const heart = treeFoot!,
        growth = boughGrowth(town),
        leaves = boughLeaves(growth),
        key =
          BigInt(leaves) |
          (BigInt(growth.leaf) << 5n) |
          (BigInt(Math.round(heart.x * 4) >>> 0) << 8n) |
          (BigInt(Math.round(heart.y * 4) >>> 0) << 32n),
        place = key >> 8n;
      // Leaves that come while the player watches this map open slowly; a loaded game shows them grown.
      const shown = s.boughShown.place === place ? Math.min(s.boughShown.leaves, leaves) : -1;
      if (renew(s.worldTreePaint, key)) {
        s.worldTreeGrown = yield* paintWorldTreeSteps(
          s.worldTreePaint.paint!,
          project(heart.x, heart.y),
          growth,
          shown,
          Math.max(0, s.lastAnimate),
          branchPlan(map),
        );
        s.boughShown = { place, leaves };
      }
      s.worldTree = s.worldTreeGrown;
      registerDepth(s.worldTreePaint.paint!, treeFootprint!, 'landmark:world-tree');
      registerPick(s.worldTreePaint.paint!, {
        ref: { kind: 'landmark', id: 0 },
        body: s.worldTree!.solid,
        foot: heart,
        groundOutline: treeFootprint!.corners(),
      });
      here.add(s.worldTreePaint.paint!);
      s.worldTreeRow = row;
    }
    if (row === volcanoRow) addVolcano(s, map);
    if (row === springRow) {
      const deep = add(project(spring.x, spring.y), point(0, 30));
      s.lights.add(glow(deep, 170, 70, [188, 86, 92], 46));
      addPool(s, pool(deep, 180, 80));
    }
    for (const b of buildingRows[row]) {
      const here = new SceneNode(),
        visual = s.visuals.get(b.id)!;
      const body = visual.picture;
      s.rowBuildings[row].add(here);
      const fire = b.kind === Structure.Campfire && b.built(),
        drawn = new Rect(visual.picture.matrix[2], visual.picture.matrix[5], visual.layout.width, visual.layout.height),
        foot = project(b.center.x, b.center.y);
      // Its flame stands above its foot; the smoke and embers are particles of their own.
      registerDepth(here, b.footprint(), `building:${b.id}`, fire ? around(drawn, new Rect(foot.x - 10, foot.y - 20, 20, 24)) : drawn);
      here.add(body);
      here.add(damagePaint(s, b));
      visual.holder = here;
      visual.body = fire ? [body, ...lightCampfire(s, map, b, here)] : [body];
      registerPick(here, {
        ref: { kind: 'building', id: b.id },
        body: visual.body,
        foot: { ...b.center },
        groundOutline: b.footprint().corners(),
      });
      const middle = b.center;
      if (b.kind === Structure.ChickenCoop && b.built()) {
        const foot = add(middle, rotated(point(-.19, .72), b.angle)), nest = project(foot.x, foot.y);
        here.add(ellipse(nest, 5, 2.45, [164, 125, 69, 255]));
        here.add(ellipse(add(nest, point(0, -.45)), 3.8, 1.65, [111, 81, 55, 255]));
        visual.nestEggs = [point(-2.1, -.9), point(.45, -1.5), point(2.2, -.25), point(-.4, .2)].map((offset, i) => {
          const egg = ellipse(add(nest, offset), 1.25, 1.65, [252, 232, 187, 255]);
          here.add(egg.opacity(i < b.storedProduce ? 255 : 0));
          return egg;
        });
      }
      if (b.kind === Structure.Torch && b.built()) {
        const p = project(middle.x, middle.y);
        p.y = f32(p.y - 20);
        const halo = glow(p, 35, 20, [242, 153, 52], 70),
          flame = ellipse(p, f32(0.65), f32(1.8), [250, 181, 67, 255]);
        s.lights.add(halo);
        s.hearths.push(makeHearth(here, p, middle, `torch:${b.id}`, false, hash01(map.seed(), b.id, 0, 902)));
        here.add(flame);
        addPool(s, pool(project(middle.x, middle.y), 44, 25, [160, 94, 32], Flicker.Flame, halo, flame, p));
      }
      // Only campfires and torches light the night; no other building glows or casts a pool of light.
      if (b.built() && [Structure.MageTower, Structure.Portal].includes(b.kind)) {
        const tower = b.kind !== Structure.Shrine;
        for (let i = 0; i < 3; i++)
          s.wisps.push({
            foot: middle, center: project(middle.x, middle.y),
            color: tower ? violetWisp : arcaneWisp,
            radius: f32(18 + f32(i * 6)),
          });
      }
    }
    for (const site of dungeonRows[row]) {
      const here = new SceneNode(),
        index = map.dungeons().indexOf(site),
        sealed = gateSealed(town, index),
        homeward = site.kind === DungeonKind.Return && town.realmGate >= 0,
        world = map.destination(homeward ? map.dungeons()[town.realmGate] : site);
      s.rowBuildings[row].add(here);
      const dormant = !sealed && !homeward && !gateActive(town, index);
      const fires: Point[] = [];
      const pulse = gateSprite(here, s.lights, { site, world, sealed, dormant, last: gateOrder(town).at(-1) === index,
        breached: town.sieges[index]?.health === 0, onFlame: at => fires.push(at) });
      for (const [i, at] of fires.entries())
        s.hearths.push(makeHearth(here, at, point(site.origin.x + 1, site.origin.y + 1), `gate:${index}:${i}`, false, hash01(map.seed(), index, i, 904)));
      registerDepth(
        here,
        point(site.origin.x + 1, site.origin.y + 1),
        `dungeon:${site.origin.x}:${site.origin.y}`,
        gateBounds(here),
      );
      registerPick(here, {
        ref: { kind: 'dungeon', id: index },
        body: gateBody(here),
        foot: point(site.origin.x + 1, site.origin.y + 1),
        ellipse: { rx: 48, ry: 18 },
      });
      // A sealed gate is shut for good: no light, no pulse, no wisps.
      if (!pulse) continue;
      s.pulses.push(pulse);
      addPool(s, pool(project(f32(site.origin.x + 1), f32(site.origin.y + 1)), 90, 45));
      const tint = site.kind === DungeonKind.Return ? warmLight : worldWisp(world);
      for (let i = 0; i < 3; i++)
        s.wisps.push({
          foot: point(site.origin.x + 1, site.origin.y + 1),
          center: project(f32(site.origin.x + 1), f32(site.origin.y + 1)),
          color: tint,
          radius: f32(30 + f32(i * 10)),
        });
    }
    // Both passes over the row read the tiles straight: they run over the whole map on every rebuild.
    const tiles = map.tiles,
      width = map.width();
    for (
      let x = Math.max(0, f32(f32(row - map.height()) + 1));
      x <= Math.min(row, f32(map.width() - 1));
      x++
    ) {
      const y = f32(row - x),
        tile = tiles[y * width + x];
      if (tile.terrain !== Terrain.Sea || !tile.revealed || !builds(s, x, y) || hash01(map.seed(), x, y, 851) > f32(0.5)) continue;
      const pours = (lx: number, ly: number) =>
        lx >= 0 &&
        ly >= 0 &&
        map.at(lx, ly).terrain === Terrain.Lava &&
        map.value(Layer.Heat, point(f32(lx + f32(0.5)), f32(ly + f32(0.5)))) >= f32(1.5);
      if (pours(f32(x - 1), y) || pours(x, f32(y - 1)))
        paintSteam(
          here,
          project(f32(x + f32(0.35)), f32(y + f32(0.35))),
          (map.seed() ^ Math.imul(x, 73856093) ^ Math.imul(y, 19349663)) >>> 0,
        );
    }
    // A row the season's look has not reached yet is built in the look it shows (`look-sweep.ts`).
    refreshTreeRow(s, map, s.lookRows.has(row) ? (s.rowLook[row] ?? climate) : climate, row);
    yield;
  }
  for (const wisp of s.wisps) {
    const orb = new SceneNode()
      .add(ellipse(point(), 5, 5, opaque(wisp.color, 50)))
      .add(ellipse(point(), 2, 2, opaque(wisp.color)));
    s.effects.add(orb);
    s.wispPaints.push(orb);
  }
  yield;
  castStanding(s, town);
  s.buildingPools = s.pools.length;
  s.roadLights = new SceneNode();
  s.lights.add(s.roadLights);
}
export function buildRoadLights(
  s: WorldRendererState,
  _town: Town,
  _traffic: Traffic,
  force: boolean,
): boolean {
  if (!force && !s.lamps.length) return false;
  for (const row of s.rowLamps) row.remove();
  s.roadLights.remove();
  s.lamps = [];
  s.pools.length = s.buildingPools;
  return true;
}
