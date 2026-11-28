// Input and placement are translated from game_app.cpp; pixel thresholds are native values.
import { GameAppState, Plan } from './game-app-state';
import { Town } from '../../../../packages/engine/src/town';
import {
  Tool,
  Order,
  PointerButton,
  PreviewKind,
  drawsArea,
  toolStructure,
} from '../../../../packages/engine/src/game-tools';
import {
  type Point,
  type Outline,
  point,
  add,
  sub,
  distance,
  project,
  unproject,
  rotated,
  area,
  Footprint,
} from '../../../../packages/engine/src/geometry';
import { f32 as f, clamp, lround } from '../../../../packages/engine/src/numeric';
import type { RoadPath } from '../../../../packages/engine/src/road-network';
import { Structure, structureSpec } from '../../../../packages/engine/src/building-catalog';
import { roadShovel } from '../../../../packages/engine/src/equipment';
import type { Check } from '../../../../packages/engine/src/town-models';
import { buildingUnlock, toolAvailable } from '../../../../packages/engine/src/settlement-progression';
import { Activity } from '../../../../packages/engine/src/person';
import {
  isPlayerResident,
  isPlayerBuilding,
  buildingControlReason,
} from '../../../../packages/engine/src/faction';
import { controllableIds } from './game-control';
import { Cue } from '../../../../packages/native-audio/src/sound-types';
import { Key } from '../../../../packages/native-ui/src';
import type { AppEvent } from './application-contracts';
import { targetsInBox, hoveredTarget, cachedWorldHit, refreshHoveredTarget, type WorldObjectRef } from './world-targets';
import { placementMapBounds } from './mobile-layout';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { draftRoad } from './road-stroke';
import { toolRequirements } from './build-menu-tools';
import { cancelSkill, currentAim, releaseSkill } from './skill-commands';
import { callingOnScreen } from './army-orders';
import { orderClear, rememberCrew } from './clear-order-hud';
import { clearTargetAt } from '../../../../packages/engine/src/town-clearing';

