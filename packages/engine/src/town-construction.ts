import { browOf } from './brow-shape';
import { finishedBuilding, finishedRoad } from './level-up';
import { isOdin, odinOf } from './odin-identity';
// Native town.cpp placement, construction, staffing and land rules. No tutorial policy is added here.
import { levelVariant, topLevel } from './craft-stations';
import { livestockRecipe } from './pasture-geometry';
import { servesResidentsOnly } from './settlement-progression';
import { TownState } from './town-state';
import { Building, Field, Check, Placement } from './town-models';
import type { WalkGrid } from './walk-paths';
import { Resources, Structure, structureSpec, isSeat } from './building-catalog';
import { Activity, Person, Role, TreeWorkKind } from './person';
import { gathersOwn } from './kind-varieties';
import { footBlockedBy } from './person-collision';
import { canControl } from './faction';
import { addInventory, roadShovel } from './equipment';
import type { Town } from './town';
import { canClear, clearNow, clearTargetAt } from './town-clearing';
import { CampEconomy } from './camp-economy';
import { Tile, Terrain, isWater, isStone } from './world-types';
import { coverDeposits, coverRoadDeposits, position as rockPosition } from './mining';
import { inArea } from './realm-layout';
import { bounded, inBounds, playArea } from './play-area';
import { placeOn } from './place-order';
import { perkCount } from './odin-perks';
import { Point, Outline, Footprint, point, add, sub, scale, rotated, distance, lerp, closestOnSegment, segmentDistance, centroid, contains, overlaps, outlineDistance } from './geometry';
import { Road, RoadPath, flatten, pathLength } from './road-network';
import { f32, hash01, clamp } from './numeric';
import { worldName } from './world-map';
import { ConstructionMaterials, constructionProducts, resourceBundle } from './construction-materials';
import { sourceGone } from './harvest-trips';
export type PlacementMode = 'cursor' | 'roadside';
export interface ConstructionTown extends TownState {
  camp(id?: number): Building | null;
  settlementAt(p: Point, faction?: number): number;
  settlementOf(p: Person | Building): number;
  stock(camp?: number): Resources;
  economy(camp: number): CampEconomy;
  credit(gain: Resources, camp: number): void;
  foundSettlement(camp: number): void;
  population(camp?: number): number;
  groundProblem(plot: Point[] | Footprint): string;
  fit(kind: Structure, cursor: Point, freeAngle: number, mode?: PlacementMode): Placement;
  nearbyTiles(p: Point, r: number, match: (t: Tile) => boolean): number;
  near(p: Point, r: number, match: (s: Structure) => boolean): boolean;
  canPlace(k: Structure, p: Point, angle: number): Check;
  clearTrees(points: Point[]): number;
  reveal(x: number, y: number, radius: number): void;
  assignJob(ids: number[], id: number): boolean;
  staff(): void;
  recount(): void;
  borrowWorker(b: Building): void;
  buildingAt(p: Point, includePasture?: boolean): number;
  fieldAt(p: Point): number;
  touchesSettlement(p: Point): boolean;
  roadSettlement(path: RoadPath, ignore?: number): number;
  connectRoad(road: Road): boolean;
  roadReady(id: number): boolean;
  roadWorkTarget(id: number): number;
  checkRoad(path: RoadPath, ignore: number): Check;
  reserveConstructionMaterials(work: Activity, id: number): void;
  canBuildRoad(path: RoadPath): Check;
  canPave(id: number): Check;
  canReshapeRoad(id: number, path: RoadPath): Check;
  plotObstruction(outline: Outline): string;
}
export function refuse(check: Check, reason: string): Check {
  check.reason = reason;
  return check;
}
const plotSampleScale = f32(0.98);
const foundationInset = 0.08;
// How far a plot edge may be from the road centerline and still align to it.
const roadSnapReach = 0.75;
// Scripted village layouts deliberately look for street frontage around a candidate plot.
const roadsideSearchReach = 1.6;

