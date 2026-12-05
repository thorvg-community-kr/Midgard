// Retained WebCanvas world rendering with ground-baseline object ordering and cached geometry.
import { litClimate } from './evening-light';
import { ashEnding, coverClimate, isAsh } from './ash-lies';
import { Camera, point, project, tileHalfHeight, type Point } from '../../engine/src/geometry';
import { f32 as f } from '../../engine/src/numeric';
import { Preview } from '../../engine/src/game-tools';
import { VisibilityMap } from '../../engine/src/visibility-map';
import type { Town } from '../../engine/src/town';
import type { Climate } from '../../engine/src/climate';
import type { Traffic } from '../../engine/src/traffic';
import type { Building } from '../../engine/src/town-models';
import type { Strike } from '../../engine/src/thunderstorm';
import type { TileRegion } from './render-types';
import { WorldRendererState, type TileBox } from './world-renderer-state';
import { WorldPicker } from './world-picking';
import type {
  PickBounds,
  SelectionGeometry,
  WorldHit,
  WorldObjectRef,
  GroundSelectionMarker,
} from './world-picking-types';
import { GroundSelection } from './ground-selection';
import { hasResourceHits, resetResourceHits, updateResourceHits } from './resource-hit';
import { updateResourceMagnet } from './resource-magnet';
import { buildingMoments } from './building-moments';
import { groundLoadThumps } from './ground-load-thumps';
import { buildingCatalogGeneration } from './building-assets';
import { resize, fitToView, paintMapName, buildPreview, updateGroundChunks } from './world-ground';
import { openSeaAt, paintGround, tintGround, paintFields } from './terrain-painter';
import { ShapeNode } from './paint';
import { GroundViewport } from './ground-viewport';
import { GroundBake } from './ground-bake';
import { paintBeyond } from './land-beyond';
import { contourJobs } from './ground-contours';
import { warmCloudField } from './cloud-mottle';
import { bounded } from '../../engine/src/play-area';
import { paintRoads } from './road-painter';
import { moveWater } from './water-motion';
import { lightCrater, lavaPatches, updateLava } from './lava-motion';
import { SceneNode } from './paint';
import { syncVisuals, buildObjectSteps, buildRoadLights, addVolcano, refreshTreeRow, settleOrnaments } from './world-objects';
import { beginLookSweep, sweepLook } from './look-sweep';
import { spareMonsterPictures } from './monster-cards';
import { showTreeCards } from './tree-cards';
import { buildDarkness, updateVision, warmEverywhere } from './world-vision';
import { cullTrees, swayTrees, updateFelling, updateGrowth } from './world-trees';
import { WindLeaves } from './wind-leaves';
import { moveAgents, markDamage } from './world-people';
import { resetSproutRows } from './world-sprouts';
import { updateThor } from './world-thor';
import { updateCombatPresentation, viewTrauma, worldShake } from './combat-presentation';
import { clearParticles, drawParticles } from './particles/particle-draw';
import { updateSnowTrails } from './snow-trails';
import { liveParticles, particlesOf } from './particles/particle-system';
import { burstAt } from './particles/particle-emitters';
import { odinOf } from '../../engine/src/odin-identity';
import { animate } from './world-animation';
import { paintStorm } from './world-weather';
import { boughLeaves } from './world-tree-bough';
import { worldTreeHeight } from './world-tree';
import { tintWaterLines, waterCalm } from './branch-shape';
import { cullWreath } from './world-wreath';
import { sealProgress } from '../../engine/src/gate-seals';
import { boughGrowth } from '../../engine/src/world-tree-bough';
import { volcanoHeight, volcanoSmoke } from './volcano-painter';
import { worldPhases } from './world-phases';
import { clearShadows } from './cast-shadows';
import { lightShadows } from './standing-shadows';
import { clearFires, lightFires, occludeFires } from './fire-light';
import { sortWorldObjects, footprintBaseline, baselineDepthAt, viewRect } from './world-depth';

