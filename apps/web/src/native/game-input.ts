// Input and placement are translated from game_app.cpp; pixel thresholds are native values.
import { viewShift } from './odin-drawer';
import { GameAppState, Plan, widestZoom } from './game-app-state';
import { Town } from '../../../../packages/engine/src/town';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { Tool, PointerButton, PreviewKind, toolStructure } from '../../../../packages/engine/src/game-tools';
import {
  type Point,
  point,
  add,
  sub,
  distance,
  project,
  unproject,
  Footprint,
} from '../../../../packages/engine/src/geometry';
import { f32 as f, clamp } from '../../../../packages/engine/src/numeric';
import type { RoadPath } from '../../../../packages/engine/src/road-network';
import { structureSpec } from '../../../../packages/engine/src/building-catalog';
import { digsRoads } from '../../../../packages/engine/src/equipment';
import type { Check } from '../../../../packages/engine/src/town-models';
import { buildingUnlock, toolAvailable } from '../../../../packages/engine/src/settlement-progression';
import { Activity } from '../../../../packages/engine/src/person';
import {
  isPlayerResident,
  isPlayerBuilding,
  buildingControlReason,
} from '../../../../packages/engine/src/faction';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import { Key } from '../../../../packages/native-ui/src';
import type { AppEvent } from './application-contracts';
import { cachedWorldHit, refreshHoveredTarget } from './world-targets';
import { placementMapBounds } from './mobile-layout';
import { closeOtherWindows } from './game-windows';
import { inStakeReach } from '../../../../packages/engine/src/odin-band';
import { draftRoad } from './road-stroke';
import { planWall, stakeWall, tileCentre } from '../../../../packages/engine/src/wall-stroke';
import { Footprint as TileFootprint } from '../../../../packages/engine/src/geometry';
import { toolRequirements } from './build-menu-tools';
import { orderClear } from './clear-order-hud';
import { clearTargetAt } from '../../../../packages/engine/src/town-clearing';