export function samples(shape: Footprint | Outline): Point[] {
  const out: Point[] = [],
    sampleStep = f32(0.25);
  if (shape instanceof Footprint) {
    const steps = Math.max(1, Math.ceil(f32(f32(shape.half * 2) / sampleStep)));
    for (let j = 0; j <= steps; ++j)
      for (let i = 0; i <= steps; ++i) {
        const local = point(
          f32(-shape.half + f32(f32(f32(shape.half * 2) * i) / steps)),
          f32(-shape.half + f32(f32(f32(shape.half * 2) * j) / steps)),
        );
        out.push(add(shape.center, rotated(scale(local, plotSampleScale), shape.angle)));
      }
    return out;
  }
  out.push(...shape);
  if (!shape.length) return out;
  let low = { ...shape[0] },
    high = { ...shape[0] };
  for (const p of shape) {
    low = point(Math.min(low.x, p.x), Math.min(low.y, p.y));
    high = point(Math.max(high.x, p.x), Math.max(high.y, p.y));
  }
  for (let y = f32(low.y + f32(sampleStep / 2)); y < high.y; y = f32(y + sampleStep))
    for (let x = f32(low.x + f32(sampleStep / 2)); x < high.x; x = f32(x + sampleStep))
      if (contains(shape, point(x, y))) out.push(point(x, y));
  return out;
}
export function touches(footprint: Footprint, a: Point, b: Point, margin: number): boolean {
  return (
    footprint.contains(a, margin) ||
    footprint.contains(b, margin) ||
    footprint.contains(lerp(a, b, f32(0.5)), margin)
  );
}
export function placementVariant(world: TownState['world'], kind: Structure, center: Point): number {
  const variant =
    Math.trunc(f32(hash01(world.seed(), Math.trunc(center.x * 8), Math.trunc(center.y * 8), 41) * 1e6)) >>> 0;
  // A craft station starts at level 1; its look follows its level.
  if (topLevel(kind)) return levelVariant(1);
  return kind === Structure.Chapel ? (variant & ~3) >>> 0 : variant;
}
export function editPerson(this: ConstructionTown, id: number, position: Point, health: number): boolean {
  if (
    !Number.isFinite(position.x) ||
    !Number.isFinite(position.y) ||
    !this.world.inside(position) ||
    !Number.isFinite(health) ||
    health < 0 ||
    health > 1
  )
    return false;
  for (const person of this.folk)
    if (person.id === id) {
      if (person.position.x !== position.x || person.position.y !== position.y) {
        person.position = { ...position };
        person.path = [];
        person.activity = Activity.Idle;
        person.inside = false;
        person.ordered = false;
        person.goal = { ...position };
        person.doorway = 0;
        person.entrance = { ...position };
        person.threshold = { ...position };
        this.reveal(position.x, position.y, f32(7.5));
      }
      person.health = health;
      return true;
    }
  return false;
}
export function editBuilding(
  this: ConstructionTown,
  id: number,
  center: Point,
  angle: number,
  progress: number,
  health: number,
): boolean {
  if (
    ![center.x, center.y, angle, progress, health].every(Number.isFinite) ||
    progress < 0 ||
    progress > 1 ||
    health < 0 ||
    health > 1
  )
    return false;
  for (const building of this.placed)
    if (building.id === id) {
      const draft = Object.assign(
        new Building(building.id, building.kind, center, angle, building.variant),
        building,
        { center, angle, progress, health },
      );
      for (const p of draft.footprint().corners()) if (!this.world.inside(p)) return false;
      if (livestockRecipe(building.kind) && (center.x !== building.center.x || center.y !== building.center.y || angle !== building.angle)) {
        const move = (p: Point) => add(center, rotated(sub(p, building.center), angle - building.angle));
        draft.pasture = building.pasture.map(move);
        if (draft.pasture.some(p => !this.world.inside(p))) return false;
        for (const animal of this.animals) {
          if (animal.pen !== id) continue;
          animal.position = move(animal.position);
          animal.home = move(animal.home);
          animal.path = [];
        }
      }
      Object.assign(building, draft);
      building.version = f32(building.version + 1) >>> 0;
      ++this.changes;
      this.walkRevision = 0n;
      return true;
    }
  return false;
}
export function roomToGrow(this: ConstructionTown, item: Building, next: Structure): boolean {
  const half = f32(structureSpec(next).size / 2);
  if (half <= f32(structureSpec(item.kind).size / 2)) return true;
  const grown = new Footprint(item.center, half, item.angle);
  if (this.groundProblem(grown)) return false;
  for (const other of this.placed)
    if (other.id !== item.id && grown.overlaps(other.footprint())) return false;
  if (this.placed.some(b => b.pasture.length && overlaps(grown.corners(), b.pasture))) return false;
  for (const segment of this.network.segments()) if (grown.contains(segment.a, -f32(0.1))) return false;
  return true;
}
export function field(this: ConstructionTown, id: number): Field | null {
  return this.farmland.find((f) => f.id === id) ?? null;
}
export function buildingAt(this: ConstructionTown, p: Point, includePasture = false): number {
  for (let i = f32(this.placed.length - 1); i >= 0; --i)
    if (this.placed[i].footprint().contains(p)) return this.placed[i].id;
  if (includePasture)
    for (const shed of this.placed) if (shed.pasture.length && contains(shed.pasture, p)) return shed.id;
  return -1;
}
export function fieldAt(this: ConstructionTown, p: Point): number {
  for (const item of this.farmland) if (contains(item.outline, p)) return item.id;
  return -1;
}
/** Why nothing is staked beyond the play area. */
export const beyondNote = 'Beyond the living shore';
export function groundProblem(this: ConstructionTown, plot: Point[] | Footprint): string {
  const points = plot instanceof Footprint ? samples(plot) : plot;
  // Sample terrain under the foundation, and check discovery and landmarks out to the plot edge.
  const terrainScale = plot instanceof Footprint && plot.half > 0
    ? Math.max(0, plot.half - foundationInset) / (plot.half * plotSampleScale)
    : 1;
  for (const p of points) {
    const tile = this.world.cell(p);
    if (!tile || !this.world.revealed(p)) return 'Unexplored land';
    if (!inBounds(this, p)) return beyondNote;
    // Within Ymir's brow the old anchorage lies under the valley's meadow (`brow-shaping.ts`): its tiles are ground.
    const underMeadow = !!browOf(this.world) && !!this.world.giant()?.covers(p);
    if (!underMeadow && this.world.giant()?.covers(p)) return 'The World Tree';
    if (inArea(this.realmArea, p)) return 'Another world';
    const terrain = underMeadow ? tile.terrain : this.world.terrainAt(plot instanceof Footprint ? lerp(plot.center, p, terrainScale) : p);
    if (isWater(terrain)) return 'Water';
    if (terrain === Terrain.Mountain) return 'Mountains';
    if (terrain === Terrain.Ice) return 'Ice';
    if (terrain === Terrain.Lava) return 'Lava';
    if (terrain === Terrain.Rock && !(plot instanceof Footprint)) return 'Rocky ground';
    if (placeOn(this.world.dungeons(), tile) >= 0) return 'A dungeon entrance';
  }
  return '';
}
export function fit(
  this: ConstructionTown, kind: Structure, cursor: Point, freeAngle: number, mode: PlacementMode = 'cursor',
): Placement {
  const half = f32(structureSpec(kind).size / 2),
    reach = mode === 'roadside' && kind !== Structure.Torch ? roadsideSearchReach : roadSnapReach,
    snapDistance = f32(half + reach);
  if (kind === Structure.Torch) {
    let nearest = cursor,
      best = Infinity;
    for (const segment of this.network.builtSegments()) {
      const p = closestOnSegment(cursor, segment.a, segment.b), gap = distance(p, cursor);
      if (gap <= snapDistance && gap < best) {
        best = gap;
        nearest = p;
      }
    }
    return new Placement(nearest, 0, Number.isFinite(best));
  }
  const match = this.network.distance(cursor),
    gap = match.distance;
  if (gap > snapDistance) return new Placement(cursor, freeAngle, false);
  const on = match.onRoad!,
    tangent = match.tangent!;
  let best = new Placement(),
    bestError = Infinity;
  const alignDoor = (anchor: Point, direction: Point): void => {
    for (let attempt = 0; attempt < 8; ++attempt) {
      let normal = point(-direction.y, direction.x);
      const side = sub(cursor, anchor);
      if (f32(f32(normal.x * side.x) + f32(normal.y * side.y)) < 0) normal = scale(normal, -1);
      const spot = new Placement(
          add(anchor, scale(normal, f32(f32(TownState.roadHalfWidth + f32(0.1)) + half))),
          f32(Math.atan2(normal.x, -normal.y)),
          true,
        ),
        probe = new Building(
          0,
          kind,
          spot.center,
          spot.angle,
          placementVariant(this.world, kind, spot.center),
        ),
        atDoor = this.network.distance(probe.threshold()).tangent!;
      const error = Math.abs(f32(f32(normal.x * atDoor.x) + f32(normal.y * atDoor.y)));
      if (error < bestError) {
        best = spot;
        bestError = error;
      }
      if (error < f32(1e-4)) return;
      direction = atDoor;
    }
  };
  alignDoor(on, tangent);
  if (bestError >= f32(1e-4)) {
    const along = rotated(point(1, 0), best.angle);
    for (const shift of [f32(0.05), -f32(0.05), f32(0.1), -f32(0.1), f32(0.2), -f32(0.2)]) {
      alignDoor(add(on, scale(along, shift)), tangent);
      if (bestError < f32(1e-4)) break;
    }
  }
  return best;
}