export interface GameInputApp extends GameAppState {
  cue(sound: Cue): void;
  cueAt(sound: Cue, world: Point): void;
  dismissBuildDrawer(): void;
  queueWork(activity: Activity, target: number): void;
  issueOrder(order: Order, people?: readonly number[]): void;
  treeAtScreen(screen: Point): number;
  rockAtScreen(screen: Point): number;
  animalAtScreen(screen: Point): number;
  buildingAtScreen(screen: Point): number;
  selectTool(value: Tool, useSelection?: boolean): void;
  selectPeople(ids: number[]): void;
  selectBuilding(id: number): void;
  selectObject(ref: WorldObjectRef): void;
  toScreen(world: Point): Point;
  nearOnScreen(world: Point, pixels?: number): boolean;
  personAt(screen: Point): number;
  fieldRectangle(from: Point, to: Point): Outline;
  roadPoint(): Point;
  hoveredRoad(): number;
  sampleRoad(): void;
  roadDraft(): RoadPath;
  finishRoad(): void;
  cancelStroke(): void;
  cancelPointer(): void;
  finish(): void;
  layArea(drawn: Outline): void;
  select(): void;
  press(): void;
  pointerMove(x: number, y: number): void;
  zoomBy(factor: number, screen: Point): void;
}
export function personAt(this: GameInputApp, screen: Point): number {
  const hit = cachedWorldHit(this as import('./game-commands').GameCommandApp, screen);
  return hit?.kind === 'person' ? hit.id : -1;
}
export function fieldRectangle(this: GameInputApp, from: Point, to: Point): Outline {
  const nearest = this.town.roads().distance(from),
    tangent = nearest.distance > 6 ? point(1, 0) : (nearest.tangent ?? point(1, 0));
  const angle = f(Math.atan2(tangent.y, tangent.x)),
    local = rotated(sub(to, from), -angle);
  return [
    { ...from },
    add(from, rotated(point(local.x, 0), angle)),
    add(from, rotated(local, angle)),
    add(from, rotated(point(0, local.y), angle)),
  ];
}
export function toScreen(this: GameInputApp, world: Point): Point {
  return this.camera.toScreen(project(world.x, world.y), this.viewWidth, this.viewHeight);
}
export function nearOnScreen(this: GameInputApp, world: Point, pixels = 9): boolean {
  return distance(this.toScreen(world), this.mouse) <= pixels;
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
export const shovelNeeded = 'Road work needs a resident with a shovel.';
function assignRoadCrew(app: GameInputApp, id: number, crew: number[]): void {
  if (crew.length) {
    if (crew.some(worker => roadShovel(app.town.person(worker)!))) app.town.orderRoadwork(crew, id);
    else app.status = shovelNeeded;
  } else {
    app.queueWork(Activity.Roadwork, id);
    if (!app.town.people().some(p => isPlayerResident(p) && roadShovel(p))) app.status = shovelNeeded;
  }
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
  const id = this.town.roads().roads().at(-1)!.id, crew = controllableIds(this.town, this.crew);
  this.cue(Cue.Place);
  this.selectTool(Tool.Select);
  assignRoadCrew(this, id, crew);
}
export function plan(this: GameInputApp): Plan {
  const touchPlacement =
    this.touchMode && toolStructure(this.tool) !== undefined && !drawsArea(this.tool) && this.touchPlacement;
  if (touchPlacement) this.cursor = { ...touchPlacement };
  const result = new Plan(),
    preview = result.preview;
  preview.zoom = this.camera.zoom;
  preview.cursor = { ...this.cursor };
  if ((!touchPlacement && (this.hudPointer || this.mouse.x < 0 || this.panFrom)) || !this.town.map().inside(this.cursor))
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
    case Tool.Pave: {
      const road = this.town.roads().road(this.hoveredRoad());
      if (road) {
        preview.kind = PreviewKind.Road;
        preview.road = road.path;
        take(this.town.canPave(road.id));
      }
      return result;
    }
    case Tool.Farm:
    case Tool.Field:
    case Tool.ChickenCoop:
    case Tool.Cowshed: {
      preview.kind = PreviewKind.Field;
      const kind = toolStructure(this.tool) ?? Structure.Farm;
      if (!buildingUnlock(this.town, kind).available) return result;
      const lay = (drawn: Outline) => {
        const layout = kind === Structure.Farm ? this.town.farmLayout(drawn) : this.town.pastureLayout(kind, drawn);
        take(layout.check);
        if (layout.house) {
          const half = f(structureSpec(kind).size / 2);
          preview.house = new Footprint(layout.house.center, half, layout.house.angle).corners();
        }
        if (!layout.check.ok) return drawn;
        if ('pasture' in layout) {
          result.problem = kind === Structure.ChickenCoop ? `Room for ${layout.capacity} hens` : `Room for ${layout.capacity} cows`;
          return layout.pasture;
        }
        result.problem = lround(area(layout.field)) + ' acres';
        return layout.field;
      };
      if (this.fieldFrom && distance(this.toScreen(this.fieldFrom), this.mouse) > 8) {
        preview.outline = lay(this.fieldRectangle(this.fieldFrom, this.cursor));
        return result;
      }
      preview.outline = this.outline.map((p) => ({ ...p }));
      preview.closed = false;
      if (!this.outline.length) {
        preview.valid = true;
        return result;
      }
      if (this.outline.length >= 3 && this.nearOnScreen(this.outline[0])) {
        preview.active = 0;
        lay(this.outline);
      } else {
        lay([...this.outline, this.cursor]);
        if (this.outline.length < 2) result.problem = '';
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
  }
  return result;
}
export function selectTool(this: GameInputApp, value: Tool, useSelection = false): void {
  if (!toolAvailable(this.town, value)) {
    this.status =
      toolRequirements(this.town, value).find((r) => !r.done)?.text ?? 'Complete the earlier settlement quests first';
    return;
  }
  if (this.tool !== value) this.cue(Cue.Click);
  this.tool = value;
  this.unlockFresh.delete(value);
  this.unlockViewed.delete(value);
  this.dismissBuildDrawer();
  if (value !== Tool.Select)
    this.selectedTreeInstance = this.selectedTree = this.selectedRock = this.selectedAnimal = -1;
  const pilot = value !== Tool.Select && this.town.odinPiloted ? odinOf(this.town) : null;
  this.crew = pilot ? controllableIds(this.town, [pilot.id]) : useSelection ? controllableIds(this.town, this.chosen) : [];
  this.pending = Order.None;
  this.roadStroke = [];
  this.roadPress = null;
  this.roadMoved = false;
  this.outline = [];
  this.fieldFrom = null;
  this.boxFrom = null;
  this.status = '';
  this.touchPlacement = null;
  if (this.touchMode && toolStructure(value) !== undefined && !drawsArea(value)) {
    const area = placementMapBounds(this.viewWidth, this.viewHeight),
      screen = point(area.x + area.w / 2, area.y + area.h / 2),
      projected = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
    this.touchPlacement = unproject(projected.x, projected.y);
    this.cursor = { ...this.touchPlacement };
  }
}
export function selectPeople(this: GameInputApp, ids: number[]): void {
  this.selectTool(Tool.Select);
  const unique = [...new Set(ids)];
  this.chosen = unique.length > 1 ? unique.filter((id) => isPlayerResident(this.town.person(id))) : unique;
  this.selectedObjects = [];
  this.inventorySelected = -1;
  this.craftWorkshopFilter = null;
  this.craftPage = 0;
  this.selected =
    this.selectedDungeon =
    this.selectedTreeInstance =
    this.selectedTree =
    this.selectedRock =
    this.selectedAnimal =
      -1;
}
export function selectBuilding(this: GameInputApp, id: number): void {
  this.selectTool(Tool.Select);
  this.selected = id;
  this.selectedObjects = [];
  this.residentPage = 0;
  this.inspectorPerson = -1;
  this.selectedDungeon =
    this.selectedTreeInstance =
    this.selectedTree =
    this.selectedRock =
    this.selectedAnimal =
      -1;
  this.chosen = [];
}
export function cancel(this: GameInputApp): void {
  if (this.rosterOpen) {
    this.rosterOpen = false;
    return;
  }
  if (this.timeExpanded) {
    this.timeExpanded = false;
    return;
  }
  if (this.roadPress) {
    this.cancelStroke();
    return;
  }
  if (cancelSkill(this)) return;
  if (this.pending !== Order.None) {
    this.pending = Order.None;
    return;
  }
  if (this.globalCard >= 0) {
    if (this.globalCard > 0) this.globalCard = 0;
    else this.dismissBuildDrawer();
    return;
  }
  if (this.card >= 0) {
    if (this.card > 0) this.card = 0;
    else this.dismissBuildDrawer();
    return;
  }
  if (this.outline.length || this.fieldFrom) {
    this.outline = [];
    this.fieldFrom = null;
  } else if (
    this.selected >= 0 ||
    this.selectedDungeon >= 0 ||
    this.selectedTree >= 0 ||
    this.selectedRock >= 0 ||
    this.selectedAnimal >= 0 ||
    this.selectedObjects.length ||
    this.chosen.length
  ) {
    this.selected =
      this.selectedDungeon =
      this.selectedTreeInstance =
      this.selectedTree =
      this.selectedRock =
      this.selectedAnimal =
        -1;
    this.chosen = [];
    this.selectedObjects = [];
  } else this.tool = Tool.Select;
  this.status = '';
}
export function finish(this: GameInputApp): void {
  this.status = '';
  if (drawsArea(this.tool) && this.outline.length >= 3) this.layArea(this.outline);
}
/** Commits the drawing and gives any new building site to its builders. */
export function layArea(this: GameInputApp, drawn: Outline): void {
  const kind = toolStructure(this.tool) ?? Structure.Farm;
  const before = this.town.buildings().length;
  const placed = kind === Structure.Farm ? this.town.layFarm(drawn) : this.town.layPasture(kind, drawn);
  if (!placed) {
    const layout = kind === Structure.Farm ? this.town.farmLayout(drawn) : this.town.pastureLayout(kind, drawn);
    this.status = layout.check.reason;
    return;
  }
  this.outline = [];
  if (this.town.buildings().length === before) {
    this.cue(Cue.Place);
    return;
  }
  const site = this.town.buildings().at(-1)!,
    crew = controllableIds(this.town, this.crew);
  this.selectTool(Tool.Select);
  this.selected = this.town.odinPiloted ? -1 : site.id;
  if (crew.length) this.town.orderBuild(crew, site.id);
  else this.queueWork(Activity.Building, site.id);
  this.cueAt(Cue.Place, site.center);
  this.card = -1;
}
export function undoPoint(this: GameInputApp): void {
  if (this.tool === Tool.Road && this.roadPress) this.cancelStroke();
  else if (drawsArea(this.tool) && this.outline.length) this.outline.pop();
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
  this.fieldFrom = this.boxFrom = this.panFrom = this.pressAt = null;
  this.panMoved = this.hudPointer = this.timeExpanded = false;
  this.timeReveal = 0;
  this.timeUiAt = -1;
  this.skyHovered = false;
  this.questsAnimating = false;
  this.questPulseAt = -1;
  this.hoveredWorldTarget = null;
  this.context.setPointerPosition(-1, -1);
  this.context.cancelPointer();
}
function dropSelection(app: GameInputApp, target: WorldObjectRef | null): void {
  if (target?.kind !== 'dungeon') app.dungeonAttackers = [];
  else if (app.chosen.length || app.selectedDungeon !== target.id)
    app.dungeonAttackers = [...app.chosen];
  rememberCrew(app, app.chosen);
  app.chosen = [];
  app.selectedObjects = [];
  app.selected = -1;
  app.residentPage = 0;
  app.inspectorPerson = -1;
  app.selectedDungeon =
    app.selectedTreeInstance =
    app.selectedTree =
    app.selectedRock =
    app.selectedAnimal =
      -1;
}
function takeObject(app: GameInputApp, target: WorldObjectRef): void {
  if (target.kind === 'building') app.selected = target.id;
  else if (target.kind === 'animal') app.selectedAnimal = target.id;
  else if (target.kind === 'tree') {
    app.selectedTree = target.id;
    app.selectedTreeInstance = target.instanceIndex ?? -1;
  } else if (target.kind === 'rock') app.selectedRock = target.id;
  else if (target.kind === 'dungeon') app.selectedDungeon = target.id;
  else app.selectedObjects = [target];
}
/** Puts the selection on one thing in the world, as a click on it would. */
export function selectObject(this: GameInputApp, ref: WorldObjectRef): void {
  if (ref.kind === 'person') {
    rememberCrew(this, this.chosen);
    this.selectPeople([ref.id]);
    return;
  }
  this.selectTool(Tool.Select);
  dropSelection(this, ref);
  takeObject(this, ref);
}
export function select(this: GameInputApp): void {
  const target = hoveredTarget(this as unknown as import('./game-commands').GameCommandApp);
  dropSelection(this, target);
  if (!target) return;
  if (target.kind === 'person') {
    // A second click on the same resident soon after takes every one of their calling on screen.
    const now = this.context.time(),
      last = this.army.lastPick,
      p = this.town.person(target.id);
    if (last.id === target.id && now - last.at < 0.4 && now >= last.at && p && isPlayerResident(p)) {
      this.selectPeople(callingOnScreen(this, p.calling));
      this.army.lastPick = { id: -1, at: -1 };
    } else {
      this.selectPeople([target.id]);
      this.army.lastPick = { id: target.id, at: now };
    }
  } else takeObject(this, target);
}
export function pointerDown(this: GameInputApp, x: number, y: number, button: PointerButton): void {
  x = f(x);
  y = f(y);
  this.pointerMove(x, y);
  const inHud = this.context.controlAt(x, y);
  if (this.timeExpanded && !inHud) this.timeExpanded = false;
  if (button === PointerButton.Secondary) {
    if (inHud) return;
    // Right-click puts an aimed skill down; it gives no order.
    if (cancelSkill(this)) return;
    if (this.roadPress) {
      this.cancelStroke();
      return;
    }
    this.panFrom = point(x, y);
    this.pressAt = point(x, y);
    this.panMoved = false;
    return;
  }
  this.cancelStroke();
  if (inHud) {
    this.hudPointer = true;
    this.context.pointerDown(x, y);
    return;
  }
  this.dismissBuildDrawer();
  if (currentAim(this) || (this.pending !== Order.None && this.chosen.length)) return;
  this.pending = Order.None;
  this.press();
}
export function press(this: GameInputApp): void {
  this.status = '';
  switch (this.tool) {
    case Tool.Select:
      this.boxFrom = { ...this.mouse };
      return;
    case Tool.Road:
      this.roadStroke = [{ ...this.cursor }];
      this.roadPress = { ...this.mouse };
      this.roadMoved = false;
      return;
    case Tool.Pave: {
      const id = this.hoveredRoad(),
        check = this.town.canPave(id);
      if (!this.town.pave(id)) this.status = check.reason;
      else assignRoadCrew(this, id, controllableIds(this.town, this.crew));
      return;
    }
    case Tool.Farm:
    case Tool.Field:
    case Tool.ChickenCoop:
    case Tool.Cowshed:
      if (!buildingUnlock(this.town, toolStructure(this.tool) ?? Structure.Farm).available) return;
      if (!this.outline.length) this.fieldFrom = { ...this.cursor };
      else if (this.outline.length >= 3 && this.nearOnScreen(this.outline[0])) this.finish();
      else this.outline.push({ ...this.cursor });
      return;
    case Tool.Demolish: {
      const target = this.town.building(this.town.buildingAt(this.cursor, true));
      if (target && !isPlayerBuilding(target)) {
        this.status = buildingControlReason(target);
        return;
      }
      const spot = clearTargetAt(this.town, this.cursor),
        result = spot ? orderClear(this, this.town, spot, this.crew) : null;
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
    if (!check.ok || !this.town.place(kind, spot.center, spot.angle)) return;
    const site = this.town.buildings().at(-1)!, crew = controllableIds(this.town, this.crew);
    this.selected = this.town.odinPiloted ? -1 : site.id;
    if (crew.length) this.town.orderBuild(crew, site.id);
    else this.queueWork(Activity.Building, site.id);
    this.cueAt(Cue.Place, spot.center);
    this.selectTool(Tool.Select);
    this.card = -1;
  }
}
export function pointerMove(this: GameInputApp, x: number, y: number): void {
  x = f(x);
  y = f(y);
  if (this.panFrom) {
    if (!this.panMoved && this.pressAt && distance(this.pressAt, point(x, y)) >= 8) this.panMoved = true;
    if (this.panMoved) {
      this.camera.x = f(this.camera.x - f(f(x - this.panFrom.x) / this.camera.zoom));
      this.camera.y = f(this.camera.y - f(f(y - this.panFrom.y) / this.camera.zoom));
      this.panFrom = point(x, y);
      this.renderer.invalidatePresentation();
      this.hoveredWorldTarget = null;
    }
  }
  this.mouse = point(x, y);
  const world = this.camera.toWorld(this.mouse, this.viewWidth, this.viewHeight);
  this.cursor = unproject(world.x, world.y);
  this.context.pointerMove(x, y);
  refreshHoveredTarget(this as import('./game-commands').GameCommandApp);
  this.sampleRoad();
}
export function pointerUp(this: GameInputApp, x: number, y: number, button: PointerButton): void {
  this.pointerMove(x, y);
  if (button === PointerButton.Secondary) {
    const click = this.pressAt && !this.panMoved;
    this.panFrom = this.pressAt = null;
    this.panMoved = false;
    if (click && this.tool === Tool.Select && this.chosen.length && !this.context.controlAt(x, y)) {
      this.issueOrder(Order.Work);
      this.pending = Order.None;
    } else if (click && drawsArea(this.tool) && this.outline.length >= 3) this.finish();
    // A right-click puts down whatever tool is in hand.
    else if (click && this.tool !== Tool.Select && !this.context.controlAt(x, y)) this.selectTool(Tool.Select);
    return;
  }
  if (this.hudPointer) {
    this.context.pointerUp(x, y);
    this.hudPointer = false;
    return;
  }
  if (currentAim(this) && !this.context.controlAt(x, y)) {
    releaseSkill(this);
    return;
  }
  if (this.pending !== Order.None && this.chosen.length && !this.context.controlAt(x, y)) {
    this.issueOrder(this.pending);
    this.pending = Order.None;
    return;
  }
  if (this.boxFrom) {
    const from = this.boxFrom;
    this.boxFrom = null;
    if (distance(from, this.mouse) > 6) {
      const x0 = Math.min(from.x, this.mouse.x),
        x1 = Math.max(from.x, this.mouse.x),
        y0 = Math.min(from.y, this.mouse.y),
        y1 = Math.max(from.y, this.mouse.y);
      const targets = targetsInBox(this as unknown as import('./game-commands').GameCommandApp, {
        x: x0,
        y: y0,
        w: x1 - x0,
        h: y1 - y0,
      });
      this.chosen = targets.filter((t) => t.kind === 'person').map((t) => t.id);
      this.selectedObjects = [];
      this.objectPage = 0;
      this.selected =
        this.selectedDungeon =
        this.selectedTreeInstance =
        this.selectedTree =
        this.selectedRock =
        this.selectedAnimal =
          -1;
      return;
    }
    this.select();
    return;
  }
  if (this.fieldFrom) {
    const from = this.fieldFrom;
    this.fieldFrom = null;
    if (distance(this.toScreen(from), this.mouse) > 8) {
      this.layArea(this.fieldRectangle(from, this.cursor));
    } else this.outline.push(from);
    return;
  }
  if (this.tool === Tool.Road) this.finishRoad();
}
export function wheel(this: GameInputApp, x: number, y: number, amount: number): void {
  // With a building in hand the wheel turns it; the camera zooms otherwise.
  if (toolStructure(this.tool) !== undefined && !drawsArea(this.tool) && amount) {
    this.freeAngle = f(this.freeAngle + f(Math.sign(amount) * (Math.PI / 12)));
    this.pointerMove(x, y);
    return;
  }
  this.zoomBy(f(Math.pow(f(1.12), f(amount))), point(x, y));
}
export function zoomBy(this: GameInputApp, factor: number, screen: Point): void {
  const before = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
  this.camera.zoom = clamp(f(this.camera.zoom * factor), f(0.1), GameAppState.maxZoom);
  const after = this.camera.toWorld(screen, this.viewWidth, this.viewHeight);
  this.camera.x = f(this.camera.x + f(before.x - after.x));
  this.camera.y = f(this.camera.y + f(before.y - after.y));
  this.renderer.invalidatePresentation();
  this.hoveredWorldTarget = null;
  this.pointerMove(screen.x, screen.y);
}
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
    if (person >= 0) {
      this.selectPeople([person]);
      this.sceneDragOrigin = { ...this.town.person(person)!.position };
    } else {
      const hit = cachedWorldHit(this as import('./game-commands').GameCommandApp, screen);
      if (hit?.kind === 'building') {
        this.selectBuilding(hit.id);
        const building = this.town.building(hit.id);
        this.sceneDragOrigin = building ? { ...building.center } : null;
      } else {
        this.select();
        this.sceneDragOrigin = null;
      }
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
      if (this.chosen.length === 1) {
        const person = this.town.person(this.chosen[0]);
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
      f(this.camera.zoom * f(Math.pow(f(1.12), event.delta))),
      f(0.1),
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