export interface GameInputApp extends GameAppState {
  cue(sound: Cue): void;
  cueAt(sound: Cue, world: Point): void;
  closeBuildMenu(): void;
  queueWork(activity: Activity, target: number): void;
  selectTool(value: Tool): void;
  selectBuilding(id: number): void;
  toScreen(world: Point): Point;
  personAt(screen: Point): number;
  roadPoint(): Point;
  hoveredRoad(): number;
  sampleRoad(): void;
  roadDraft(): RoadPath;
  finishRoad(): void;
  cancelStroke(): void;
  cancelPointer(): void;
  finish(): void;
  press(): void;
  pointerMove(x: number, y: number): void;
  zoomBy(factor: number, screen: Point): void;
  easeZoom(elapsed: number, instant?: boolean): void;
}
export function personAt(this: GameInputApp, screen: Point): number {
  const hit = cachedWorldHit(this as import('./game-commands').GameCommandApp, screen);
  return hit?.kind === 'person' ? hit.id : -1;
}
export function toScreen(this: GameInputApp, world: Point): Point {
  return this.camera.toScreen(project(world.x, world.y), this.viewWidth, this.viewHeight);
}
export function roadPoint(this: GameInputApp): Point {
  const nearest = this.town.roads().distance(this.cursor);
  return nearest.distance <= Town.joinReach && nearest.onRoad ? nearest.onRoad : { ...this.cursor };
}
export function hoveredRoad(this: GameInputApp): number {
  const nearest = this.town.roads().distance(this.cursor);
  return nearest.distance <= f(1.5) ? (nearest.id ?? -1) : -1;
}
export function sampleRoad(this: GameInputApp): void {
  if (!this.roadPress || !Number.isFinite(this.cursor.x) || !Number.isFinite(this.cursor.y)) return;
  this.roadMoved ||= distance(this.roadPress, this.mouse) >= 6;
  if (!this.roadMoved || distance(this.toScreen(this.roadStroke[this.roadStroke.length - 1]), this.mouse) < 3)
    return;
  if (this.roadStroke.length >= 4096) {
    this.cancelStroke();
    this.status = 'Stroke is too detailed; draw a shorter road';
    return;
  }
  this.roadStroke.push({ ...this.cursor });
}
export function roadDraft(this: GameInputApp): RoadPath {
  if (!this.roadPress) return [];
  return draftRoad({
    town: this.town,
    stroke: this.roadStroke,
    cursor: this.cursor,
    mouse: this.mouse,
    zoom: this.camera.zoom,
    toScreen: (world) => this.toScreen(world),
  });
}
/** A building is staked where Odin stands; a road or a field begins there. */
export const tooFarToStake = 'Too far from Odin.';
export const shovelNeeded = 'Road work needs a resident with a shovel.';
/** Residents with a shovel take a staked road by themselves. */
function queueRoad(app: GameInputApp, id: number): void {
  app.queueWork(Activity.Roadwork, id);
  if (!app.town.people().some(p => isPlayerResident(p) && digsRoads(p))) app.status = shovelNeeded;
}
export function finishRoad(this: GameInputApp): void {
  if (!this.roadPress) return;
  const path = this.roadDraft(),
    moved = this.roadMoved;
  this.roadPress = null;
  this.roadStroke = [];
  this.roadMoved = false;
  if (!moved || path.length < 2) {
    this.status = 'Hold and draw a road';
    return;
  }
  const check = this.town.canBuildRoad(path);
  if (!this.town.buildRoad(path)) {
    this.status = check.reason;
    return;
  }
  const id = this.town.roads().roads().at(-1)!.id;
  this.cue(Cue.Place);
  this.selectTool(Tool.Select);
  queueRoad(this, id);
}
export function plan(this: GameInputApp): Plan {
  const touchPlacement =
    this.touchMode && toolStructure(this.tool) !== undefined && this.touchPlacement;
  if (touchPlacement) this.cursor = { ...touchPlacement };
  const result = new Plan(),
    preview = result.preview;
  preview.zoom = this.camera.zoom;
  preview.cursor = { ...this.cursor };
  if ((!touchPlacement && (this.hudPointer || this.mouse.x < 0)) || !this.town.map().inside(this.cursor))
    return result;
  const take = (check: Check) => {
    preview.valid = check.ok;
    result.problem = check.ok ? '' : check.reason;
    result.cost = check.cost;
  };
  switch (this.tool) {
    case Tool.Select:
      return result;
    case Tool.Road:
      preview.kind = PreviewKind.Road;
      preview.brush = true;
      preview.cursor = this.roadPoint();
      if (this.roadPress) {
        preview.road = this.roadDraft();
        if (this.roadMoved && preview.road.length >= 2) take(this.town.canBuildRoad(preview.road));
        else preview.valid = true;
      } else preview.valid = true;
      return result;
    case Tool.Wall: {
      // A wall is drawn as a road is; each tile it would stake is shown, red where it cannot stand.
      preview.kind = PreviewKind.Road;
      preview.brush = true;
      const points = this.roadPress ? [...this.roadStroke, { ...this.cursor }] : [{ ...this.cursor }],
        drawn = this.town.map().inside(this.cursor) ? planWall(this.town, points) : null;
      if (!drawn) return result;
      preview.tiles = drawn.tiles.map((tile) => new TileFootprint(tileCentre(tile), 0.5, 0).corners());
      preview.valid = drawn.tiles.length > 0 && (!this.roadPress || inStakeReach(this.town, this.roadStroke[0]));
      result.problem = drawn.tiles.length ? '' : drawn.problem;
      result.cost = drawn.cost;
      return result;
    }
    case Tool.Pave: {
      const road = this.town.roads().road(this.hoveredRoad());
      if (road) {
        preview.kind = PreviewKind.Road;
        preview.road = road.path;
        take(this.town.canPave(road.id));
      }
      return result;
    }
    case Tool.Demolish: {
      preview.kind = PreviewKind.Clear;
      take(this.town.canDemolish(this.cursor));
      const id = this.town.buildingAt(this.cursor, true),
        field = this.town.fieldAt(this.cursor),
        road = this.town.roads().road(this.hoveredRoad());
      if (id >= 0) {
        const building = this.town.building(id)!;
        preview.outline = building.footprint().corners();
        if (building.pasture.length) {
          preview.house = preview.outline;
          preview.outline = building.pasture;
        }
      }
      else if (field >= 0) preview.outline = this.town.field(field)!.outline;
      else if (road && this.town.roads().distance(this.cursor).distance < f(Town.roadHalfWidth + f(0.15)))
        preview.road = road.path;
      if (!preview.valid && preview.outline.length === 0 && preview.road.length === 0) result.problem = '';
      return result;
    }
  }
  const kind = toolStructure(this.tool);
  if (kind !== undefined) {
    if (!touchPlacement && this.context.controlAt(this.mouse.x, this.mouse.y)) return result;
    if (!buildingUnlock(this.town, kind).available) return result;
    const { spot, check } = this.town.buildingSite(kind, this.cursor, this.freeAngle);
    preview.kind = PreviewKind.Footprint;
    preview.outline = new Footprint(spot.center, f(structureSpec(kind).size / 2), spot.angle).corners();
    take(check);
    if (check.ok && !inStakeReach(this.town, spot.center, structureSpec(kind).size)) {
      preview.valid = false;
      result.problem = tooFarToStake;
    }
  }
  return result;
}
export function selectTool(this: GameInputApp, value: Tool): void {
  if (!toolAvailable(this.town, value)) {
    this.status =
      toolRequirements(this.town, value).find((r) => !r.done)?.text ?? 'Complete the earlier settlement quests first';
    return;
  }
  if (this.tool !== value) this.cue(Cue.Click);
  this.tool = value;
  this.unlockFresh.delete(value);
  this.unlockViewed.delete(value);
  this.closeBuildMenu();
  this.roadStroke = [];
  this.roadPress = null;
  this.roadMoved = false;
  this.outline = [];
  this.status = '';
  this.touchPlacement = null;
  // On touch Odin's drawer closes for a tool in hand, leaving the map free for the finger; its handle stays.
  if (this.touchMode && value !== Tool.Select) this.arcOpen = false;
  if (this.touchMode && toolStructure(value) !== undefined) {
    const area = placementMapBounds(this.viewWidth, this.viewHeight),
      // A little above the middle of the view, clear of Odin, who stands at its middle.
      screen = point(area.x + area.w / 2, Math.max(area.y, Math.min(area.y + area.h / 2, this.viewHeight / 2 - 40))),
      projected = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
    this.touchPlacement = unproject(projected.x, projected.y);
    this.cursor = { ...this.touchPlacement };
  }
}
/** Opens the window of building `id`; one window stands at a time (`game-windows.ts`). */
export function selectBuilding(this: GameInputApp, id: number): void {
  this.selectTool(Tool.Select);
  closeOtherWindows(this, 'building');
  this.selected = id;
}
export function cancel(this: GameInputApp): void {
  if (this.timeExpanded) {
    this.timeExpanded = false;
    return;
  }
  if (this.roadPress) {
    this.cancelStroke();
    return;
  }
  if (this.inventoryOpen) {
    this.inventoryOpen = false;
    return;
  }
  if (this.globalCard >= 0) {
    if (this.globalCard > 0) this.globalCard = 0;
    else this.closeBuildMenu();
    return;
  }
  if (this.outline.length) this.outline = [];
  else if (this.selected >= 0) this.selected = -1;
  else this.tool = Tool.Select;
  this.status = '';
}
export function finish(this: GameInputApp): void {
  this.status = '';
}
export function undoPoint(this: GameInputApp): void {
  if (this.tool === Tool.Road && this.roadPress) this.cancelStroke();
}
export function cancelStroke(this: GameInputApp): void {
  if (this.roadPress) this.status = 'Road stroke cancelled';
  this.roadStroke = [];
  this.roadPress = null;
  this.roadMoved = false;
}
export function cancelPointer(this: GameInputApp): void {
  this.touchGesture = null;
  this.cancelStroke();
  this.hudPointer = this.timeExpanded = false;
  this.timeReveal = 0;
  this.timeUiAt = -1;
  this.skyHovered = false;
  this.hoveredWorldTarget = null;
  this.context.setPointerPosition(-1, -1);
  this.context.cancelPointer();
}
export function pointerDown(this: GameInputApp, x: number, y: number, button: PointerButton): void {
  x = f(x);
  y = f(y);
  this.pointerMove(x, y);
  const inHud = this.context.controlAt(x, y);
  if (this.timeExpanded && !inHud) this.timeExpanded = false;
  // The right button gives no order and moves no camera.
  if (button === PointerButton.Secondary) return;
  this.cancelStroke();
  if (inHud) {
    this.hudPointer = true;
    this.context.pointerDown(x, y);
    return;
  }
  this.press();
}
export function press(this: GameInputApp): void {
  this.status = '';
  switch (this.tool) {
    case Tool.Select:
      return;
    case Tool.Road:
      if (!inStakeReach(this.town, this.cursor)) {
        this.status = tooFarToStake;
        return;
      }
      this.roadStroke = [{ ...this.cursor }];
      this.roadPress = { ...this.mouse };
      this.roadMoved = false;
      return;
    case Tool.Wall:
      if (!inStakeReach(this.town, this.cursor)) {
        this.status = tooFarToStake;
        return;
      }
      this.roadStroke = [{ ...this.cursor }];
      this.roadPress = { ...this.mouse };
      this.roadMoved = false;
      return;
    case Tool.Pave: {
      const id = this.hoveredRoad(),
        check = this.town.canPave(id);
      if (!this.town.pave(id)) this.status = check.reason;
      else queueRoad(this, id);
      return;
    }
    case Tool.Demolish: {
      const target = this.town.building(this.town.buildingAt(this.cursor, true));
      if (target && !isPlayerBuilding(target)) {
        this.status = buildingControlReason(target);
        return;
      }
      const spot = clearTargetAt(this.town, this.cursor),
        result = spot ? orderClear(this.town, spot) : null;
      if (result?.check.ok) this.cueAt(Cue.Demolish, this.cursor);
      else this.status = result?.check.reason ?? 'Nothing to clear';
      return;
    }
  }
  const kind = toolStructure(this.tool);
  if (kind !== undefined) {
    if (!this.town.map().inside(this.cursor) || !buildingUnlock(this.town, kind).available) return;
    const { spot, check } = this.town.buildingSite(kind, this.cursor, this.freeAngle);
    // The preview reports this plot's refusal for as long as the cursor stays there.
    if (check.ok && !inStakeReach(this.town, spot.center, structureSpec(kind).size)) {
      this.status = tooFarToStake;
      return;
    }
    if (!check.ok || !this.town.place(kind, spot.center, spot.angle)) return;
    this.queueWork(Activity.Building, this.town.buildings().at(-1)!.id);
    this.cueAt(Cue.Place, spot.center);
    this.selectTool(Tool.Select);
  }
}
export function pointerMove(this: GameInputApp, x: number, y: number): void {
  x = f(x);
  y = f(y);
  this.mouse = point(x, y);
  const world = this.camera.toWorld(this.mouse, this.viewWidth, this.viewHeight);
  this.cursor = unproject(world.x, world.y);
  this.context.pointerMove(x, y);
  refreshHoveredTarget(this as import('./game-commands').GameCommandApp);
  this.sampleRoad();
}
export function pointerUp(this: GameInputApp, x: number, y: number, button: PointerButton): void {
  this.pointerMove(x, y);
  if (button === PointerButton.Secondary) return;
  if (this.hudPointer) {
    this.context.pointerUp(x, y);
    this.hudPointer = false;
    return;
  }
  if (this.tool === Tool.Road) this.finishRoad();
  if (this.tool === Tool.Wall) finishWall(this);
}
/** A wall stroke let go: every tile it crosses that can stand is staked, and the tree children take them up. */
function finishWall(app: GameInputApp): void {
  if (!app.roadPress) return;
  const points = [...app.roadStroke, { ...app.cursor }];
  app.roadPress = null;
  app.roadStroke = [];
  app.roadMoved = false;
  const ids = stakeWall(app.town, points);
  if (!ids.length) {
    app.status = planWall(app.town, points).problem || 'Hold and draw a wall';
    return;
  }
  for (const id of ids) app.queueWork(Activity.Building, id);
  app.cue(Cue.Place);
  app.selectTool(Tool.Select);
}
export function wheel(this: GameInputApp, x: number, y: number, amount: number): void {
  // With a building in hand the wheel turns it; the camera zooms otherwise.
  if (toolStructure(this.tool) !== undefined && amount) {
    this.freeAngle = f(this.freeAngle + f(Math.sign(amount) * (Math.PI / 12)));
    this.pointerMove(x, y);
    return;
  }
  this.zoomBy(f(Math.pow(f(GameAppState.zoomStep), f(amount))), point(x, y));
}
/** Seconds over which a zoom eases about two thirds of the way to where it was asked to go. */
export const zoomEase = 0.075;
/**
 * The player zooms: the view eases there by the frames' own time, in the zoom's logarithm so a step in and a step out
 * feel the same (`easeZoom`). The user, 2026-11-29: "When I operate the camera there is shaking (zoom in, zoom out)".
 * Where the view follows Odin it zooms about its own middle, which the follow keeps on him, so the follow stays quiet;
 * where it does not follow (a tool on a touch screen) about the point zoomed at. A town only watched zooms at once.
 */