export function buildingSite(
  this: ConstructionTown, kind: Structure, cursor: Point, freeAngle: number,
): { spot: Placement; check: Check } {
  const spot = this.fit(kind, cursor, freeAngle), check = this.canPlace(kind, spot.center, spot.angle);
  if (spot.snapped && !check.ok && kind !== Structure.Torch) {
    const free = this.canPlace(kind, cursor, freeAngle);
    if (free.ok) return { spot: new Placement(cursor, freeAngle, false), check: free };
  }
  return { spot, check };
}
// The preview asks about the same doorway every frame. Even nearby doors can straddle a wall.
const doorways = new WeakMap<Float32Array, Map<string, boolean>>();
function blocksDoor(wall: Footprint, door: Point, kind: Structure): boolean {
  // A resident needs room for their feet. A crafter also works out here in front of the station.
  return topLevel(kind) ? wall.contains(door, f32(0.45)) : footBlockedBy(door, wall);
}
export function doorReached(grid: WalkGrid, from: Point, door: Point): boolean {
  let known = doorways.get(grid.costs);
  if (!known) doorways.set(grid.costs, (known = new Map()));
  const key = `${from.x},${from.y}>${door.x},${door.y}`;
  let reached = known.get(key);
  if (reached === undefined) {
    if (known.size > 512) known.clear();
    known.set(key, (reached = grid.path(from, door).length > 0));
  }
  return reached;
}
export function canPlace(this: ConstructionTown, kind: Structure, center: Point, angle: number): Check {
  const spec = structureSpec(kind);
  if (!spec) return new Check(false, 'Choose a building');
  const check = new Check(false, '', spec.cost.clone()),
    village = this.settlementAt(center);
  if (!spec.buildable) return refuse(check, 'Grows from an earlier stage');
  // A stake is allowed in the battle too (the user, 2026-12-02: "And let buildings be built during battle too.").
  if (this.population(village) < spec.requiredPopulation)
    return refuse(check, 'Needs ' + spec.requiredPopulation + ' people in this village');
  if (isSeat(kind) && odinOf(this)) return refuse(check, 'Choose a building');
  if (kind === Structure.Torch) {
    let onRoad = false;
    for (const segment of this.network.builtSegments())
      if (segmentDistance(center, segment.a, segment.b) <= TownState.roadHalfWidth) onRoad = true;
    if (!onRoad) return refuse(check, 'Torches need a completed road');
    for (const b of this.placed)
      if (b.footprint().contains(center, f32(0.15))) return refuse(check, 'Occupied');
    check.ok = true;
    return check;
  }
  const footprint = new Footprint(center, f32(spec.size / 2), angle),
    // A wall is staked tile by tile up to the rock and the water: its own tile's ground is what counts.
    problem = this.groundProblem(kind === Structure.Wall ? [center] : footprint);
  if (problem) return refuse(check, problem);
  for (const other of this.placed) {
    if (footprint.overlaps(other.footprint())) return refuse(check, 'Occupied');
    if (other.pasture.length && overlaps(other.pasture, footprint.corners())) return refuse(check, 'Pasture in the way');
  }
  for (const other of this.placed) {
    // A wall has no door to keep clear.
    if (other.kind === Structure.Torch || other.kind === Structure.Wall) continue;
    if (blocksDoor(footprint, other.door(), other.kind)) return refuse(check, 'Blocks a door');
  }
  for (const segment of this.network.segments())
    if (touches(footprint, segment.a, segment.b, TownState.roadHalfWidth))
      return refuse(check, 'On the road');
  for (const item of this.farmland)
    if (overlaps(footprint.corners(), item.outline)) return refuse(check, 'Fields in the way');
  if (kind === Structure.Lumberyard && !this.nearbyTiles(center, f32(4.5), (t) => t.trees > 0))
    return refuse(check, 'Needs forest close by');
  if (kind === Structure.Quarry && !this.nearbyTiles(center, f32(3.5), (t) => isStone(t.terrain)))
    return refuse(check, 'Needs rocky ground close by');
  // A wall is built from either side, as a road is from its front.
  if (kind === Structure.Wall) {
    check.ok = true;
    return check;
  }
  // Builders work from the doorway, so a plot nobody can walk to would stand unbuilt for good.
  const origin = odinOf(this)?.position ?? this.camp(village)?.door();
  const door = new Building(-1, kind, center, angle, placementVariant(this.world, kind, center)).door();
  if (origin && this.grid.costs.length && distance(origin, door) > 0.05 && !doorReached(this.grid, origin, door))
    return refuse(check, 'Builders cannot reach its door');
  // A route can still cross a foundation whose walls have yet to enter the walking grid.
  if (this.placed.some(other => other.kind !== Structure.Torch && blocksDoor(other.footprint(), door, kind)))
    return refuse(check, 'Blocks a door');
  check.ok = true;
  return check;
}
export function place(this: ConstructionTown, kind: Structure, center: Point, angle: number): boolean {
  this.unfounded = false;
  if (!this.canPlace(kind, center, angle).ok) return false;
  const spec = structureSpec(kind),
    village = this.settlementAt(center);
  const variant = placementVariant(this.world, kind, center),
    item = new Building(this.nextId++, kind, { ...center }, angle, variant);
  item.progress = 0;
  item.faction = this.controlFaction;
  item.village = kind === Structure.Camp ? item.id : village;
  item.materials.required = spec.cost.clone();
  this.placed.push(item);
  coverDeposits(this.world, item.footprint());
  if (kind === Structure.Camp) {
    this.foundSettlement(item.id);
  }
  this.reserveConstructionMaterials(Activity.Building, item.id);
  this.reveal(center.x, center.y, f32(7 + spec.size));
  ++this.changes;
  return true;
}
export function completeConstruction(this: ConstructionTown): void {
  for (const item of this.placed) {
    const newlyBuilt = !item.built();
    for (const product of constructionProducts)
      item.materials.delivered.add(resourceBundle(product, item.materials.missing(product)));
    item.progress = 1;
    if (newlyBuilt) finishedBuilding(this, item);
  }
  for (const road of this.network.list) {
    for (const product of constructionProducts)
      road.materials.delivered.add(resourceBundle(product, road.materials.missing(product)));
    const wasLaid = road.built >= 1;
    road.built = 1;
    if (!wasLaid) finishedRoad(this, road);
    if (road.paving >= 0) {
      road.paved = true;
      road.paving = -1;
    }
  }
  for (const item of this.placed)
    this.credit(new Resources(0, this.clearTrees(samples(item.footprint()))), this.settlementOf(item));
  for (const road of this.network.roads())
    this.credit(new Resources(0, this.clearTrees(flatten(road.path, f32(0.2)))), road.village);
  this.staff();
  ++this.roadChanges;
  ++this.changes;
}
export function checkRoad(this: ConstructionTown, path: RoadPath, ignore: number): Check {
  const check = new Check();
  if (path.length < 2) return refuse(check, 'Hold and draw a road');
  const total = pathLength(path);
  if (total < f32(0.5)) return refuse(check, 'Too short');
  if (total > TownState.maxRoadLength) return refuse(check, 'Too long');
  const line = flatten(path, f32(0.2));
  let connected = this.touchesSettlement(line[0]) || this.touchesSettlement(line[f32(line.length - 1)]),
    span = 0,
    bridged = 0;
  for (let i = 0; i < line.length; ++i) {
    const p = line[i],
      end = i === 0 || f32(i + 1) === line.length,
      tile = this.world.cell(p);
    if (!tile || !this.world.revealed(p)) return refuse(check, 'Unexplored land');
    if (!inBounds(this, p)) return refuse(check, beyondNote);
    const terrain = this.world.terrainAt(p);
    if (terrain === Terrain.Sea) return refuse(check, 'Cannot bridge the sea');
    if (terrain === Terrain.Water) {
      if (end) return refuse(check, 'A bridge needs dry banks');
      const step = distance(p, line[f32(i - 1)]);
      span = f32(span + step);
      bridged = f32(bridged + step);
      if (span > TownState.maxBridgeSpan) return refuse(check, 'Bridge too long');
    } else span = 0;
    // A mountain is the tile's own ground, as walking reads it: the smooth field can call a point at a ridge's foot a
    // mountain while its tile is open grass (the user, 2026-12-02: "it says I can't build because of mountains though
    // it is not a mountain").
    if (tile.terrain === Terrain.Mountain) return refuse(check, 'Mountains');
    if (terrain === Terrain.Ice) return refuse(check, 'Ice');
    if (terrain === Terrain.Lava) return refuse(check, 'Lava');
    if (placeOn(this.world.dungeons(), tile) >= 0) return refuse(check, 'A dungeon entrance');
    for (const item of this.placed) {
      if (
        item.kind !== Structure.Torch &&
        item.footprint().contains(p, end ? -f32(0.05) : f32(TownState.roadHalfWidth - f32(0.1)))
      )
        return refuse(check, 'Building in the way');
      if (item.pasture.length && outlineDistance(item.pasture, p) < TownState.roadHalfWidth)
        return refuse(check, 'Pasture in the way');
    }
    if (this.fieldAt(p) >= 0) return refuse(check, 'Fields in the way');
    connected = connected || this.network.distance(p, ignore).distance < TownState.roadHalfWidth;
  }
  if (ignore >= 0) {
    connected = false;
    for (const end of [line[0], line[f32(line.length - 1)]])
      connected =
        connected ||
        this.network.distance(end, ignore).distance <= TownState.joinReach ||
        this.buildingAt(end) >= 0 ||
        this.placed.some((b) => b.faction === this.controlFaction && b.footprint().contains(end, TownState.joinReach));
    for (const p of line)
      connected = connected || this.network.distance(p, ignore).distance < TownState.roadHalfWidth;
  }
  if (bridged > 0) {
    check.cost.wood = Math.ceil(f32(bridged * 3));
    check.cost.stone = Math.ceil(bridged);
  }
  const old = this.network.road(ignore);
  if (old) {
    check.cost.wood = Math.max(0, check.cost.wood - old.materials.required.wood);
    check.cost.stone = Math.max(0, check.cost.stone - old.materials.required.stone);
  }
  const probe = new Road(ignore, path, line);
  probe.faction = this.controlFaction;
  if (!this.connectRoad(probe)) return refuse(check, 'Join a building or an existing road');
  const duplicate = flatten(path, f32(0.2));
  if (duplicate.length && duplicate.every((p) => this.network.distance(p, ignore).distance <= f32(0.12)))
    return refuse(check, 'Road already exists');
  check.ok = true;
  return check;
}
export function canBuildRoad(this: ConstructionTown, path: RoadPath): Check {
  return this.checkRoad(path, -1);
}
export function buildRoad(this: ConstructionTown, path: RoadPath): boolean {
  this.unfounded = false;
  const check = this.canBuildRoad(path);
  if (!check.ok) return false;
  const id = this.network.add(path),
    road = this.network.road(id)!;
  road.faction = this.controlFaction;
  road.materials.required = check.cost;
  if (!this.connectRoad(road)) {
    this.network.remove(id);
    return false;
  }
  coverRoadDeposits(this.world, road.line, TownState.roadHalfWidth);
  this.reserveConstructionMaterials(Activity.Roadwork, id);
  this.reveal(path[0].point.x, path[0].point.y, 4);
  this.reveal(path[f32(path.length - 1)].point.x, path[f32(path.length - 1)].point.y, 4);
  this.roadChanged(false);
  return true;
}
export function canPave(this: ConstructionTown, id: number): Check {
  const check = new Check(),
    road = this.network.road(id);
  if (!road) return refuse(check, 'No road there');
  if (road.faction !== this.controlFaction) return refuse(check, 'This road belongs to a neutral settlement');
  if (road.paved || road.paving >= 0) return refuse(check, 'Already paved');
  if (road.built < 1) return refuse(check, 'Lay the road first');
  const length = road.length();
  check.cost = new Resources(0, 0, Math.ceil(f32(length * f32(0.8))));
  check.ok = true;
  return check;
}
export function pave(this: ConstructionTown, id: number): boolean {
  const check = this.canPave(id);
  if (!check.ok) return false;
  const road = this.network.road(id)!;
  road.materials = new ConstructionMaterials(check.cost);
  road.paving = 0;
  this.reserveConstructionMaterials(Activity.Roadwork, id);
  this.roadChanged();
  return true;
}
export function canReshapeRoad(this: ConstructionTown, id: number, path: RoadPath): Check {
  const road = this.network.road(id);
  return road ? this.checkRoad(path, id) : refuse(new Check(), 'No such road');
}
export function reshapeRoad(this: ConstructionTown, id: number, path: RoadPath): boolean {
  const check = this.canReshapeRoad(id, path);
  if (!check.ok) return false;
  const road = this.network.road(id)!;
  road.materials.required.add(check.cost);
  this.network.reshape(id, path);
  this.connectRoad(road);
  coverRoadDeposits(this.world, road.line, TownState.roadHalfWidth);
  this.reserveConstructionMaterials(Activity.Roadwork, id);
  for (const anchor of path) this.reveal(anchor.point.x, anchor.point.y, 4);
  this.roadChanged(false);
  return true;
}
/** Ground already claimed by another field, enclosure, building or road. */
export function plotObstruction(this: ConstructionTown, outline: Outline): string {
  for (const item of this.placed) {
    if (overlaps(item.footprint().corners(), outline)) return 'Occupied';
    if (item.pasture.length && overlaps(item.pasture, outline)) return 'Pasture in the way';
  }
  for (const field of this.farmland) if (overlaps(field.outline, outline)) return 'Occupied';
  for (const road of this.network.roads())
    for (const p of road.line)
      if (outlineDistance(outline, p) < TownState.roadHalfWidth) return 'Road in the way';
  return '';
}
export function canDemolish(this: ConstructionTown, p: Point): Check {
  const target = clearTargetAt(this as unknown as Town, p);
  return target ? canClear(this as unknown as Town, target.kind, target.id) : new Check(false, 'Nothing to clear');
}
export function raze(this: ConstructionTown, id: number): void {
  const lostCamp = !!this.camp(id);
  this.placed = this.placed.filter((b) => b.id !== id);
  if (lostCamp) {
    for (const state of this.neutralSettlements) if (state.camp === id) state.camp = -1;
    this.villages = this.villages.filter((v) => v.camp !== id);
    for (const b of this.placed) if (b.village === id) b.village = this.settlementAt(b.center, b.faction);
    for (const r of this.network.list)
      if (r.village === id) r.village = this.settlementAt(r.along(r.constructionStart), r.faction);
    for (const field of this.farmland)
      if (field.village === id) field.village = this.settlementAt(centroid(field.outline), field.faction);
  }
  for (const person of this.folk) {
    if (lostCamp && person.village === id) person.village = this.settlementAt(person.position, person.faction);
    if (person.home === id) person.home = -1;
    if (person.job === id) person.job = -1;
    if (person.task === Activity.Building && person.taskSite === id) person.task = Activity.Idle;
    if (person.target === id) {
      person.activity = Activity.Idle;
      person.inside = false;
      person.path = [];
    }
  }
  this.recount();
  ++this.changes;
}
/** Clears the thing at `p` at once; residents use `markClear` instead. */
export function demolish(this: ConstructionTown, p: Point): boolean {
  const target = clearTargetAt(this as unknown as Town, p);
  return !!target && clearNow(this as unknown as Town, target.kind, target.id);
}
/**
 * How the play area renews itself between the days: once a minute a quarried rock in it comes back with chance
 * `rock` and a missing tree with chance `tree`, a tree only on the half away from the way in (`onField`). The land beyond the play area is only seen, so everything Odin's side
 * builds from must come back within the play area, and soon enough for a game that never ends. Each "Quickening land"
 * adds `quicken` draws to the minute's one: a chance c taken n times is 1 - (1 - c)^(1 + quicken * n), always below 1.
 */
