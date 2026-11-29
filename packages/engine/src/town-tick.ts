import { isOdin } from './odin-identity';
import { stepOdin } from './odin-player';
import { stepBand } from './odin-band';
// Fixed-step activity execution. Resident priorities are selected by unit-scheduler.
import { PeopleTown } from './town-people';
import { Person, Activity, Race, TreeWorkKind } from './person';
import { landOnDungeon, targetedDungeon } from './dungeon-siege';
import { landShots, looseShot, stepSwing, withinBlow, type Swing } from './swing';
import { reachOf } from './town-monsters';
import { Structure, Product, Resources, structureSpec, buildWork } from './building-catalog';
import { Point, distance, lerp } from './geometry';
import { Terrain } from './world-types';
import { lavaHealthPerSecond } from './walk-paths';
import { f32 as f, clamp } from './numeric';
import * as mining from './mining';
import { canHarvest, harvestAmount, harvestProduct } from './harvest-material';
import { collectSeconds, hammerContact, harvestTiming, harvestDuration, harvestSwingPeriod, miningStageAtContact, roadCrewStep, roadWorkRate, workImpactBetween } from './work-timing';
import { animalSpec } from './wildlife';
import { unitsMoved } from './nearby-units';
import { stepFlight } from './worker-flight';
import { sheltering, stepDefence, stepShelter } from './settlement-defence';
import { separatePeople, roadWorkSpot, buildingWorkSpot, waitsForFront, roadLayReach } from './person-navigation';
import { emptyHanded } from './construction-work';
import type { Town } from './town';
import { type Building, walkingObstacles } from './town-models';
import { resourceAmount } from './construction-materials';
import { processingRecipe } from './town-production';
import { digsRoads, equippedItem, workEfficiency } from './equipment';
import { keepsLoadAfield, runMode, tidyModes, updateMode } from './unit-behaviour';
import { layLoad, tidyLoads } from './ground-loads';
import { drawToOdin, stowOdin } from './odin-pouch';
import { partTrip, sourceGone, takeOne, takenFrom, tripShare } from './harvest-trips';
import { isTreeBorn } from './sprout-rules';
import { landHeal, tryHealing } from './sprout-healing';
import { treePosition } from './world-map';
import { prepareBuildingRepair, restoreBuildingHealth } from './building-repair';
import { playerFaction } from './faction';
import { advanceClearing } from './town-clearing';
import { spotVolcano } from './town-vision';
export interface TickTown extends PeopleTown {
  processProduction(place: Building, dt: number): void;
  prepareConstruction(p: Person, work: Activity, id: number): boolean;
  stir(dt: number): void;
  settlementAt(p: Point): number;
  stock(id?: number): Resources;
  walkingSpeed(p: Person): number;
  fight(p: Person, dt: number): void;
  reveal(x: number, y: number, radius: number): void;
  walk(p: Person, dt: number): void;
  arrive(p: Person): void;
  constructionTree(p: Person, activity: Activity, target: number, laying?: boolean): number;
  fellTree(p: Person, cell: number, from?: Point): boolean;
  staff(): void;
  roadWorkTargetFor(p: Person): number;
  startFelling(p: Person, around: Point, reach: number): boolean;
  startMining(p: Person, around: Point, reach: number): boolean;
  raiding(): boolean;
  think(p: Person): void;
  recount(): void;
  strikeDown(p: Person, cause: string): void;
  advanceThor(dt: number): void;
}
export function dangerNear(town: TickTown, p: Person): boolean {
  const notice = p.ordered ? 6 : town.raiding() ? 10 : 5;
  const dangerous = (threat: ReturnType<TickTown['monsters']>[number]): boolean => {
    if (threat.animal !== null && (!threat.angry || !animalSpec(threat.animal).defends)) return false;
    if (!(threat.health > 0) || threat.insideLair) return false;
    const gap = distance(threat.position, p.position);
    return (
      gap <= notice &&
      (!threat.giant() || threat.angry) &&
      (threat.raider || threat.angry || gap < f(2.5)) &&
      town.map().revealed(threat.position)
    );
  };
  return town.monsters().some(dangerous) || town.wildlife().some(dangerous);
}
/** A measuring script may listen for the laps of a tick; nothing in the game does. */
export const tickProbe: { lap: ((part: string) => void) | null } = { lap: null };
/** A swing's contact: the blow lands, or a shot is loosed, only on a target still within reach; else it misses. */
export function landSwing(town: Town, p: Person, swing: Swing): boolean {
  if (swing.ally !== undefined) return landHeal(town, p, town.person(swing.ally));
  if (swing.gate >= 0) return landOnDungeon(town, p, swing.gate);
  const foe = town.creatureTarget(swing.foe);
  if (!withinBlow(p, foe, reachOf(p))) return false;
  if (swing.ranged) looseShot(town, p, foe);
  else town.strike(p, foe);
  return true;
}
const landing = (town: TickTown) => (p: Person, swing: Swing) => landSwing(town as unknown as Town, p, swing);
export function tick(this: TickTown, dt: number): void {
  tickProbe.lap?.('start');
  unitsMoved(this);
  this.timberEvents = this.timberEvents.filter((event) => this.time - event.at <= 2);
  if (this.walkRevision !== this.changes) {
    this.walkRevision = this.changes;
    const walls = walkingObstacles(this.placed);
    this.grid.rebuild(this.world, this.network, walls);
  }
  this.stir(dt);
  if (this.controlFaction === playerFaction) this.advanceThor(dt);
  if (this.controlFaction === playerFaction) {
    advanceClearing(this as unknown as Town, dt);
  }
  tickProbe.lap?.('monsters and upkeep');
  tidyLoads(this);
  tidyModes(this as Town);
  stepBand(this as Town);
  tickProbe.lap?.('band');
  const seat = this.camp()?.id ?? -1;
  // What a tree child could have to fight: gathered once, so that each of them asks only how near it is.
  const abroad: Point[] = [];
  for (const m of this.beasts) if (m.health > 0 && !m.insideLair) abroad.push(m.position);
  for (const m of this.animals) if (m.angry && m.health > 0) abroad.push(m.position);
  const foeNear = (at: Point): boolean => {
    for (const foe of abroad) if (Math.abs(foe.x - at.x) <= 10 && Math.abs(foe.y - at.y) <= 10) return true;
    return false;
  };
  landShots(this as unknown as Town);
  const land = landing(this);
  for (let i = 0; i < this.folk.length; ++i) {
    const p = this.folk[i];
    if (p.faction !== this.controlFaction) continue;
    const odin = isOdin(p);
    // A swing plays to its end: nothing moves, turns or acts the unit meanwhile, the player's walk included.
    if (p.swing && stepSwing(this as unknown as Town, p, land)) continue;
    if (odin && stepOdin(this as Town, p, dt)) continue;
    // The downed lie still: no needs, work or fighting until tended or dead.
    if (p.downedAt >= 0) continue;
    // A transferred shovel or an older save may leave a road order midway through a delivery or a stroke.
    if ((p.task === Activity.Roadwork || p.activity === Activity.Roadwork) && !digsRoads(p)) {
      if (p.task === Activity.Roadwork) {
        p.task = Activity.Idle;
        p.taskSite = -1;
        p.ordered = p.approachingOrder = p.aggressive = false;
        p.autoMode = true;
      }
      p.supplyTarget = p.tree = -1;
      p.supplyRoad = false;
      if (p.activity !== Activity.Fighting && !p.inside && !p.crossingDoorway()) {
        p.activity = Activity.Idle;
        p.target = -1;
        p.path = [];
        p.until = this.time;
      }
    }
    const storageCamp = this.settlementAt(p.position),
      treasury = this.stock(storageCamp);
    const sprout = p.race === Race.TreeBorn;
    // Every tree child belongs to the seat, wherever it stands.
    if (sprout && p.village !== seat) p.village = seat;
    // Nobody has needs; only Odin, who walks where he likes, minds the lava.
    if (odin && !p.inside && p.health > 0 && this.world.cell(p.position)?.terrain === Terrain.Lava && !equippedItem(p, 'feet')?.lavaProof) {
      p.health = f(p.health - dt * lavaHealthPerSecond);
      if (p.health <= 0) {
        this.strikeDown(p, 'Burned by lava');
        continue;
      }
    }
    if (p.crossingDoorway()) {
      const length = distance(p.entrance, p.threshold),
        step = f(f(this.walkingSpeed(p) * f(dt)) / Math.max(f(0.001), length));
      p.doorway = clamp(f(p.doorway + (p.inside ? step : -step)), 0, 1);
      p.position = lerp(p.entrance, p.threshold, p.doorway);
      continue;
    }
    if (tryHealing(this, p)) continue;
    // With no foe near, a tree child at work need not look for one.
    if (
      !sprout || p.activity === Activity.Fighting || p.task === Activity.Fighting || p.hunting ||
      targetedDungeon(p) >= 0 || foeNear(p.position)
    )
      this.fight(p, dt);
    // A tree child's state follows the band, the fight and its claim (`unit-behaviour.ts`).
    if (sprout) updateMode(this as Town, p);
    if (sprout && stepFlight(this as Town, p, dt)) continue;
    // At the base: fighting kinds defend a place struck; workers keep away from a known foe (`settlement-defence.ts`).
    if (sprout && stepDefence(this as Town, p)) continue;
    if (sprout && (sheltering(this as Town, p) || foeNear(p.position)) && stepShelter(this as Town, p, dt)) continue;
    if (p.activity === Activity.Fighting || p.crossingDoorway()) continue;
    if (sprout && runMode(this as Town, p, true)) continue;
    if (Number(p.activity) === Activity.Fighting || p.crossingDoorway()) continue;
    if (!p.inside && !this.world.revealedWithin(p.position, f(3.5)))
      this.reveal(p.position.x, p.position.y, f(7.5));
    if (p.moving()) {
      if (emptyOnTheWay(this as Town, p)) continue;
      this.walk(p, dt);
      if (!p.moving()) this.arrive(p);
      continue;
    }
    const place = this.site(p.target);
    switch (Number(p.activity)) {
      case Activity.Building: {
        if (!place || (place.built() && place.health >= 1)) {
          // Keep the direct transaction until resumeOrder returns surplus cargo
          // and switches the resident back to Auto.
          p.activity = Activity.Idle;
          break;
        }
        const spot = buildingWorkSpot(this, p, place);
        if (distance(p.position, spot) > f(0.02)) {
          // What was delivered was used up while on the way: set out for what the site lacks instead of arriving empty.
          if (!place.built() && emptyHanded(this as Town, p, Activity.Building, place.id) && this.prepareConstruction(p, Activity.Building, place.id)) break;
          if (!this.walkTo(p, spot)) {
            p.activity = Activity.Idle;
            p.until = this.time + 3;
          }
          break;
        }
        const tree = this.constructionTree(p, p.activity, p.target);
        if (tree >= 0) {
          if (p.task === Activity.Idle) {
            p.task = Activity.Building;
            p.taskSite = place.id;
          }
          if (!this.fellTree(p, tree)) {
            p.activity = Activity.Holding;
            p.until = this.time + 1;
          }
          break;
        }
        const repairing = place.built(), previousHealth = place.health, previousProgress = place.progress;
        if (repairing) {
          if (prepareBuildingRepair(this as Town, p, place)) break;
          restoreBuildingHealth(place, f(f(2 * f(dt * workEfficiency(p, 'construction'))) / buildWork(place.kind)));
          if (place.health >= 1) this.notify(structureSpec(place.kind).name + ' is repaired');
        } else {
          if (this.prepareConstruction(p, Activity.Building, place.id)) break;
          place.progress = Math.min(
            place.materials.limit(),
            f(place.progress + f(f(dt * workEfficiency(p, 'construction')) / buildWork(place.kind))),
          );
        }
        if (place.health > previousHealth || place.progress > previousProgress) hammerContact(this, p, dt, place.center);
        if (!repairing && place.built()) {
          this.notify(structureSpec(place.kind).name + ' is finished');
          this.staff();
          ++this.changes;
        }
        break;
      }
      case Activity.Roadwork: {
        if (p.task === Activity.Roadwork) {
          const next = this.roadWorkTargetFor(p);
          if (next < 0) {
            p.path = [];
            p.activity = Activity.Idle;
            p.until = this.time + 1;
            break;
          }
          if (next !== p.target) {
            p.target = next;
            if (!this.walkTo(p, roadWorkSpot(this,p,this.network.road(next)!))) p.activity = Activity.Idle;
            break;
          }
        }
        const road = this.network.road(p.target);
        if (road && !this.roadReady(road.id)) {
          p.activity = Activity.Idle;
          p.until = this.time + 1;
          break;
        }
        const paving = !!road && road.built >= 1;
        if (!road || (paving && road.paving < 0 && road.wear <= 0)) {
          p.activity = Activity.Idle;
          // Keep the direct-order marker until resumeOrder performs completion,
          // cargo delivery and the Auto handoff (including orders from Auto OFF).
          p.until = this.time;
          break;
        }
        const spot = roadWorkSpot(this,p,road),
          off = distance(p.position, spot);
        if (off > roadLayReach && emptyHanded(this as Town, p, Activity.Roadwork, road.id) && this.prepareConstruction(p, Activity.Roadwork, road.id)) break;
        // A step ahead of the front they lay from where they stand: the front comes to them.
        if (off > f(0.0001) && !waitsForFront(road, spot, p.position)) {
          if (!this.walkTo(p, spot)) {
            p.activity = Activity.Idle;
            p.until = this.time + 3;
            break;
          }
          this.walk(p, dt);
          // A crew mate's stroke moved the front a hair in this very tick: keeping step with it costs no turn.
          if (off > roadCrewStep || distance(p.position, spot) > f(0.0001)) break;
        }
        const tree = this.constructionTree(p, p.activity, p.target, true);
        if (tree >= 0) {
          if (p.task === Activity.Idle) {
            p.task = Activity.Roadwork;
            p.taskSite = road.id;
          }
          if (!this.fellTree(p, tree, spot)) {
            // In a mate's hand: a tree near by instead, else they stay at the front until it falls.
            const taken = this.folk.some((other) => other.id !== p.id && other.activity === Activity.Felling && other.tree === tree),
              near = taken ? this.constructionTree(p, p.activity, p.target) : -1;
            if (near >= 0 && near !== tree && this.fellTree(p, near, spot)) break;
            if (!taken) {
              p.activity = Activity.Holding;
              p.until = this.time + 1;
            }
          }
          break;
        }
        if (paving && road.paving < 0 && road.wear > 0) {
          const ruined = road.wear >= 1;
          road.wear = Math.max(0, f(road.wear - f(f(f(dt * workEfficiency(p,'construction')) * f(roadWorkRate.mending)) / Math.max(1, road.length()))));
          if (ruined && road.wear < 1) this.roadChanged();
          if (road.wear <= 0) this.notify('A road is mended');
          hammerContact(this,p,dt);
          break;
        }
        if (this.prepareConstruction(p, Activity.Roadwork, road.id)) break;
        const shareKey = paving ? 'paving' : 'built',
          before = road[shareKey];
        road[shareKey] = Math.min(
          road.materials.limit(),
          f(road[shareKey] + f(f(f(dt * workEfficiency(p,'construction')) * (paving ? f(roadWorkRate.paving) : f(roadWorkRate.laying))) / Math.max(1, road.length()))),
        );
        if (road[shareKey] > before) hammerContact(this,p,dt);
        const turn = f(1 - road.constructionStart);
        if (!paving && before < turn && road[shareKey] >= turn && turn < 1) {
          road[shareKey] = turn;
        }
        // Progress changes the work front, not the worker's position. Normal
        // walking handles the next front and the return from a middle join;
        // completion must never snap an endpoint worker to the road midpoint.
        if (road[shareKey] >= 1) {
          if (paving) {
            road.paved = true;
            road.paving = -1;
            this.notify('A road is paved with stone');
          } else this.notify('A road is laid');
          this.roadChanged();
        } else if (Math.trunc(f(road[shareKey] * 20)) !== Math.trunc(f(before * 20))) {
          // Reaching the building does not finish a prerequisite road. Keep the
          // selected front until its entire road is laid, then resume the building.
          this.roadChanged();
        }
        if (road[shareKey] < 1 && !waitsForFront(road, roadWorkSpot(this,p,road), p.position)) {
          if (this.walkTo(p, roadWorkSpot(this,p,road))) this.walk(p, dt);
          // A bridge can enter a new water cell between the ordinary 5% updates.
          // Publish that newly laid segment before the next walking step; stale
          // navigation must neither strand its builder nor force a position jump.
          else this.roadChanged();
        }
        break;
      }
      case Activity.Felling:
      case Activity.Mining: {
        const stone = p.activity === Activity.Mining,
          x = p.tree % this.world.width(),
          y = Math.trunc(p.tree / this.world.width()),
          job = this.building(p.job),
          exists =
            p.tree >= 0 &&
            this.world.inside(x, y) &&
            (stone ? mining.deposit(this.world, x, y) : this.world.at(x, y).trees > 0),
          clearing = !stone && (p.task === Activity.Building || p.task === Activity.Roadwork),
          construction = p.task === Activity.Building || p.task === Activity.Roadwork,
          product = exists && !clearing ? harvestProduct(this.world, x, y, stone) : Product.Wood,
          full = storageCamp >= 0 && !construction && !clearing &&
            resourceAmount(treasury, product) >= resourceAmount(this.capacity(storageCamp), product);
        if (
          !exists || !canHarvest(p, product, stone && p.tree === this.world.basaltCell) ||
          (!clearing &&
            p.task === Activity.Working &&
            !p.ordered &&
            job &&
            job.kind !== (stone ? Structure.Quarry : Structure.Lumberyard) &&
            processingRecipe(job.kind)?.input !== (stone ? Product.Stone : Product.Wood)) ||
          full
        ) {
          p.tree = -1;
          p.activity = Activity.Idle;
          p.until = this.time;
          break;
        }
        if (place) place.workedSeconds = f(place.workedSeconds + f(dt));
        const duration = harvestDuration(p, stone), started = p.until - duration,
          timing = { period: harvestSwingPeriod(duration), impact: harvestTiming.impact },
          contact = workImpactBetween(this.time - dt - started, Math.min(duration, this.time - started), timing);
        let fractured = false;
        if (contact !== null) {
          let stoneStage: number | undefined;
          if (stone && product === Product.Stone && contact < duration - 1e-8) {
            const stage = miningStageAtContact(contact, duration);
            if (stage > (this.world.tiles[p.tree].miningStage ?? 0)) {
              this.world.setMiningStage(p.tree, stage);
              stoneStage = stage;
              fractured = true;
            }
          }
          this.timberEvents.push({
            serial: this.nextTreeEvent++, kind: stone ? TreeWorkKind.Mine : TreeWorkKind.Chop,
            person: p.id, cell: p.tree, index: stone ? 0 : this.world.at(x,y).trees - 1,
            worker: { ...p.position }, at: Math.abs(contact - duration) < 1e-8 ? p.until : started + contact,
            stoneStage,
          });
        }
        // A tree child takes one unit a trip: the source stands until its last (`harvest-trips.ts`).
        if (partTrip(this, p, p.tree, product, clearing)) {
          // A rock of stone's trip ends at the fracture this stroke made; a tree's, ore's or bones' at its share of the work.
          const reached = stone && product === Product.Stone ? fractured : this.time >= started + tripShare(this, p.tree, product) * duration;
          if (!reached) break;
          takeOne(this, p.tree);
          p.carriedProduct = product;
          p.carrying += 1;
          p.tree = -1;
          p.activity = Activity.Collecting;
          p.until = this.time + collectSeconds(stone);
          break;
        }
        if (this.time < p.until) break;
        const left = harvestAmount(product) - takenFrom(this, p.tree, product);
        sourceGone(this, p.tree);
        if (stone) {
          this.world.at(x, y).quarried = true;
          this.world.setMiningStage(p.tree, 0);
          if (p.tree === this.world.basaltCell) {
            this.combatState.flows.clear();
            this.notify('The basalt passage is open');
          }
        } else --this.world.at(x, y).trees;
        this.timberEvents.push({
          serial: this.nextTreeEvent++,
          kind: stone ? TreeWorkKind.Shatter : TreeWorkKind.Fall,
          person: p.id,
          cell: p.tree,
          index: this.world.at(x, y).trees,
          worker: { ...p.position },
          at: p.until,
        });
        const foot = stone ? mining.position(x, y) : treePosition(this.world, x, y, this.world.at(x, y).trees);
        p.carriedProduct = product;
        if (odin && !construction) {
          // What Odin fells or mines himself lies at its foot and flies into the stores, his pouch (`odin-pouch.ts`).
          layLoad(this, foot, product, left);
        } else if (isTreeBorn(p) && left > 1) {
          // A tree child clearing a way fells the whole tree, carries its one and leaves the rest at the stump.
          p.carrying += 1;
          layLoad(this, foot, product, left - 1);
        } else p.carrying += left;
        // A felled tree or a broken rock redraws its row; the basalt passage opens ground and is a change of its own.
        if (p.tree === this.world.basaltCell) ++this.changes;
        else this.sceneryChanged(p.tree);
        p.tree = -1;
        p.activity = Activity.Collecting;
        // Odin does not stoop for the load: he moves on at once (what he felled on his own stays on the ground).
        p.until = this.time + (odin ? 0 : collectSeconds(stone));
        break;
      }
      case Activity.Collecting:
        if (this.time >= p.until) {
          p.activity = Activity.Idle;
          p.until = this.time;
          if ([Activity.Building, Activity.Roadwork].includes(p.task)) this.resumeOrder(p);
          // A forager of the band keeps its one and brings it to Odin (`unit-behaviour.ts`); Odin never walks to the stores.
          else if (sprout && keepsLoadAfield(this as Town, p)) break;
          else if (odin) stowOdin(this as Town, p);
          else if (!this.keepCargo(p) && !this.haulCargo(p)) p.until = this.time + 2;
        }
        break;
      case Activity.FetchingMaterials:
      case Activity.DeliveringMaterials:
        this.arrive(p);
        break;
      case Activity.WaitingMaterials:
        if (this.time >= p.until) this.resumeOrder(p);
        break;
      case Activity.Hauling:
        if (this.time >= p.until) this.arrive(p);
        break;
      case Activity.Working:
        if (place && distance(p.position, buildingWorkSpot(this,p,place)) > f(0.02)) {
          if (!this.walkTo(p, buildingWorkSpot(this,p,place))) {
            p.activity = Activity.Idle;
            p.until = this.time + 3;
          }
          break;
        }
        if (place) {
          place.workedSeconds = f(place.workedSeconds + f(dt));
          const recipe = processingRecipe(place.kind);
          if (recipe) {
            const village = this.settlementOf(place), stock = this.stock(village);
            const before = resourceAmount(stock, recipe.output);
            if (resourceAmount(stock, recipe.input) < 2 && this.startHarvest(p, place.center, 12, recipe.input)) break;
            this.processProduction(place, dt * workEfficiency(p, place.kind === Structure.Sawmill ? 'sawing' : 'crafting'));
            if ([Activity.Building, Activity.Roadwork].includes(p.task)) {
              if (resourceAmount(stock, recipe.output) > before) {
                p.activity = Activity.Idle;
                this.resumeOrder(p);
              }
              break;
            }
          }
        }
        if (place && place.kind === Structure.Lumberyard && this.startFelling(p, place.center, f(4.6))) break;
        if (place && place.kind === Structure.Quarry && this.startMining(p, place.center, f(4.6))) break;
        if (!place || p.job !== p.target) p.activity = Activity.Idle;
        break;
      case Activity.Holding:
        if (this.time >= p.until) {
          if (p.task === Activity.Idle) p.ordered = false;
          this.think(p);
        }
        break;
      case Activity.Idle:
        if (this.time >= p.until) {
          p.activity = Activity.Idle;
          this.think(p);
        }
        break;
      case Activity.Guarding:
        if (this.time >= p.until) this.think(p);
        break;
      case Activity.Fighting:
        break;
      default:
        p.activity = Activity.Idle;
        break;
    }
  }
  tickProbe.lap?.('people');
  separatePeople(this, dt);
  tickProbe.lap?.('separate people');
  drawToOdin(this as Town);
  tickProbe.lap?.('pack');
  if (this.controlFaction === playerFaction) spotVolcano(this);
  if (this.timberEvents.length > 512) this.timberEvents.splice(0, this.timberEvents.length - 512);
  const before = this.folk.length;
  // A tree child that is gone owned and lived in nothing: the map, its walk grid and its objects are as they were.
  this.folk = this.folk.filter((p) => p.health >= f(-0.5));
  if (this.folk.length !== before) this.recount();
}

/**
 * A builder on its way to a site or a road's front whose delivered material was used up meanwhile, with nothing of
 * what it lacks in hand, sets out for the material from where it is instead of arriving empty. True when it turned.
 */
function emptyOnTheWay(town: Town, p: Person): boolean {
  const road = p.task === Activity.Roadwork;
  if (!road && p.task !== Activity.Building) return false;
  const walking = road
    ? p.activity === Activity.Roadwork
    : p.activity === Activity.Building || (p.activity === Activity.Moving && p.approachingOrder);
  const id = road ? p.target : p.taskSite;
  if (!walking || p.carrying || id < 0 || !emptyHanded(town, p, p.task, id)) return false;
  if (!road && town.building(id)?.built()) return false;
  if (p.approachingOrder) {
    p.approachingOrder = false;
    p.path = [];
    return town.resumeOrder(p);
  }
  return town.prepareConstruction(p, p.task, id);
}