const samePoint = (a: Point, b: Point) => a.x === b.x && a.y === b.y;
const samePreview = (a: Preview, b: Preview): boolean =>
  a.kind === b.kind &&
  a.closed === b.closed &&
  a.brush === b.brush &&
  a.active === b.active &&
  a.valid === b.valid &&
  a.zoom === b.zoom &&
  samePoint(a.cursor, b.cursor) &&
  a.outline.length === b.outline.length &&
  a.outline.every((p, i) => samePoint(p, b.outline[i])) &&
  a.road.length === b.road.length &&
  a.road.every(
    (p, i) =>
      samePoint(p.point, b.road[i].point) && samePoint(p.in, b.road[i].in) && samePoint(p.out, b.road[i].out),
  );
const intersects = (a: TileRegion, b: TileRegion) =>
  a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;

export { worldPhases };
const terrainSettle = 0.15;
const nightVignetteOpacity = 162;
/** What of the season's look the ground and the scenery are built in. */
const lookKey = (climate: Readonly<Climate>): number =>
  Math.trunc(f(climate.summer * 8)) |
  (Math.trunc(f(climate.autumn * 8)) << 4) |
  (Math.trunc(f(climate.snow * 10)) << 8) |
  (Math.trunc(f(climate.frost * 4)) << 12) |
  (Number(isAsh(climate)) << 15);
export class WorldRenderer extends WorldRendererState {
  private purifiedCount = 0;
  private groundViewport?: GroundViewport;
  private groundBake?: GroundBake;
  private beyondViewport?: GroundViewport;
  private framesSinceCollection = 0;
  /** A rebuild's leftovers wait for the next frame's sweep. */
  private sweepNext = false;
  private readonly picker = new WorldPicker(this);
  private readonly groundSelection = new GroundSelection(this);
  private readonly windLeaves = new WindLeaves();
  private pickedTown: Town | null = null;
  /**
   * The ending's tones (`epilogue.ts` in the app): the sea turned blue (0 to 1, from the shore out), the browned land
   * come to life (0 to 1) and how many of the land beyond's dim steps have lifted, the nearest first. Set in a few flat
   * steps, so the ground is only re-tinted, never repainted, and only when one changes.
   */
  ending = { sea: 0, land: 0, beyond: 0 };
  /** The trauma behind this frame's shake (`viewTrauma`), for the phone's pulse. */
  trauma = 0;
  private endingKey = '';
  private readonly beyondAlpha = new WeakMap<ShapeNode, number>();
  /** The climate the ground is tinted with: the town's, with the ending's tones. */
  private groundClimate(climate: ReturnType<Town['climate']>) {
    const { sea, land } = this.ending;
    return sea || land ? { ...climate, seaCalm: sea, landCalm: land } : climate;
  }
  /** Re-tints the ground and lifts the steps beyond when the ending's tones have changed. */
  private applyEnding(climate: ReturnType<Town['climate']>): void {
    const { sea, land, beyond } = this.ending,
      // A resize fills the backdrop again and a repaint of the ground lays the steps beyond again: both re-apply.
      key = `${sea}|${land}|${beyond}|${this.viewWidth}|${this.viewHeight}|${this.beyond.children.length}|${this.groundTints.length}`;
    if (key === this.endingKey) return;
    this.endingKey = key;
    tintGround(this.groundTints, this.groundClimate(climate));
    // The World Tree's limbs and the wreath's lay their shadow and foam on the sea: they turn with it.
    if (waterCalm.value !== sea) {
      waterCalm.value = sea;
      if (this.worldTreePaint.paint) tintWaterLines(this.worldTreePaint.paint, sea);
      for (const holder of this.wreath?.holders ?? []) tintWaterLines(holder, sea);
    }
    this.background.fill(...openSeaAt(sea));
    let step = 0;
    for (const shape of this.beyond.children) {
      if (!(shape instanceof ShapeNode) || !shape.color) continue;
      if (!this.beyondAlpha.has(shape)) this.beyondAlpha.set(shape, shape.color[3]);
      const [r, g, b] = shape.color;
      shape.fill(r, g, b, step++ < beyond ? 0 : this.beyondAlpha.get(shape)!);
    }
  }
  pick(screen: Point): WorldHit | null {
    return this.picker.pick(screen);
  }
  querySelection(region: PickBounds): WorldHit[] {
    return this.picker.querySelection(region);
  }
  selectionGeometry(ref: WorldObjectRef): SelectionGeometry | null {
    return this.picker.selectionGeometry(ref);
  }
  setGroundSelection(markers: readonly GroundSelectionMarker[]): void {
    const previous = this.selection.children;
    const retired = this.groundSelection.set(this.picker.groundSelection(markers, this.pickedTown));
    this.adapter.sync(this.selection);
    if (retired) {
      const kept = new Set(this.selection.children);
      for (const marker of previous) if (!kept.has(marker)) this.adapter.discardOwned(marker);
    }
  }
  presented(dpr: number): void {
    if (Number.isFinite(dpr) && dpr > 0) this.pixelRatio = dpr;
    if (this.pickedTown) this.picker.presented(this.pickedTown, dpr);
  }
  invalidatePresentation(): void {
    this.picker.invalidate();
  }
  override dispose(): void {
    this.windLeaves.clear();
    resetResourceHits(this);
    clearParticles(this);
    this.picker.invalidate();
    this.pickedTown = null;
    super.dispose();
  }

