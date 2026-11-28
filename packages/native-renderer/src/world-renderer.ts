// Retained WebCanvas world rendering with ground-baseline object ordering and cached geometry.
import { Camera, point, project, tileHalfHeight, type Point } from '../../engine/src/geometry';
import { f32 as f } from '../../engine/src/numeric';
import { Preview } from '../../engine/src/game-tools';
import { VisibilityMap } from '../../engine/src/visibility-map';
import type { Town } from '../../engine/src/town';
import type { Traffic } from '../../engine/src/traffic';
import type { Building } from '../../engine/src/town-models';
import type { Strike } from '../../engine/src/thunderstorm';
import type { TileRegion } from './render-types';
import { WorldRendererState } from './world-renderer-state';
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
import { buildingCatalogGeneration } from './building-assets';
import { resize, fitToView, paintMapName, buildPreview, updateGroundChunks } from './world-ground';
import { paintGround, tintGround, paintFields } from './terrain-painter';
import { GroundViewport } from './ground-viewport';
import { paintRoads } from './road-painter';
import { moveWater } from './water-motion';
import { lightCrater, updateLava } from './lava-motion';
import { SceneNode } from './paint';
import { syncVisuals, buildObjects, buildRoadLights, addVolcano } from './world-objects';
import { buildDarkness, updateVision, warmEverywhere } from './world-vision';
import { buildTreeRow, cullTrees, swayTrees, updateFelling, updateGrowth } from './world-trees';
import { WindLeaves } from './wind-leaves';
import { moveAgents, tread, markDamage } from './world-people';
import { resetSproutRows } from './world-sprouts';
import { updateThor } from './world-thor';
import { updateSerpent } from './world-serpent';
import { updateHiddenUnitGhosts } from './hidden-unit-ghosts';
import { updateCombatPresentation, worldShake } from './combat-presentation';
import { animate } from './world-animation';
import { paintStorm } from './world-weather';
import { boughLeaves } from './world-tree-bough';
import { worldTreeHeight } from './world-tree';
import { boughGrowth } from '../../engine/src/world-tree-bough';
import { volcanoHeight, volcanoSmoke } from './volcano-painter';
import { worldPhases } from './world-phases';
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
export class WorldRenderer extends WorldRendererState {
  private purifiedCount = 0;
  private groundViewport?: GroundViewport;
  private framesSinceCollection = 0;
  private readonly picker = new WorldPicker(this);
  private readonly groundSelection = new GroundSelection(this);
  private readonly windLeaves = new WindLeaves();
  private pickedTown: Town | null = null;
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
    const retired = this.groundSelection.set(this.picker.groundSelection(markers, this.pickedTown));
    this.adapter.sync(this.selection);
    if (retired) this.collectPaints();
  }
  presented(dpr: number): void {
    if (this.pickedTown) this.picker.presented(this.pickedTown, dpr);
  }
  invalidatePresentation(): void {
    this.picker.invalidate();
  }
  override dispose(): void {
    this.windLeaves.clear();
    resetResourceHits(this);
    this.picker.invalidate();
    this.pickedTown = null;
    super.dispose();
  }

  animating(): boolean {
    if (this.fallingTrees.length || this.growingTrees.length || hasResourceHits(this)) return true;
    for (const visual of this.visuals.values()) if (visual.frame < visual.layout.frames) return true;
    return false;
  }
  visible(at: Point): boolean {
    return this.currentVisibility.sample(at) >= 119;
  }
  invalidateMap(): void {
    this.windLeaves.clear();
    resetResourceHits(this);
    this.invalidatePresentation();
    for (const tree of this.fallingTrees) this.rows[tree.row]?.remove(tree.paint);
    this.fallingTrees = [];
    this.seenTreeEvent = 0n;
    for (const tree of this.growingTrees) this.rows[tree.row]?.remove(tree.paint);
    this.growingTrees = [];
    this.treeCounts = new Uint8Array();
    this.boughShown = { place: -1n, leaves: 0 };
    this.boughGrowth = -1;
    for (const landmark of [this.worldTreePaint, this.volcanoPaint]) {
      landmark.paint = undefined;
      landmark.key = -1n;
    }
    this.nameDirty = true;
    this.ground.remove();
    this.ground.opacity(255);
    this.groundViewport = undefined;
    this.groundTints = [];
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
    this.rows = [];
    this.rowTrees = [];
    this.rowBuildings = [];
    this.rowLamps = [];
    this.treeKeys = [];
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
    this.prints.remove();
    this.footprints = [];
    this.lastStep.clear();
    this.printsAt = -1;
    this.revision = this.roadRevision = -1n;
    this.climateKey = -1;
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
  update(
    town: Town,
    traffic: Traffic,
    camera: Camera,
    width: number,
    height: number,
    seconds: number,
    preview: Preview,
    selected: readonly number[] = [],
  ): void {
    const count = town.world.purifiedLand.length;
    if (count !== this.purifiedCount || (count > 0 && this.pickedTown !== town)) this.invalidateMap();
    this.purifiedCount = count;
    this.picker.beginFrame();
    this.pickedTown = town;
    resize(this, width, height);
    this.view = new Camera(camera.x, camera.y, camera.zoom);
    this.renderedAt = seconds;
    fitToView(this);
    const shake = worldShake(this, town);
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
    const climate = town.climate();
    paintStorm(this, seconds, climate.night);
    const key =
      Math.trunc(f(climate.summer * 8)) |
      (Math.trunc(f(climate.autumn * 8)) << 4) |
      (Math.trunc(f(climate.snow * 10)) << 8) |
      (Math.trunc(f(climate.frost * 4)) << 12);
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
      objectsChanged =
        !settling && !volcanoOnly &&
        (revision !== this.revision ||
          growth !== this.boughGrowth ||
          key !== this.climateKey ||
          generation !== this.appearanceGeneration);
    const map = town.map(), miningChanged = !settling && map.miningRevision !== this.miningRevision;
    const roadsChanged = !settling && town.roadRevision() !== this.roadRevision;
    if (volcanoOnly) {
      addVolcano(this, town.map());
      this.revision = revision;
    }
    if (objectsChanged) {
      this.appearanceGeneration = generation;
      this.revision = revision;
      this.boughGrowth = growth;
      syncVisuals(this, town, seconds);
      if (!this.editorView && !this.groundTints.length) {
        this.groundTints = paintGround(this.ground, town.map());
        this.groundViewport = new GroundViewport(this.ground);
      }
      if (key !== this.climateKey) {
        this.climateKey = key;
        tintGround(this.groundTints, climate);
      }
      this.farmland.remove();
      paintFields(this.farmland, town);
      buildObjects(this, town, climate);
    } else if (miningChanged) {
      // A chipped rock changes its own scenery row, including the outlines used for picking and distant fog.
      map.miningRowRevision.forEach((revision, row) => {
        if (revision > this.miningRevision) buildTreeRow(this, map, climate, row);
      });
    }
    if (miningChanged) this.miningRevision = map.miningRevision;
    if (roadsChanged) {
      this.roadRevision = town.roadRevision();
      this.roads.remove();
      paintRoads(this.roads, town.roads(), town.map());
    }
    if (objectsChanged || roadsChanged || volcanoOnly) {
      const lightsChanged = (objectsChanged || roadsChanged) && buildRoadLights(this, town, traffic, objectsChanged);
      if (lightsChanged) {
        if (!this.editorView) buildDarkness(this, town.map());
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
    updateSerpent(this, town, seconds, camera.zoom);
    cullTrees(this);
    swayTrees(this, climate.wind, seconds);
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
        this.rowBuildings[i].opacity(opacity);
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
      tread(this, town, seconds);
      markDamage(this, town);
      moveAgents(this, town, traffic, seconds, selected);
      worldPhases.mark?.('monsters');
      updateThor(this, town);
      updateHiddenUnitGhosts(this, town, seconds);
      worldPhases.mark?.('ghosts');
      updateCombatPresentation(this, town, selected);
      worldPhases.mark?.('combat effects');
      updateFelling(this, town);
      updateGrowth(this, town, seconds);
      updateResourceHits(this, town);
      animate(this, town, seconds);
    }
    this.windLeaves.update(this, town.map().seed(), climate, seconds);
    worldPhases.mark?.('animation');
    this.groundViewport?.update(viewRect(this),
      this.mist.alpha === 255 && this.mistPicture ? this.mistField?.clearGround : undefined, camera.zoom);
    sortWorldObjects(this);
    worldPhases.mark?.('depth sort');
    this.adapter.sync(this.root);
    worldPhases.mark?.('sync');
    // A rebuild's leftovers are released on the next frame, so the rebuild and the sweep never share one.
    const rebuilt = objectsChanged || roadsChanged || volcanoOnly;
    if (rebuilt && this.framesSinceCollection < 29) this.framesSinceCollection = 29;
    else if (rebuilt || ++this.framesSinceCollection >= 30 || this.adapter.needsCollection()) this.collectPaints();
    worldPhases.mark?.('collect');
  }
  private collectPaints(): void {
    this.framesSinceCollection = 0;
    // Native caches hold independent references even while their rows are culled.
    this.adapter.collect([
      this.root,
      ...[...this.visuals.values()].map(v => v.picture),
      ...[...this.figures.values(), ...this.beasts.values(), ...this.sprouts.values()].map((v) => v.paint),
      ...[this.worldTreePaint.paint, this.volcanoPaint.paint].filter((p) => p !== undefined),
    ]);
  }
}