export function zoomBy(this: GameInputApp, factor: number, screen: Point): void {
  if (this.town && !this.town.titleShowcase && odinOf(this.town)) {
    const from = this.zoomGoal > 0 ? this.zoomGoal : this.camera.zoom;
    this.zoomGoal = clamp(f(from * factor), widestZoom(this), GameAppState.maxZoom);
    // Where the view is lifted over the drawer (`viewShift`), it zooms about his place on screen, so he stays put and
    // the follow stays quiet.
    const lead = viewShift(this as never);
    this.zoomAnchor =
      this.touchPlacement && this.tool !== Tool.Select
        ? { ...screen }
        : lead.x || lead.y
          ? { x: this.viewWidth / 2 - lead.x, y: this.viewHeight / 2 - lead.y }
          : null;
    this.hoveredWorldTarget = null;
    this.pointerMove(screen.x, screen.y);
    return;
  }
  const before = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
  this.camera.zoom = clamp(f(this.camera.zoom * factor), widestZoom(this), GameAppState.maxZoom);
  const after = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
  this.camera.x = f(this.camera.x + f(before.x - after.x));
  this.camera.y = f(this.camera.y + f(before.y - after.y));
  this.renderer.invalidatePresentation();
  this.hoveredWorldTarget = null;
  this.pointerMove(screen.x, screen.y);
}
/** Moves the zoom a frame's way toward its goal: `elapsed` seconds of easing in the zoom's logarithm. */
export function easeZoom(this: GameInputApp, elapsed: number, instant = false): void {
  if (this.zoomGoal <= 0) return;
  const goal = clamp(this.zoomGoal, widestZoom(this), GameAppState.maxZoom),
    now = this.camera.zoom,
    gap = Math.log(goal / now),
    near = instant || Math.abs(gap) < 1e-4,
    zoom = near ? goal : f(now * Math.exp(gap * (1 - Math.exp(-Math.max(0, elapsed) / zoomEase)))),
    anchor = this.zoomAnchor,
    before = anchor && this.camera.toWorld(anchor, this.viewWidth, this.viewHeight);
  this.camera.zoom = zoom;
  if (anchor && before) {
    const after = this.camera.toWorld(anchor, this.viewWidth, this.viewHeight);
    this.camera.x = f(this.camera.x + f(before.x - after.x));
    this.camera.y = f(this.camera.y + f(before.y - after.y));
  }
  if (near) {
    this.zoomGoal = -1;
    this.zoomAnchor = null;
  }
  this.renderer.invalidatePresentation();
  this.hoveredWorldTarget = null;
}
/** The developer's scene tool and the Combat Simulator: look around, and pick up a figure or a building to move it. */
export function sceneEvent(this: GameInputApp, event: AppEvent): boolean {
  const screen = point(event.x, event.y),
    projected = this.camera.toWorld(screen, this.viewWidth, this.viewHeight),
    world = unproject(projected.x, projected.y);
  if (event.type === 'PointerCancel') {
    this.scenePanAt = this.sceneDragAt = this.sceneDragOrigin = null;
    return false;
  }
  if (event.type === 'PointerDown') {
    this.mouse = screen;
    refreshHoveredTarget(this as import('./game-commands').GameCommandApp);
    if (event.button !== 1) {
      this.scenePanAt = screen;
      return false;
    }
    const person = this.personAt(screen);
    this.scenePick = person;
    this.selected = -1;
    if (person >= 0) {
      this.sceneDragOrigin = { ...this.town.person(person)!.position };
    } else {
      const hit = cachedWorldHit(this as import('./game-commands').GameCommandApp, screen);
      if (hit?.kind === 'building') {
        this.selectBuilding(hit.id);
        const building = this.town.building(hit.id);
        this.sceneDragOrigin = building ? { ...building.center } : null;
      } else this.sceneDragOrigin = null;
    }
    this.sceneDragAt = world;
    return true;
  }
  if (event.type === 'PointerMove') {
    if (this.scenePanAt) {
      this.camera.x = f(this.camera.x - f(f(screen.x - this.scenePanAt.x) / this.camera.zoom));
      this.camera.y = f(this.camera.y - f(f(screen.y - this.scenePanAt.y) / this.camera.zoom));
      this.scenePanAt = screen;
      this.renderer.invalidatePresentation();
      this.hoveredWorldTarget = null;
      return true;
    }
    if (this.sceneDragAt && this.sceneDragOrigin) {
      const position = sub(add(this.sceneDragOrigin, world), this.sceneDragAt);
      if (this.scenePick >= 0) {
        const person = this.town.person(this.scenePick);
        if (person) return this.town.editPerson(person.id, position, person.health);
      } else {
        const building = this.town.building(this.selected);
        if (building)
          return this.town.editBuilding(
            building.id,
            position,
            building.angle,
            building.progress,
            building.health,
          );
      }
    }
  }
  if (event.type === 'PointerUp') this.scenePanAt = this.sceneDragAt = this.sceneDragOrigin = null;
  if (event.type === 'Wheel') {
    this.camera.zoom = clamp(
      f(this.camera.zoom * f(Math.pow(f(GameAppState.zoomStep), event.delta))),
      f(GameAppState.sceneMinZoom),
      GameAppState.maxZoom,
    );
    const after = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
    this.camera.x = f(this.camera.x + f(projected.x - after.x));
    this.camera.y = f(this.camera.y + f(projected.y - after.y));
    this.renderer.invalidatePresentation();
    this.hoveredWorldTarget = null;
    return true;
  }
  if (event.type === 'KeyDown') {
    const step = f(32 / this.camera.zoom);
    if (event.key === Key.Left) this.camera.x = f(this.camera.x - step);
    else if (event.key === Key.Right) this.camera.x = f(this.camera.x + step);
    else if (event.key === Key.Up) this.camera.y = f(this.camera.y - step);
    else if (event.key === Key.Down) this.camera.y = f(this.camera.y + step);
    else return false;
    this.renderer.invalidatePresentation();
    this.hoveredWorldTarget = null;
    return true;
  }
  return false;
}