// No chance in what comes back (the user, 2026-12-02: "don't put probability on resource generation"): every minute a
// quarried rock of the play area is whole again and a felled tree stands again ("there is far too little stone").
export const shoreRenewal = { rock: 1, tree: 1, quicken: 0.5 };
/** The minute's chance of `chance` after `picks` of "Quickening land". */
export const renewalChance = (chance: number, picks: number): number =>
  1 - Math.pow(1 - chance, 1 + shoreRenewal.quicken * picks);
/**
 * Trees and stone come back: across the whole map once a day, and with `minute` given, in the play area alone at the
 * quicker rates of `shoreRenewal`.
 */
export function regrow(this: ConstructionTown, minute?: number): void {
  const trees = 1, stone = 2, quick = minute !== undefined,
    area = quick ? playArea(this.world) : null, field = bounded(this) ? playArea(this.world).field : null,
    picks = quick ? perkCount(this, 'land:renew') : 0,
    rockChance = quick ? renewalChance(shoreRenewal.rock, picks) : f32(0.1),
    treeChance = quick ? renewalChance(shoreRenewal.tree, picks) : f32(0.2),
    rockSalt = quick ? (minute + 0x2e17) >>> 0 : (this.days + 0x51a7) >>> 0, treeSalt = quick ? (minute + 0x7a11) >>> 0 : this.days >>> 0;
  const taken = new Uint8Array(f32(this.world.width() * this.world.height())),
    mark = (p: Point, reserved = trees | stone): void => {
      const x = Math.floor(p.x),
        y = Math.floor(p.y);
      if (this.world.inside(x, y)) taken[f32(f32(y * this.world.width()) + x)] |= reserved;
    };
  // Trees occupy their cell. A roadside deposit is reserved only if its base falls inside the road.
  for (const road of this.network.roads())
    for (let s = 0; s <= 1; s = f32(s + f32(f32(0.3) / Math.max(1, road.length())))) mark(road.along(s), trees);
  for (const item of this.placed) {
    for (const p of samples(item.footprint())) mark(p);
    if (item.pasture.length) for (const p of samples(item.pasture)) mark(p);
  }
  for (const item of this.farmland) for (const p of samples(item.outline)) mark(p);
  const left = area ? area.box.left : 0, top = area ? area.box.top : 0,
    right = area ? area.box.right : this.world.width(), bottom = area ? area.box.bottom : this.world.height();
  for (let y = top; y < bottom; ++y)
    for (let x = left; x < right; ++x) {
      if (area && !area.inside[y * area.width + x]) continue;
      const tile = this.world.at(x, y);
      // Exhausted natural stone slowly returns (10% per game day), using a
      // separate deterministic salt. Roads, buildings and fields reserve land.
      if (
        tile.terrain === Terrain.Rock && tile.quarried && !(taken[y * this.world.width() + x] & stone) &&
        hash01(this.world.seed(), x, y, rockSalt) < rockChance &&
        this.network.distance(rockPosition(x, y)).distance > TownState.roadHalfWidth
      ) {
        tile.quarried = false;
        // Between the days the rock is seen coming back: its row is drawn again.
        if (quick) this.sceneryChanged(y * this.world.width() + x);
      }
      // On the field, the play area's half toward the way in, no tree grows back (`onField`).
      if (
        tile.trees < tile.wild &&
        !taken[f32(f32(y * this.world.width()) + x)] &&
        !field?.[y * this.world.width() + x] &&
        hash01(this.world.seed(), x, y, treeSalt) < treeChance
      ) {
        ++tile.trees;
        if (quick) this.sceneryChanged(y * this.world.width() + x);
        const at = point(x + 0.5, y + 0.5);
        if (this.world.revealed(at) && this.timberEvents.length < 512)
          this.timberEvents.push({ serial: this.nextTreeEvent++, kind: TreeWorkKind.Regrow,
            person: -1, cell: y * this.world.width() + x, index: tile.trees - 1, worker: at, at: this.time });
      }
    }
}
export function setWorkers(this: ConstructionTown, id: number, workers: number): boolean {
  for (const item of this.placed) {
    if (item.id !== id || item.faction !== this.controlFaction) continue;
    const jobs = structureSpec(item.kind).jobs,
      before = item.workers;
    item.wanted = clamp(workers, 0, jobs);
    for (let i = f32(this.folk.length - 1); i >= 0 && item.workers > item.wanted; --i)
      if (this.folk[i].job === id) {
        const p = this.folk[i];
        p.job = -1;
        --item.workers;
      }
    this.staff();
    if (item.workers < item.wanted) this.borrowWorker(item);
    if (item.workers === before) return false;
    ++this.changes;
    return true;
  }
  return false;
}
export function borrowWorker(this: ConstructionTown, to: Building): void {
  let donor: Building | null = null,
    best = 0;
  for (const item of this.placed) {
    if (item.id === to.id || item.workers === 0 || this.settlementOf(item) !== this.settlementOf(to))
      continue;
    const score = item.workers;
    if (!donor || score > best) {
      donor = item;
      best = score;
    }
  }
  if (!donor) return;
  for (let i = f32(this.folk.length - 1); i >= 0; --i) {
    const p = this.folk[i];
    if (
      p.job === donor.id && p.faction === to.faction &&
      p.role === Role.Resident &&
      yardFits(p, to.kind) &&
      p.autoMode &&
      !p.ordered
    ) {
      p.job = to.id;
      p.activity = Activity.Idle;
      p.until = this.time;
      if (donor.wanted > f32(donor.workers - 1)) donor.wanted = f32(donor.workers - 1);
      this.notify(
        p.name +
          ' moves from the ' +
          structureSpec(donor.kind).name +
          ' to the ' +
          structureSpec(to.kind).name,
      );
      this.recount();
      return;
    }
  }
}
/** A lumberyard takes no miner and a quarry no woodcutter (`kind-varieties.ts`). */
const yardFits = (p: Person, kind: Structure): boolean =>
  kind === Structure.Lumberyard ? gathersOwn(p, false) : kind === Structure.Quarry ? gathersOwn(p, true) : true;
