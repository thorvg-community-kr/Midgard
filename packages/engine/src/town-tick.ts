import { isOdin } from './odin-identity';
import { stepOdin } from './odin-player';
import { stepBand } from './odin-band';
import { stepOdinSkills } from './odin-skills';
// Fixed-step activity execution. Resident priorities are selected by unit-scheduler.
import { PeopleTown } from './town-people';
import { TownState } from './town-state';
import { Person, Activity, Race, Role, TreeWorkKind } from './person';
import { targetedDungeon } from './dungeon-siege';
import {
  Structure,
  Product,
  Resources,
  structureSpec,
  buildWork,
  isMarket,
  isSeat,
} from './building-catalog';
import { Point, point, distance, lerp } from './geometry';
import { Weather } from './climate';
import { DungeonKind, Terrain } from './world-types';
import { lavaHealthPerSecond } from './walk-paths';
import { f32 as f, clamp } from './numeric';
import * as mining from './mining';
import { canHarvest, harvestAmount, harvestProduct } from './harvest-material';
import { collectSeconds, hammerContact, harvestTiming, harvestDuration, harvestSwingPeriod, miningStageAtContact, roadCrewStep, roadWorkRate, workImpactBetween } from './work-timing';
import { takeHeld } from './carried-resources';
import { advanceHerding, advanceRanchHarvest, herdLeader, isRanchHarvest } from './livestock';
import { animalSpec } from './wildlife';
import { clearingField, prepareFarmWork, fieldEfficiency, workCrop } from './farm-work';
import { unitsMoved } from './nearby-units';
import { separatePeople, roadWorkSpot, buildingWorkSpot, waitsForFront } from './person-navigation';
import type { Town } from './town';
import { type Building, walkingObstacles } from './town-models';
import { resourceAmount, resourceBundle } from './construction-materials';
import { processingRecipe } from './town-production';
import { digsRoads, equippedItem, workEfficiency } from './equipment';
import { noteGearNeed } from './odin-stock';
import { prepareBuildingRepair, restoreBuildingHealth } from './building-repair';
import { economyRules } from './economy-rules';
import { healthCap } from './resident-wounds';
import { Boon, boon } from './gate-boons';
import { playerFaction } from './faction';
import { spotVolcano } from './town-vision';
import { advanceClearing } from './town-clearing';
import { advanceBards } from './bard-phrases';
export interface TickTown extends PeopleTown {
  updateStress(p: Person, dt: number): boolean;
  advanceNeutralSettlements(dt: number): void;
  processDevotion(): void;
  completeAltarPrayer(p: Person): boolean;
  completeGuildTraining(p: Person): boolean;
  huntFood(p: Person): boolean;
  processProduction(place: Building, dt: number): void;
  advanceCrafting(p: Person, dt: number): void;
  prepareConstruction(p: Person, work: Activity, id: number): boolean;
  admitGuests(dt: number): void;
  stir(dt: number): void;
  staffed(kind: Structure): boolean;
  settlementAt(p: Point): number;
  inRealm(at: Point): boolean;
  stock(id?: number): Resources;
  enforceGuestLodging(p: Person): void;
  refreshShelter(p: Person): void;
  parched(id?: number): boolean;
  walkingSpeed(p: Person): number;
  fight(p: Person, dt: number): void;
  reveal(x: number, y: number, radius: number): void;
  walk(p: Person, dt: number): void;
  arrive(p: Person): void;
  constructionTree(p: Person, activity: Activity, target: number, laying?: boolean): number;
  fellTree(p: Person, cell: number, from?: Point): boolean;
  assignHomes(): void;
  staff(): void;
  roadWorkTarget(id: number): number;
  roadWorkTargetFor(p: Person): number;
  constructionRoad(id: number): number;
  storageFoundation(p: Person): boolean;
  startFelling(p: Person, around: Point, reach: number): boolean;
  startMining(p: Person, around: Point, reach: number): boolean;
  raiding(): boolean;
  credit(gain: Resources, village: number): void;
  think(p: Person): void;
  recount(): void;
  killResident(p: Person, cause: string, notice?: string): void;
  strikeDown(p: Person, cause: string): void;
  advanceWounds(): void;
  advanceDowned(): void;
  advanceAbilities(dt: number): void;
  rallied(p: Person): boolean;
  advanceThor(dt: number): void;
  tend(p: Person): void;
}
export function dangerNear(town: TickTown, p: Person): boolean {
  const notice = p.ordered ? 6 : p.role === Role.Guest ? 8 : town.raiding() ? 10 : 5;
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
export function tick(this: TickTown, dt: number): void {
  tickProbe.lap?.('start');
  unitsMoved(this);
  this.timberEvents = this.timberEvents.filter((event) => this.time - event.at <= 2);
  if (this.walkRevision !== this.changes) {
    this.walkRevision = this.changes;
    const walls = walkingObstacles(this.placed);
    this.grid.rebuild(this.world, this.network, walls);
  }
  this.admitGuests(dt);
  this.processDevotion();
  if (!this.titleAutoplay) this.stir(dt);
  if (!this.titleAutoplay && this.controlFaction === playerFaction) this.advanceThor(dt);
  if (this.controlFaction === playerFaction) {
    this.advanceWounds();
    this.advanceDowned();
    this.advanceAbilities(dt);
    advanceClearing(this as unknown as Town, dt);
    advanceBards(this);
  }
  const hearth = boon(this, Boon.Hearth);
  const sky = this.climate(),
    days = f(dt / TownState.secondsPerDay),
    raining = sky.weather === Weather.Rain || sky.weather === Weather.Storm || sky.weather === Weather.Snow,
    healers = this.staffed(Structure.Apothecary);
  tickProbe.lap?.('monsters and upkeep');
  stepBand(this as Town);
  tickProbe.lap?.('band');
  stepOdinSkills(this as Town);
  const seat = this.camp()?.id ?? -1;
  // What a tree child could have to fight: gathered once, so that each of them asks only how near it is.
  const abroad: Point[] = [];
  for (const m of this.beasts) if (m.health > 0 && !m.insideLair) abroad.push(m.position);
  for (const m of this.animals) if (m.angry && m.health > 0) abroad.push(m.position);
  const foeNear = (at: Point): boolean => {
    for (const foe of abroad) if (Math.abs(foe.x - at.x) <= 10 && Math.abs(foe.y - at.y) <= 10) return true;
    return false;
  };
  for (let i = 0; i < this.folk.length; ++i) {
    const p = this.folk[i];
    if (p.faction !== this.controlFaction) continue;
    const odin = isOdin(p);
    if (odin && stepOdin(this as Town, p, dt)) continue;
    // The downed lie still: no needs, work or fighting until tended or dead.
    if (p.downedAt >= 0) continue;
    // A transferred shovel or an older save may leave a road order midway through a delivery or a stroke.
    if (p.race === Race.TreeBorn) noteGearNeed(this, p);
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
    if (p.activity === Activity.Exploring) {
      p.path = [];
      if (p.inside || p.crossingDoorway()) this.walkTo(p, p.entrance);
      p.activity = p.task = Activity.Idle;
      p.target = p.taskSite = -1;
      p.ordered = false;
      p.until = this.time;
    }
    const storageCamp = this.settlementAt(p.position),
      treasury = this.stock(storageCamp);
    // A tree child has no needs: no meters, shelter, stress, or anything that follows from them.
    const sprout = p.race === Race.TreeBorn;
    // Every tree child belongs to the seat, wherever it stands.
    if (sprout && p.village !== seat) p.village = seat;
    let stressHandled = false;
    if (!sprout) {
    this.enforceGuestLodging(p);
    this.refreshShelter(p);
    const asleep = p.activity === Activity.Sleeping && !p.moving() && !p.crossingDoorway(),
      sheltered = p.inside;
    // Meals and drinks are taken when a full meter has spent three quarters of its reserve.
    // Normal fatigue is one quarter per day, with sheltered sleep recovery.
    p.hydration = Math.max(0, f(p.hydration - f(f(0.75 / economyRules.daysPerDrink) * days)));
    p.food = Math.max(0, f(p.food - f(f(0.75 / economyRules.daysPerMeal) * days)));
    let strain = asleep ? (sheltered ? -2.4 : -1.4) : 0.25;
    if (p.food < f(0.2)) strain = f(strain + f(0.5));
    if (raining && !sheltered)
      strain = f(strain + f((sky.weather === Weather.Storm ? f(0.35) : f(0.15)) * sky.intensity));
    const chill = !sheltered ? f(Math.max(0, f(2 - sky.temperature)) * f(0.03)) : 0;
    strain = f(strain + Math.min(chill, f(0.35)));
    const working =
      !p.crossingDoorway() &&
      [
        Activity.Working,
        Activity.Building,
        Activity.Roadwork,
        Activity.Felling,
        Activity.Mining,
        Activity.Collecting,
        Activity.GatheringEggs,
        Activity.Milking,
      ].includes(p.activity);
    if (working) strain = f(strain + f(0.12));
    // Repeated long shifts accumulate pressure even when food is available.
    if (working && p.worked >= TownState.secondsPerDay * .45) strain = f(strain + f(.35));
    if (
      !p.crossingDoorway() &&
      (working ||
        p.activity === Activity.Hauling ||
        p.activity === Activity.FetchingMaterials ||
        p.activity === Activity.DeliveringMaterials ||
        p.activity === Activity.Guarding ||
        p.activity === Activity.Fighting)
    )
      p.worked = f(p.worked + f(dt));
    if (p.unpaid) strain = f(strain + f(0.1));
    if (p.role === Role.Resident && p.home < 0) strain = f(strain + f(0.1));
    p.rest = clamp(f(p.rest - f(strain * days)), 0, 1);
    p.breaking = p.stress >= f(0.95) ? f(p.breaking + days) : 0;
    const onLava = !sheltered && this.world.cell(p.position)?.terrain === Terrain.Lava && !equippedItem(p, 'feet')?.lavaProof;
    if (onLava && p.health > 0) {
      p.health = f(p.health - dt * lavaHealthPerSecond);
      if (p.health <= 0) {
        this.strikeDown(p, 'Burned by lava');
        continue;
      }
    }
    if (p.hydration < f(.1)) {
      p.stress = Math.min(1, f(p.stress + f(f(0.3) * days)));
      p.health = f(p.health - f(f(0.1) * days));
    }
    if (p.food < f(0.05)) p.health = f(p.health - f(f(0.5) * days));
    else if (!sheltered && sky.temperature < -3 && !hearth) p.health = f(p.health - f(f(0.15) * days));
    else if (!onLava && p.food > f(0.4) && p.rest > f(0.3))
      p.health = Math.min(1, f(p.health + f((healers ? f(0.3) : f(0.15)) * days)));
    if (p.health > healthCap(p)) p.health = healthCap(p);
    if (p.health <= 0 && p.activity !== Activity.Leaving) {
      const starved = p.food < f(0.05);
      if (isOdin(p)) {
        this.strikeDown(p, starved ? 'Starved' : 'Died of the cold');
        continue;
      }
      this.killResident(p, starved ? 'Starved' : 'Died of the cold', p.name + (starved ? ' starved to death' : ' died of the cold'));
    }
    if (p.health < f(-0.5)) continue;
    stressHandled = this.updateStress(p, dt);
    if (p.faction !== this.controlFaction) continue;
    }
    if (p.crossingDoorway()) {
      const length = distance(p.entrance, p.threshold),
        step = f(f(this.walkingSpeed(p) * f(dt)) / Math.max(f(0.001), length));
      p.doorway = clamp(f(p.doorway + (p.inside ? step : -step)), 0, 1);
      p.position = lerp(p.entrance, p.threshold, p.doorway);
      continue;
    }
    if (stressHandled) {
      if (p.moving()) { this.walk(p, dt); if (!p.moving()) this.arrive(p); }
      continue;
    }
    if (p.hunting || (p.task === Activity.Fighting && p.attackPerson < 0)) {
      const animal = this.animals.find(a => a.id === (p.hunting ? p.foe : p.taskSite));
      if (animal && (animal.pen >= 0 || herdLeader(this, animal))) {
        p.task = p.activity = Activity.Idle;
        p.foe = p.taskSite = -1;
        p.hunting = p.ordered = false;
        p.path = [];
      }
    }
    // With no foe near, a tree child at work need not look for one.
    if (
      !sprout || p.activity === Activity.Fighting || p.task === Activity.Fighting || p.hunting ||
      targetedDungeon(p) >= 0 || foeNear(p.position)
    )
      this.fight(p, dt);
    if (p.activity === Activity.Fighting || p.crossingDoorway()) continue;
    if (isRanchHarvest(p.task)) { advanceRanchHarvest(this as Town, p, dt); continue; }
    if (p.task === Activity.Herding) { advanceHerding(this as Town, p, dt); continue; }
    if (
      p.role === Role.Resident &&
      (!p.autoMode || this.band.has(p.id)) &&
      p.task === Activity.Idle &&
      !p.ordered &&
      p.activity !== Activity.Leaving &&
      p.activity !== Activity.Expedition
    ) {
      p.path = [];
      p.foe = -1;
      // An explicit Stop holds position; before the player's first order residents simply stand.
      p.activity = p.autoMode ? Activity.Idle : Activity.Holding;
      continue;
    }
    if (p.role === Role.Resident && p.autoMode && !odin && !this.band.has(p.id) && this.time >= p.scheduleAt) {
      p.scheduleAt = this.time + 0.5;
      this.scheduleAutomatic(p);
      // A tree child that found nothing to do looks again less often, each at its own beat: a hundred idle
      // ones must not search the land round them every half second.
      if (sprout && p.task === Activity.Idle && p.activity === Activity.Idle) p.scheduleAt = this.time + 2 + (p.id % 8) * 0.125;
    }
    if (Number(p.activity) === Activity.Fighting || p.crossingDoorway()) continue;
    if (
      !p.moving() &&
      !sprout &&
      [Activity.Building, Activity.Roadwork, Activity.Working, Activity.Felling, Activity.Mining].includes(
        p.activity,
      ) &&
      this.takeBreak(p)
    )
      continue;
    if (!p.inside && !this.world.revealedWithin(p.position, f(3.5)))
      this.reveal(p.position.x, p.position.y, f(7.5));
    if (p.moving()) {
      if (
        !this.titleAutoplay &&
        !sprout &&
        p.role === Role.Resident &&
        p.autoMode &&
        p.job < 0 &&
        p.rest >= f(.2) &&
        !p.ordered &&
        p.task === Activity.Idle &&
        p.activity === Activity.Idle &&
        this.time >= p.until
      ) {
        p.until = this.time + 0.8;
        if (this.startHarvest(p, p.position, 5)) continue;
      }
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
          this.assignHomes();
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
          clearing = !stone && (p.task === Activity.Building || p.task === Activity.Roadwork || clearingField(this, p, p.tree)),
          construction = p.task === Activity.Building || p.task === Activity.Roadwork,
          product = exists && !clearing ? harvestProduct(this.world, x, y, stone) : Product.Wood,
          beyondGate = this.inRealm(p.position),
          full = storageCamp >= 0 && !construction && !clearing && !beyondGate &&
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
        if (contact !== null) {
          let stoneStage: number | undefined;
          if (stone && product === Product.Stone && contact < duration - 1e-8) {
            const stage = miningStageAtContact(contact, duration);
            if (stage > (this.world.tiles[p.tree].miningStage ?? 0)) {
              this.world.setMiningStage(p.tree, stage);
              stoneStage = stage;
            }
          }
          this.timberEvents.push({
            serial: this.nextTreeEvent++, kind: stone ? TreeWorkKind.Mine : TreeWorkKind.Chop,
            person: p.id, cell: p.tree, index: stone ? 0 : this.world.at(x,y).trees - 1,
            worker: { ...p.position }, at: Math.abs(contact - duration) < 1e-8 ? p.until : started + contact,
            stoneStage,
          });
        }
        if (this.time < p.until) break;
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
        if (beyondGate) this.realmLoot.add(resourceBundle(product, harvestAmount(product)));
        else {
          p.carriedProduct = product;
          p.carrying += harvestAmount(product);
        }
        p.tree = -1;
        p.activity = Activity.Collecting;
        p.until = this.time + collectSeconds(stone);
        ++this.changes;
        break;
      }
      case Activity.Collecting:
        if (this.time >= p.until) {
          p.activity = Activity.Idle;
          p.until = this.time;
          if ([Activity.Building, Activity.Roadwork, Activity.Crafting].includes(p.task)) this.resumeOrder(p);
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
        if (place?.kind === Structure.Farm && prepareFarmWork(this as Town, p, place)) {
          if (!p.moving() && distance(p.position,p.goal) <= .04) {
            const effort = f(dt * fieldEfficiency(this as Town, p));
            if (workCrop(this as Town, p, place, effort)) place.workedSeconds = f(place.workedSeconds + effort);
          }
          break;
        }
        if (place && distance(p.position, buildingWorkSpot(this,p,place)) > f(0.02)) {
          if (!this.walkTo(p, buildingWorkSpot(this,p,place))) {
            p.activity = Activity.Idle;
            p.until = this.time + 3;
          }
          break;
        }
        if (place?.kind === Structure.Farm) break;
        if (place) {
          place.workedSeconds = f(place.workedSeconds + f(dt));
          const recipe = processingRecipe(place.kind);
          if (recipe) {
            const village = this.settlementOf(place), stock = this.stock(village);
            const before = resourceAmount(stock, recipe.output);
            if (p.task === Activity.Crafting && resourceAmount(stock, recipe.input) < 2) {
              const delivered = takeHeld(p, recipe.input, 2 - resourceAmount(stock, recipe.input));
              if (delivered) this.store(resourceBundle(recipe.input, delivered), village);
            }
            if (p.task !== Activity.Crafting && p.rest >= f(.2) && resourceAmount(stock, recipe.input) < 2 &&
                this.startHarvest(p, place.center, 12, recipe.input)) break;
            this.processProduction(place, dt * workEfficiency(p, place.kind === Structure.Sawmill ? 'sawing' : 'crafting'));
            if ([Activity.Building, Activity.Roadwork, Activity.Crafting].includes(p.task)) {
              const produced = resourceAmount(stock, recipe.output);
              if (p.task === Activity.Crafting ? produced > before || resourceAmount(stock, recipe.input) < 2 ||
                  produced >= resourceAmount(this.capacity(village), recipe.output) : produced > 0) {
                p.activity = Activity.Idle;
                this.resumeOrder(p);
              }
              break;
            }
          }
        }
        if (place && p.rest >= f(.2) && place.kind === Structure.Lumberyard && this.startFelling(p, place.center, f(4.6))) break;
        if (place && p.rest >= f(.2) && place.kind === Structure.Quarry && this.startMining(p, place.center, f(4.6))) break;
        if (place?.kind === Structure.MageTower) {
          p.load = f(p.load + f(dt));
          const store = this.nearest(
            place.center,
            (b) => b.built() && (b.kind === Structure.Storehouse || isMarket(b.kind) || isSeat(b.kind)),
          );
          if (p.load > 25 && store && distance(store.center, place.center) > 3) {
            if (this.walkTo(p, store.door())) {
              p.activity = Activity.Hauling;
              p.target = store.id;
            }
            break;
          }
        }
        if (!place || p.job !== p.target) p.activity = Activity.Idle;
        break;
      case Activity.Treating:
        if (!place || !place.built() || place.kind !== Structure.Apothecary || place.workers <= 0) {
          if (p.task === Activity.Treating) {
            p.task = Activity.Idle;
            p.taskSite = -1;
          }
          p.inside = false;
          p.activity = Activity.Idle;
          p.until = this.time;
          break;
        }
        p.health = Math.min(healthCap(p), f(p.health + f(f(dt) * f(0.05))));
        if (p.health >= healthCap(p)) {
          if (p.task === Activity.Treating) {
            p.task = Activity.Idle;
            p.taskSite = -1;
          }
          p.activity = Activity.Idle;
          p.until = this.time;
        }
        break;
      case Activity.Drinking:
        if (this.time >= p.until) { p.activity = Activity.Idle; p.until = this.time; }
        break;
      case Activity.Sleeping: {
        const restTask = p.task === Activity.Sleeping,
          needsMeal = restTask && (p.food < f(.25) || (p.health < healthCap(p) && p.food <= f(.4)));
        // A meal is part of recovery when low food prevents passive healing;
        // preserve the explicit rest target while visiting the pantry.
        if (needsMeal && (this.eat(p) || this.huntFood(p))) break;
        // Unavailable food makes further healing impossible; a rested direct
        // order returns to Auto so ordinary food/work decisions can continue.
        const cannotHeal = needsMeal && p.health < healthCap(p);
        if (
          p.rest >= f(0.95) &&
          (!(p.recoveringHealth || restTask) || p.health >= healthCap(p) || cannotHeal) &&
          (!p.ordered || p.task === Activity.Sleeping)
        ) {
          if (dangerNear(this, p)) break;
          p.recoveringRest = false;
          if (p.health >= healthCap(p)) p.recoveringHealth = false;
          // Finish before doorway exit drains rest below the completion threshold.
          if (p.task === Activity.Sleeping) {
            p.task = Activity.Idle;
            p.taskSite = -1;
            p.ordered = p.aggressive = p.approachingOrder = false;
            p.autoMode = true;
          }
          p.activity = Activity.Idle;
          p.inside = false;
          p.until = this.time;
        }
        break;
      }
      case Activity.Training:
        if (this.time >= p.until) {
          if (!this.completeGuildTraining(p)) { p.activity = Activity.Idle; p.until = this.time; this.think(p); }
        }
        break;
      case Activity.Crafting:
        this.advanceCrafting(p, dt);
        break;
      case Activity.Eating:
      case Activity.Relaxing:
      case Activity.Praying:
      case Activity.Shopping:
        if (this.time < p.until) break;
        if (p.activity === Activity.Praying && p.task === Activity.Praying) {
          if (!this.completeAltarPrayer(p)) { p.activity = Activity.Idle; p.until = this.time; this.think(p); }
          break;
        }
        if (p.activity === Activity.Praying) {
          const faithful = !!place && place.faith === p.faith;
          p.stress = Math.max(0, f(p.stress - (faithful ? f(0.4) : f(0.2))));
          p.prayedAt = this.time;
        } else if (p.activity === Activity.Shopping) {
          if (this.charge(p, place, 12)) ++p.gear;
          p.loot = 0;
        } else if (p.activity === Activity.Relaxing) {
          p.stress = Math.max(0, f(p.stress - f(0.35)));
          p.relaxedAt = this.time;
          this.charge(p, place, p.role === Role.Guest ? 3 : 1);
        }
        if (p.task === Activity.Idle) {
          if (p.ordered && p.role === Role.Resident) p.autoMode = true;
          p.ordered = false;
        }
        p.activity = Activity.Idle;
        p.inside = false;
        p.until = this.time;
        break;
      case Activity.Holding:
        if (this.time >= p.until) {
          if (p.task === Activity.Idle) p.ordered = false;
          this.think(p);
        }
        break;
      case Activity.Idle:
      case Activity.Brooding:
        if (this.time >= p.until) {
          p.activity = Activity.Idle;
          this.think(p);
        }
        break;
      case Activity.Guarding:
        if (this.time >= p.until) this.think(p);
        break;
      case Activity.Tending:
        this.tend(p);
        break;
      case Activity.Expedition:
      case Activity.Fighting:
        break;
      default:
        p.activity = Activity.Idle;
        break;
    }
  }
  tickProbe.lap?.('people');
  if (this.controlFaction === 0) this.advanceNeutralSettlements(dt);
  separatePeople(this, dt);
  tickProbe.lap?.('separate people');
  if (this.controlFaction === playerFaction) spotVolcano(this);
  if (this.timberEvents.length > 512) this.timberEvents.splice(0, this.timberEvents.length - 512);
  const before = this.folk.length;
  let housed = false;
  this.folk = this.folk.filter((p) => p.health >= f(-0.5) || ((housed ||= p.race !== Race.TreeBorn), false));
  if (this.folk.length !== before) {
    for (const item of this.placed) if (item.owner >= 0 && !this.person(item.owner)) item.owner = -1;
    this.recount();
    this.assignHomes();
    // A tree child that is gone owned and lived in nothing: the map, its walk grid and its objects are as they were.
    if (housed) ++this.changes;
  }
}