  animating(): boolean {
    if (this.fallingTrees.length || this.growingTrees.length || hasResourceHits(this) || liveParticles(this)?.live) return true;
    for (const visual of this.visuals.values()) if (visual.frame < visual.layout.frames) return true;
    return false;
  }
  visible(at: Point): boolean {
    return this.currentVisibility.sample(at) >= 119;
  }
  invalidateMap(): void {
    this.windLeaves.clear();
    resetResourceHits(this);
    clearParticles(this);
    this.invalidatePresentation();
    for (const tree of this.fallingTrees) this.rows[tree.row]?.remove(tree.paint);
    this.fallingTrees = [];
    this.seenTreeEvent = 0n;
    for (const tree of this.growingTrees) this.rows[tree.row]?.remove(tree.paint);
    this.growingTrees = [];
    this.treeCounts = new Uint8Array();
    this.boughShown = { place: -1n, leaves: 0 };
    this.boughGrowth = -1;
    for (const landmark of [this.worldTreePaint, this.volcanoPaint, this.skullPaint]) {
      landmark.paint = undefined;
      landmark.key = -1n;
    }
    this.nameDirty = true;
    this.ground.remove();
    this.ground.opacity(255);
    this.groundViewport = undefined;
    this.groundBake = undefined;
    this.groundTints = [];
    this.beyond.remove();
    this.beyondViewport = undefined;
    this.beyondCamp = this.beyondMap = null;
    this.groundChunks = [];
    this.overviewChunks = [];
    this.detailedGround = this.overviewGround = null;
    this.groundWidth = this.groundHeight = 0;
    this.groundCover.remove();
    this.ornaments.remove();
    this.ornamentLook = -1n;
    for (const figure of this.figures.values()) {
      figure.row = -1;
      figure.last = point(-1, -1);
    }
    for (const beast of this.beasts.values()) beast.row = -1;
    resetSproutRows(this);
    this.objects.remove();
    clearShadows(this.castShadows);
    clearFires(this);
    this.rows = [];
    this.rowTrees = [];
    this.rowBuildings = [];
    this.rowLamps = [];
    this.treeKeys = [];
    this.lookRows.clear();
    this.rowLook = [];
    this.miningRevision = 0;
    this.treeBounds = [];
    this.rowCanopies = [];
    this.swaying = false;
    this.mist.remove();
    this.cloudMist.opacity(0);
    this.cloudMistPicture.source = undefined;
    warmEverywhere(this);
    this.fogged = false;
    this.mistPicture = null;
    this.mistAt = -1;
    this.mistKey = '';
    this.currentVisibility = new VisibilityMap();
    this.vision = [];
    this.groundSelection.clear();
    this.combat.remove();
    this.combatGround.remove();
    this.damageBack = this.damageLeft = null;
    this.revision = this.roadRevision = -1n;
    this.climateKey = -1;
  }
  /**
   * Builds only the scenery of these tiles from now on (null: the whole map); a change rebuilds the scenery, the
   * ground stays. For a view that does not move: the title.
   */
  buildOnly(region: TileBox | null): void {
    const was = this.region;
    if (was === region || (was && region && was.x0 === region.x0 && was.y0 === region.y0 && was.x1 === region.x1 && was.y1 === region.y1)) return;
    this.region = region ? { ...region } : null;
    this.treeKeys.fill(-1n);
    this.lookRows.clear();
    this.revision = this.roadRevision = -1n;
    this.ornamentLook = -1n;
    // The ground is painted again for the new region, and tinted for the season again.
    this.ground.remove();
    this.groundViewport = undefined;
    this.groundBake = undefined;
    this.groundTints = [];
    this.climateKey = -1;
    this.beyond.remove();
    this.beyondViewport = undefined;
  }
  /** Drops the figures, monsters, tree children and buildings kept by id, so no id of one town wears another's. */
  private forgetUnits(): void {
    for (const visual of this.visuals.values()) this.objects.remove(visual.picture);
    this.visuals.clear();
    this.figures.clear();
    this.beasts.clear();
    this.sprouts.clear();
  }
  invalidateTerrain(area: TileRegion): void {
    this.nameDirty = true;
    const whole =
      area.left <= 0 && area.top <= 0 && area.right >= this.groundWidth && area.bottom >= this.groundHeight;
    // A chunk's tile box is far larger than its screen rectangle; the edit's own
    // screen box, grown by the two tiles a chunk repaint reads around itself, leaves most alone.
    const reach = 2,
      left = (area.left - area.bottom - 2 * reach) * 32,
      right = (area.right - area.top + 2 * reach) * 32,
      top = (area.left + area.top - 2 * reach) * 16,
      bottom = (area.right + area.bottom + 2 * reach) * 16;
    this.terrainEditFocus = { x: (left + right) / 2, y: (top + bottom) / 2 };
    const touched = (bounds: { x: number; y: number; w: number; h: number }) =>
      bounds.x <= right && bounds.x + bounds.w >= left && bounds.y <= bottom && bounds.y + bounds.h >= top;
    for (const chunk of this.groundChunks)
      if (intersects(chunk.area, area) && (whole || touched(chunk.bounds))) {
        chunk.dirty = true;
        chunk.edited = !whole;
      }
    if (whole) for (const chunk of this.overviewChunks) chunk.dirty = true;
    const first = Math.max(0, area.left + area.top),
      last = Math.min(this.treeKeys.length, area.right + area.bottom);
    for (let row = first; row < last; row++) this.treeKeys[row] = -1n;
    this.revision = this.roadRevision = -1n;
    this.ornamentLook = -1n;
    this.terrainEditPending = true;
  }
  finishTerrainEdits(): void {
    if (this.groundChunks.filter((chunk) => chunk.edited).length < 32) return;
    for (const chunk of this.overviewChunks) chunk.dirty = true;
  }
  buildingDrawnAt(town: Town, at: Point): number {
    let found = -1,
      front = f(-1e30);
    for (const building of town.buildings()) {
      const item = this.visuals.get(building.id);
      if (!item?.picture) continue;
      let left = f(1e30),
        right = f(-1e30),
        bottom = f(-1e30);
      for (const corner of building.footprint().corners()) {
        const p = project(corner.x, corner.y);
        left = Math.min(left, p.x);
        right = Math.max(right, p.x);
        bottom = Math.max(bottom, p.y);
      }
      const corner = building.corner(),
        anchor = project(corner.x, corner.y),
        top = Math.min(f(anchor.y - item.layout.originY), bottom);
      if (at.x < left || at.x > right || at.y < top || at.y > bottom) continue;
      const baseline = footprintBaseline(building.footprint()),
        depth = baselineDepthAt(baseline, at.x);
      if (depth > front) {
        front = depth;
        found = building.id;
      }
    }
    return found;
  }
  buildingRoof(building: Building): Point | undefined {
    const item = this.visuals.get(building.id);
    if (!item?.picture) return undefined;
    const corner = building.corner(),
      anchor = project(corner.x, corner.y);
    return point(project(building.center.x, building.center.y).x, f(anchor.y - item.layout.originY));
  }
  lightning(next: Strike): void {
    this.strike = { ...next };
    this.struck = this.view.toWorld(
      point(f(next.across * this.viewWidth), f(next.down * this.viewHeight)),
      this.viewWidth,
      this.viewHeight,
    );
  }
  private ahead: Generator<void, void> | null = null;
  private builtAhead = false;
  /** The map's first drawing, built in steps: its ground's outlines, the clouds' field, then the ground and the rows. */
  private *firstDrawing(town: Town, seconds: number): Generator<void, void> {
    const map = town.map(),
      camp = bounded(town) ? map.camp() : null;
    for (const job of contourJobs(() => {
      paintGround(new SceneNode(), map, undefined, true);
      if (camp) paintBeyond(new SceneNode(), map, camp);
    })) {
      job();
      yield;
    }
    yield* warmCloudField();
    const climate = coverClimate(town);
    this.appearanceGeneration = buildingCatalogGeneration();
    this.revision = town.objectRevision();
    this.boughGrowth = boughLeaves(boughGrowth(town));
    yield* this.buildMap(town, climate, seconds, lookKey(climate));
    this.builtAhead = true;
  }
  /**
   * Builds the first drawing of a town not yet shown, `budget` milliseconds a call, so that the frame that first shows
   * it does only a frame's work (the new game made behind the saga, `scene-application.ts`). True once it is built.
   */
  prebuild(town: Town, camera: Camera, width: number, height: number, seconds: number, budget: number): boolean {
    if (this.pickedTown) return true;
    resize(this, width, height);
    this.view = new Camera(camera.x, camera.y, camera.zoom);
    fitToView(this);
    this.ahead ??= this.firstDrawing(town, seconds);
    const end = performance.now() + budget;
    do if (this.ahead.next().done) {
      this.pickedTown = town;
      return true;
    } while (performance.now() < end);
    return false;
  }
  private *buildMap(town: Town, climate: Climate, seconds: number, key: number): Generator<void, void> {
    syncVisuals(this, town, seconds);
    yield;
    if (!this.editorView && !this.groundTints.length) {
      const r = this.region;
      this.groundTints = paintGround(this.ground, town.map(), r ? { left: r.x0, top: r.y0, right: r.x1 + 1, bottom: r.y1 + 1 } : undefined);
      this.groundBake = new GroundBake(this.ground, new Set<object>([
        ...this.groundTints.filter((tint) => tint.drift).map((tint) => tint.shape),
        ...lavaPatches(this.ground).flatMap((patch) => [...patch.bands.map((band) => band.shape), patch.outline, patch.glow]),
      ]));
      this.groundViewport = new GroundViewport(this.ground, this.groundBake.group);
      yield;
      // In a game with bounds the land beyond the play area lies dim, it and all that stands on it.
      this.beyond.remove();
      this.beyondCamp = bounded(town) ? town.map().camp() : null;
      this.beyondMap = this.beyondCamp ? town.map() : null;
      if (this.beyondCamp)
        paintBeyond(this.beyond, town.map(), this.beyondCamp, r ? { left: r.x0, top: r.y0, right: r.x1 + 1, bottom: r.y1 + 1 } : undefined);
      this.beyondViewport = new GroundViewport(this.beyond);
    }
    if (key !== this.climateKey) {
      this.climateKey = key;
      tintGround(this.groundTints, this.groundClimate(climate));
    }
    this.farmland.remove();
    paintFields(this.farmland, town);
    yield;
    yield* buildObjectSteps(this, town, climate);
  }
  update(
    town: Town,
    traffic: Traffic,
    camera: Camera,
    width: number,
    height: number,
    seconds: number,
    preview: Preview,
    selected: readonly number[] = [],
    unitSeconds = seconds,
  ): void {
    // A drawing begun ahead is finished first.
    if (this.ahead) {
      for (const _ of this.ahead);
      this.ahead = null;
    }
    const count = town.world.purifiedLand.length;
    // A place purified while the player watches: gold fountains up over Odin.
    const purified = count > this.purifiedCount && this.pickedTown === town;
    // Another town (a save loaded into a running game, a map started): what is drawn by id was the old town's.
    const another = this.pickedTown !== null && this.pickedTown !== town;
    if (another) this.forgetUnits();
    if (another || count !== this.purifiedCount || (count > 0 && this.pickedTown !== town)) this.invalidateMap();
    this.purifiedCount = count;
    this.picker.beginFrame();
    this.pickedTown = town;
    resize(this, width, height);
    this.view = new Camera(camera.x, camera.y, camera.zoom);
    this.renderedAt = seconds;
    // The title's scene stands still: what moves by itself there runs on the frame clock.
    if (town.titleShowcase) particlesOf(this, town).standing = seconds;
    else if (liveParticles(this)) liveParticles(this)!.standing = null;
    fitToView(this);
    const shake = worldShake(this, town);
    this.trauma = viewTrauma(this, town);
    this.world.transform([
      camera.zoom,
      0,
      f(f(f(width / 2) - f(camera.x * camera.zoom)) + shake.x),
      0,
      camera.zoom,
      f(f(f(height / 2) - f(camera.y * camera.zoom)) + shake.y),
      0,
      0,
      1,
    ]);
    ashEnding.land = this.ending.land;
    const climate = litClimate(town);
    this.vignette.opacity(this.editorView ? 255 : Math.round(255 + (nightVignetteOpacity - 255) * climate.night));
    paintStorm(this, seconds, climate.night);
    const key = lookKey(climate);
    if (this.editorView) updateGroundChunks(this, town.map(), climate, key !== this.climateKey);
    if (this.terrainEditPending) {
      this.terrainEditPending = false;
      this.terrainEditedAt = seconds;
    }
    // Ground repaints follow the brush every frame; whole-map objects wait for it to pause.
    const settling = this.editorView && this.terrainEditedAt >= 0 && seconds - this.terrainEditedAt < terrainSettle;
    if (!settling) this.terrainEditedAt = -1;
    const generation = buildingCatalogGeneration(), revision = town.objectRevision(),
      // The World Tree takes leaf on deeds that move nothing else on the map.
      growth = boughLeaves(boughGrowth(town)),
      volcanoOnly = !settling && !this.editorView && this.fireRow < 0 && this.rows.length > 0 &&
        revision === town.volcanoRevision && revision === this.revision + 1n && growth === this.boughGrowth &&
        key === this.climateKey && generation === this.appearanceGeneration,
      // Only the season's look changed, on scenery already built: the ground is tinted again and the rows of trees,
      // peaks and rocks take the new look a few a frame (`look-sweep.ts`), nothing else is rebuilt.
      sweep = !settling && !this.editorView && key !== this.climateKey && this.climateKey !== -1 && this.rows.length > 0,
      objectsChanged =
        !settling && !volcanoOnly &&
        (revision !== this.revision ||
          growth !== this.boughGrowth ||
          (key !== this.climateKey && !sweep) ||
          generation !== this.appearanceGeneration);
    // What `prebuild` built ahead counts as built in this frame.
    const built = objectsChanged || this.builtAhead;
    this.builtAhead = false;
    const map = town.map(), miningChanged = !settling && map.miningRevision !== this.miningRevision;
    const roadsChanged = !settling && town.roadRevision() !== this.roadRevision;
    if (volcanoOnly) {
      addVolcano(this, town.map());
      this.revision = revision;
    }
    if (sweep) {
      beginLookSweep(this);
      this.climateKey = key;
      tintGround(this.groundTints, this.groundClimate(climate));
      settleOrnaments(this, town.map(), climate);
    }
    if (objectsChanged) {
      this.appearanceGeneration = generation;
      this.revision = revision;
      this.boughGrowth = growth;
      for (const _ of this.buildMap(town, climate, seconds, key));
    } else if (miningChanged && !built) {
      // A felled tree or a chipped rock changes its own scenery row, including the outlines used for picking and distant fog.
      map.miningRowRevision.forEach((revision, row) => {
        if (revision > this.miningRevision) refreshTreeRow(this, map, climate, row);
      });
    }
    if (!this.editorView) {
      sweepLook(this, map, climate);
      this.applyEnding(climate);
    }
    if (miningChanged) {
      this.miningRevision = map.miningRevision;
      // A felled tree or a quarried rock may have stood in a fire's light.
      if (!this.editorView) occludeFires(this, town);
    }
    if (roadsChanged) {
      this.roadRevision = town.roadRevision();
      this.roads.remove();
      paintRoads(this.roads, town.roads(), town.map());
    }
    if (built || roadsChanged || volcanoOnly) {
      const lightsChanged = (built || roadsChanged) && buildRoadLights(this, town, traffic, built);
      if (lightsChanged) {
        if (!this.editorView) {
          buildDarkness(this, town.map());
          occludeFires(this, town);
        }
        else {
          this.lastFlicker = -1;
          animate(this, town, 0);
        }
      } else if (volcanoOnly && this.darkVeil?.masking?.paint instanceof SceneNode)
        lightCrater(this, this.darkVeil.masking.paint);
      this.shownPreview = new Preview();
      this.shownPreview.zoom = -1;
    }
    worldPhases.mark?.('objects');
    if (!samePreview(preview, this.shownPreview)) {
      this.shownPreview = structuredClone(preview);
      buildPreview(this, preview);
    }
    moveWater(
      this,
      [this.groundTints, ...[...this.groundChunks, ...this.overviewChunks].filter((c) => c.scene.alpha).map((c) => c.tints)],
      seconds,
      climate,
      this.reducedMotion,
      camera.zoom,
    );
    worldPhases.mark?.('ground');
    if (!this.editorView) updateVision(this, town, seconds);
    paintMapName(this, town.map(), camera.zoom);
    updateLava(this, seconds, climate, this.reducedMotion, camera.zoom);
    cullTrees(this);
    if (this.wreath) cullWreath(this.wreath, town, viewRect(this), sealProgress(town).sealed);
    swayTrees(this, climate.wind, seconds);
    showTreeCards(this);
    if (this.editorView) {
      const top = f(camera.y - f(f(height / 2) / camera.zoom)),
        bottom = f(camera.y + f(f(height / 2) / camera.zoom));
      for (let i = 0; i < this.rows.length; i++) {
        const base = f((i + 1) * tileHalfHeight),
          reach =
            i === this.worldTreeRow
              ? f(worldTreeHeight + 6 * tileHalfHeight)
              : i === this.fireRow
                ? f(f(volcanoHeight + volcanoSmoke) + 12 * tileHalfHeight)
                : 140;
        const opacity = f(base + 32) >= top && f(base - reach) <= bottom ? 255 : 0;
        // The skull can reach into the view far above its row. Cull it by its own outline bounds.
        this.rowBuildings[i].opacity(i === this.skullRow ? 255 : opacity);
        this.rowLamps[i].opacity(opacity);
        this.rows[i].opacity(opacity);
      }
      for (const layer of [
        this.mist,
        this.darkness,
        this.warmth,
        this.clouds,
        this.overcast,
        this.precipitation,
      ])
        layer.opacity(0);
      warmEverywhere(this);
      if (this.sceneView) moveAgents(this, town, traffic, 0, selected);
    } else {
      worldPhases.mark?.('vision and trees');
      markDamage(this, town);
      // The title's scene is a still landscape: nobody is drawn in it (the user, 2026-11-29: "no units").
      if (!town.titleShowcase) moveAgents(this, town, traffic, unitSeconds, selected);
      worldPhases.mark?.('monsters');
      updateThor(this, town, unitSeconds);
      updateCombatPresentation(this, town, selected);
      worldPhases.mark?.('combat effects');
      updateFelling(this, town);
      updateGrowth(this, town, seconds);
      updateResourceHits(this, town);
      animate(this, town, seconds);
      buildingMoments(this, town);
      groundLoadThumps(this, town);
      this.windLeaves.update(this, town, climate, seconds);
      const odin = purified && !town.titleShowcase ? odinOf(town) : null;
      if (odin) burstAt(this, town, 'reward', { foot: odin.position, lift: 40, seed: count * 7919 });
      updateResourceMagnet(this, town);
      drawParticles(this, town);
      updateSnowTrails(this, town);
    }
    worldPhases.mark?.('animation');
    lightShadows(this, town);
    lightFires(this, litClimate(town).night);
    worldPhases.mark?.('shadows');
    this.groundViewport?.update(viewRect(this),
      this.mist.alpha === 255 && this.mistPicture ? this.mistField?.clearGround : undefined, camera.zoom);
    if (this.groundBake) {
      const view = viewRect(this);
      this.groundBake.update(
        { left: view.x, top: view.y, right: view.x + view.w, bottom: view.y + view.h },
        camera.zoom * (this.pixelRatio || 1),
        this.ground.alpha && !this.sceneView ? this.groundViewport?.whole : undefined,
        seconds,
      );
    }
    this.beyondViewport?.update(viewRect(this), undefined, camera.zoom);
    sortWorldObjects(this);
    worldPhases.mark?.('depth sort');
    this.adapter.sync(this.root);
    worldPhases.mark?.('sync');
    // A rebuild's leftovers are released on the next frame, so the rebuild and the sweep never share one.
    const rebuilt = objectsChanged || roadsChanged || volcanoOnly;
    if (rebuilt && !this.sweepNext && this.framesSinceCollection > 0) this.sweepNext = true;
    else if (this.sweepNext) {
      this.sweepNext = false;
      this.collectPaints();
    }
    // Otherwise a sweep waits for paints worth releasing, for a second to pass with any made since the last one,
    // or for ten seconds (what was only taken away).
    else if (
      rebuilt ||
      this.adapter.needsCollection() ||
      (++this.framesSinceCollection >= 60 && (this.adapter.madeSinceSweep > 0 || this.framesSinceCollection >= 600))
    )
      this.collectPaints();
    worldPhases.mark?.('collect');
  }
  private collectPaints(): void {
    this.framesSinceCollection = 0;
    // Native caches hold independent references even while their rows are culled.
    this.adapter.collect([
      this.root,
      ...spareMonsterPictures(),
      ...[...this.visuals.values()].map(v => v.picture),
      ...[...this.figures.values(), ...this.beasts.values(), ...this.sprouts.values()].map((v) => v.paint),
      ...[this.worldTreePaint.paint, this.volcanoPaint.paint, this.skullPaint.paint].filter((p) => p !== undefined),
    ]);
  }
}