export function recount(this: ConstructionTown): void {
  for (const item of this.placed) item.workers = 0;
  for (const person of this.folk)
    if (person.job >= 0 && !person.stressRecovery) for (const item of this.placed) if (item.id === person.job && item.faction === person.faction) ++item.workers;
}
export function employed(this: ConstructionTown): number {
  let total = 0;
  for (const item of this.placed) if (item.faction === this.controlFaction) total = f32(total + item.workers);
  return total;
}
export function staff(this: ConstructionTown): void {
  this.recount();
  for (const item of this.placed) {
    // A building that only served residents stands inert: nobody is put to work there.
    if (!item.built() || servesResidentsOnly(item.kind)) continue;
    const jobs = structureSpec(item.kind).jobs,
      cap = item.wanted < 0 ? jobs : Math.min(jobs, item.wanted);
    for (const person of this.folk) {
      if (item.workers >= cap) break;
      if (
        person.role !== Role.Resident ||
        person.faction !== item.faction ||
        person.job >= 0 ||
        !person.autoMode ||
        person.ordered ||
        this.settlementOf(person) !== this.settlementOf(item) ||
        !yardFits(person, item.kind)
      )
        continue;
      person.job = item.id;
      ++item.workers;
    }
  }
}
export function roadAccess(this: ConstructionTown, footprint: Footprint): boolean {
  return this.network
    .segments()
    .some((segment) => touches(footprint, segment.a, segment.b, f32(TownState.roadHalfWidth + f32(0.7))));
}
export function constructionRoad(this: ConstructionTown, id: number): number {
  const place = this.building(id);
  if (!place || place.built() || place.progress > 0) return -1;
  const footprint = place.footprint(),
    margin = f32(TownState.roadHalfWidth + f32(0.7));
  let best = Infinity,
    found = -1;
  for (const road of this.network.roads()) {
    let beside = false;
    for (let i = 1; i < road.line.length && !beside; ++i)
      beside = touches(footprint, road.line[f32(i - 1)], road.line[i], margin);
    if (!beside) continue;
    if (this.roadReady(road.id)) {
      const laid = road.laidLine();
      for (let i = 1; i < laid.length; ++i)
        if (touches(footprint, laid[f32(i - 1)], laid[i], margin)) return -1;
    }
    const work = this.network.road(this.roadWorkTarget(road.id));
    if (work && (work.built < 1 || work.wear >= 1)) {
      const gap = distance(work.workPoint(), place.center);
      if (gap < best) {
        best = gap;
        found = work.id;
      }
    }
  }
  return found;
}
export function touchesSettlement(this: ConstructionTown, end: Point): boolean {
  return (
    this.network.distance(end).distance <= TownState.joinReach ||
    this.placed.some((b) => b.footprint().contains(end, TownState.joinReach))
  );
}
export function near(
  this: ConstructionTown,
  center: Point,
  radius: number,
  match: (kind: Structure) => boolean,
  faction = this.controlFaction,
): boolean {
  return this.placed.some((b) => b.faction === faction && match(b.kind) && distance(b.center, center) <= radius);
}
export function nearbyTiles(
  this: ConstructionTown,
  center: Point,
  radius: number,
  match: (tile: Tile) => boolean,
): number {
  let count = 0;
  for (
    let y = f32(Math.trunc(f32(center.y - radius)) - 1);
    y <= f32(Math.trunc(f32(center.y + radius)) + 1);
    ++y
  )
    for (
      let x = f32(Math.trunc(f32(center.x - radius)) - 1);
      x <= f32(Math.trunc(f32(center.x + radius)) + 1);
      ++x
    )
      if (
        this.world.inside(x, y) &&
        distance(point(f32(x + f32(0.5)), f32(y + f32(0.5))), center) <= radius &&
        match(this.world.at(x, y))
      )
        ++count;
  return count;
}
export function clearTrees(this: ConstructionTown, points: Point[]): number {
  let wood = 0;
  for (const p of points) {
    const x = Math.floor(p.x),
      y = Math.floor(p.y);
    if (!this.world.inside(x, y)) continue;
    const cell = this.world.at(x, y);
    wood = f32(wood + f32(cell.trees * 2));
    cell.trees = 0;
    sourceGone(this, y * this.world.width() + x);
  }
  return wood;
}
export function reveal(this: ConstructionTown, x: number, y: number, radius: number): void {
  const fire = this.world.volcano();
  const foundFire = fire && fire.inSight({ center: point(x, y), radius }) && !this.world.revealed(fire.center());
  this.world.reveal(x, y, radius);
  const discovered = this.world.discover();
  if (foundFire || discovered.length) {
    // Seeing a landmark changes no walkable tile. Preserve a pending rebuild from an actual edit.
    const gridCurrent = this.walkRevision === this.changes;
    ++this.changes;
    if (gridCurrent) this.walkRevision = this.changes;
    if (foundFire && !discovered.length) this.volcanoRevision = this.objectRevision();
  }
  // In a game kept to the play area the land beyond is only seen: what stands there is not announced.
  if (bounded(this)) return;
  for (const site of discovered) {
    const found = this.world.dungeons()[site];
    this.notify('Discovered ' + found.name + ', a way to ' + worldName(this.world.destination(found)));
  }
}
export function takeNotice(this: ConstructionTown): string {
  if (!this.notices.length) return '';
  const text = this.notices.shift()!;
  let repeats = 1;
  while (this.notices.length && this.notices[0] === text) {
    this.notices.shift();
    ++repeats;
  }
  return repeats > 1 ? text + ' (x' + repeats + ')' : text;
}
