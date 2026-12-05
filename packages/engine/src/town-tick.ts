import type { TownState } from './town-state';
import { shoreRenewal } from './town-construction';
import { perkCount } from './odin-perks';
import { atDawn } from './battle-state';
import { isOdin } from './odin-identity';
import { stepOdin } from './odin-player';
import { stepBand } from './odin-band';
import { tidyPlaces } from './night-roles';
// Fixed-step activity execution. Resident priorities are selected by unit-scheduler.
import { PeopleTown } from './town-people';
import { Person, Activity, Race, TreeWorkKind } from './person';
import { landOnDungeon, targetedDungeon } from './dungeon-siege';
import { castOdinSkills } from './odin-skills';
import { castAesir } from './aesir-heroes';
import { castKindSkills, landKindSkill } from './kind-skills';
import { stepLeapOpeners } from './leap-opener';
import { tickMageSpells } from './mage-spells';
import type { CombatTown } from './town-monsters';
import { markToFlee, stepOutOfMark } from './danger-marks';
import { cutSwing, landShots, leadRules, looseShot, noteMotion, stepSwing, swingRules, withinBlow, type Shot, type Swing } from './swing';
import { playerWalks } from './odin-band-state';
import { aimAt, areaBlows, areaRules, blowArea, nearestCatchable } from './blow-area';
import { mastered } from './masteries';
import { reachOf } from './town-monsters';
import { Structure, Product, Resources } from './building-catalog';
import { Point, add, distance, lerp, scale } from './geometry';
import { Terrain } from './world-types';
import { lavaHealthPerSecond } from './walk-paths';
import { f32 as f, clamp } from './numeric';
import * as mining from './mining';
import { canHarvest, harvestAmount, harvestProduct } from './harvest-material';
import { collectSeconds, hammerContact, harvestTiming, harvestDuration, harvestSwingPeriod, miningStageAtContact, roadCrewStep, workImpactBetween } from './work-timing';
import { activeWorkStroke, cutWorkStroke, beginConstructionStroke, beginHarvestStroke, landConstructionStroke, usesWorkStrokes, workBuilding, workRoad } from './work-stroke';
import { animalSpec } from './wildlife';
import { unitsMoved } from './nearby-units';
import { stepDefence } from './settlement-defence';
import { endingHolds, endingPlace, stepEndingRow } from './ending-row';
import { stayInside, tidyLeisure } from './unit-leisure';
import { standForMoment } from './newborn-pose';
import { noteFight, tidyRuns } from './sprout-run';
import { stepHomeLeash, tidyHomeLeash } from './home-leash';
import { stepMergeCall, stepMerges } from './sprout-merge';
import { separatePeople, roadWorkSpot, buildingWorkSpot, waitsForFront, roadLayReach, roadWorkHeading } from './person-navigation';
import { emptyHanded } from './construction-work';
import type { Town } from './town';
import { type Building, walkingObstacles } from './town-models';
import { resourceAmount } from './construction-materials';
import { processingRecipe } from './town-production';
import { digsRoads, equippedItem, workEfficiency } from './equipment';
import { keepsLoadAfield, runMode, tidyModes, updateMode } from './unit-behaviour';
import { layLoad, tidyLoads } from './ground-loads';
import { drawToOdin, stowOdin, straightToOdin } from './odin-pouch';
import { packTotal } from './carried-resources';
import { partTrip, sourceGone, takeOne, takenFrom, tripShare } from './harvest-trips';
import { isTreeBorn } from './sprout-rules';
import { landHeal, landHealFlights, tryHealing } from './sprout-healing';
import { landSong, trySong } from './skald-song';
import { treePosition } from './world-map';
import { prepareBuildingRepair } from './building-repair';
import { playerFaction } from './faction';
import { advanceClearing } from './town-clearing';
import { spotVolcano } from './town-vision';
import { recoverAtCampfire } from './campfire';
import { bounded, groundFence, rebuildGround } from './play-area';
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
  regrow(minute?: number): void;
}
export function dangerNear(town: TickTown, p: Person): boolean {
  const notice = p.ordered ? 6 : town.raiding() ? 10 : 5;
  const dangerous = (threat: ReturnType<TickTown['monsters']>[number]): boolean => {
    if (threat.animal !== null && (!threat.angry || !animalSpec(threat.animal).defends)) return false;
    if (!(threat.health > 0)) return false;
    const gap = distance(threat.position, p.position);
    return (
      gap <= notice &&
      (threat.raider || threat.angry || gap < f(2.5)) &&
      town.map().revealed(threat.position)
    );
  };
  return town.monsters().some(dangerous) || town.wildlife().some(dangerous);
}
/** The minute each bounded town's play area last renewed itself in; not saved, so a load renews at the next minute. */
const renewedAt = new WeakMap<TickTown, number>();
/** Once a minute of the game's clock the play area's felled trees and quarried rocks come back (`shoreRenewal`). */
function renewShore(town: TickTown): void {
  if (!bounded(town)) return;
  // Every "Quickening land" shortens the beat: 60 s, then 40, 30, 24... (no chance in it, the user's 2026-12-02 word).
  const beat = 60 / (1 + shoreRenewal.quicken * perkCount(town, 'land:renew')),
    minute = Math.floor(town.time / beat);
  if (renewedAt.get(town) === minute) return;
  if (renewedAt.has(town)) town.regrow(minute);
  renewedAt.set(town, minute);
}
/** A measuring script may listen for the laps of a tick; nothing in the game does. */
export const tickProbe: { lap: ((part: string) => void) | null } = { lap: null };
/**
 * A swing's contact: the blow lands, or a shot is loosed, on its target if it is still within reach. Odin's and a
 * tree child's is never wasted while another enemy stands within reach: a blade then strikes the nearest, a bow or a
 * staff the one its area catches most of (`blow-area.ts`). Else it misses.
 */
export function landSwing(town: Town, p: Person, swing: Swing): boolean {
  if (swing.skill) return landKindSkill(town as unknown as CombatTown, p);
  if (swing.ally !== undefined) return landHeal(town, p, town.person(swing.ally));
  if (swing.song) return landSong(town, p);
  if (swing.gate >= 0) return landOnDungeon(town, p, swing.gate);
  const reach = reachOf(p),
    target = town.creatureTarget(swing.foe);
  let foe = withinBlow(p, target, reach) ? target : null;
  if (!foe && areaBlows(p)) {
    const other = nearestCatchable(town, p.position, reach + swingRules.margin);
    foe = other && swing.ranged ? aimAt(town, p, other, reach + swingRules.margin) : other;
  }
  if (!foe) return false;
  if (swing.ranged) {
    looseShot(town, p, foe);
    // A mastered archer looses a second arrow, at the mark its first left unmarked (`masteries.ts`).
    if (mastered(town, p, 'archer')) looseShot(town, p, aimAt(town, p, foe, reach + swingRules.margin));
  } else town.strike(p, foe);
  return true;
}
/** A shot lands where it was aimed (`ledShot`): on the enemy nearest that spot within its landing area, else nobody. */
export const landWhereGoing = (town: Town) => (shot: Shot) =>
  nearestCatchable(town, shot.to, (areaBlows(shot.shooter) ? blowArea(town, shot.shooter).reach : 0.45) + leadRules.body);
const landing = (town: TickTown) => (p: Person, swing: Swing) => landSwing(town as unknown as Town, p, swing);
export function tick(this: TickTown, dt: number): void {
  tickProbe.lap?.('start');
  unitsMoved(this);
  this.timberEvents = this.timberEvents.filter((event) => this.time - event.at <= 2);
  if (this.walkRevision !== this.changes || this.home.fence !== groundFence(this)) {
    this.walkRevision = this.changes;
    rebuildGround(this, walkingObstacles(this.placed));
  }
  // The creatures of the thought walk all the land; Odin's side keeps to the play area (`town.grid`).
  this.afield = true;
  try {
    this.stir(dt);
  } finally {
    this.afield = false;
  }
  // Each creature's pace, for shots to lead it (`ledShot`).
  noteMotion(this);
  // Odin's automatic skills (`odin-skills.ts`), an experiment behind `odinSkills`.
  castOdinSkills(this as unknown as CombatTown);
  // The Æsir who have joined fight beside him (`aesir-heroes.ts`).
  castAesir(this as unknown as CombatTown);
  // Merged tree children's skills (`kind-skills.ts`), an experiment behind `kindUpgrades`.
  if (!endingHolds(this)) castKindSkills(this as unknown as CombatTown);
  // Leaping strikes of the warriors (`leap-opener.ts`), a level card.
  stepLeapOpeners(this as unknown as CombatTown);
  // What a mage's spells leave burning on the enemies and the ground (`mage-spells.ts`).
  tickMageSpells(this as unknown as CombatTown);
  landHealFlights(this);
  // At a dawn of the rounds the world stands: the shore does not renew by waiting there (`battle-state.ts`).
  if (!atDawn(this)) renewShore(this);
  if (this.controlFaction === playerFaction) this.advanceThor(dt);
  if (this.controlFaction === playerFaction) {
    advanceClearing(this as unknown as Town, dt);
  }
  tickProbe.lap?.('monsters and upkeep');
  tidyLoads(this);
  tidyModes(this as Town);
  tidyHomeLeash(this as Town);
  tidyLeisure(this);
  tidyRuns(this);
  stepBand(this as Town);
  tidyPlaces(this as Town);
  // Fours of a kind called together to merge, at a calm moment (`sprout-merge.ts`).
  if (!endingHolds(this)) stepMerges(this as Town);
  tickProbe.lap?.('band');
  // What a tree child could have to fight: gathered once, so that each of them asks only how near it is.
  const abroad: Point[] = [];
  for (const m of this.beasts) if (m.health > 0) abroad.push(m.position);
  for (const m of this.animals) if (m.angry && m.health > 0) abroad.push(m.position);
  const foeNear = (at: Point): boolean => {
    for (const foe of abroad) if (Math.abs(foe.x - at.x) <= 10 && Math.abs(foe.y - at.y) <= 10) return true;
    return false;
  };
  landShots(this as unknown as Town, landWhereGoing(this as unknown as Town));
  const land = landing(this);
  for (let i = 0; i < this.folk.length; ++i) {
    const p = this.folk[i];
    p.campfireRest = -1;
    if (p.faction !== this.controlFaction) continue;
    const odin = isOdin(p);
    // Once the ending holds the tree children, each only runs to its place in the row and stands there (`ending-row.ts`).
    const rowPlace = !odin && p.health > 0 && p.downedAt < 0 ? endingPlace(this, p) : undefined;
    if (rowPlace) {
      stepEndingRow(this as Town, p, rowPlace, dt);
      continue;
    }
    // A swing or a work stroke plays to its end: nothing moves, turns or acts the unit meanwhile. Only the player's walk
    // cuts Odin's.
    if (odin && (p.swing || p.workStroke) && playerWalks(this, p)) {
      cutSwing(this, p);
      cutWorkStroke(p, this.time);
    }
    // A tree child that has seen a mark under it breaks off its swing or its stroke to step out (`danger-marks.ts`).
    if ((p.swing || p.workStroke) && p.race === Race.TreeBorn && markToFlee(this as Town, p)) {
      cutSwing(this, p);
      p.workStroke = null;
    }
    if (p.swing && stepSwing(this as unknown as Town, p, land)) continue;
    if (p.workStroke) {
      if (p.health > 0 && p.downedAt < 0 && !p.inside) {
        const work = activeWorkStroke(p, this.time);
        if (p.workStroke.construction) landConstructionStroke(this as Town, p, p.workStroke);
        else if (work && p.activity === work.activity && p.tree === work.target && !p.moving())
          harvestWork(this, p, dt);
        if (work) continue;
      }
      p.workStroke = null;
    }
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
    const sprout = p.race === Race.TreeBorn;
    if (sprout && (p.activity === Activity.Fighting || p.task === Activity.Fighting)) noteFight(this, p);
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
    // The first children of a game stand for their moment, at ease where they were born (`newborn-pose.ts`).
    if (sprout && standForMoment(this, p)) continue;
    // A tree child at its leisure in its home stays there until something needs it (`unit-leisure.ts`).
    if (sprout && p.inside) {
      stayInside(this as Town, p);
      continue;
    }
    // A healer mends and a skald sings on their own cooldowns (`kind-varieties.ts`).
    if (sprout && (tryHealing(this, p) || trySong(this, p))) continue;
    // A tree child under a filling danger mark steps out of it first (`danger-marks.ts`).
    if (sprout && stepOutOfMark(this as Town, p)) {
      if (p.moving()) this.walk(p, dt);
      continue;
    }
    // Out past the green round its home, a tree child at the base breaks off and comes back (`home-leash.ts`).
    if (sprout && stepHomeLeash(this as Town, p)) {
      if (p.moving()) this.walk(p, dt);
      continue;
    }
    // Called to merge, it runs to its place in the ring and stands there until the fold (`sprout-merge.ts`).
    if (sprout && stepMergeCall(this as Town, p)) {
      if (p.moving()) this.walk(p, dt);
      continue;
    }
    // With no foe near, a tree child at work need not look for one.
    if (
      !sprout || p.activity === Activity.Fighting || p.task === Activity.Fighting || p.hunting ||
      targetedDungeon(p) >= 0 || foeNear(p.position)
    )
      this.fight(p, dt);
    // A tree child's state follows the band, the fight and its claim (`unit-behaviour.ts`).
    if (sprout) updateMode(this as Town, p);
    // At the base: fighting kinds defend a place struck; workers keep away from a known foe (`settlement-defence.ts`).
    if (sprout && stepDefence(this as Town, p)) continue;
    if (p.activity === Activity.Fighting || p.crossingDoorway()) continue;
    if (sprout && recoverAtCampfire(this, p, dt)) continue;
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
        const repairing = place.built();
        if (repairing ? prepareBuildingRepair(this as Town, p, place) : this.prepareConstruction(p, Activity.Building, place.id)) break;
        if (usesWorkStrokes(p)) {
          if (repairing ? place.repairCredit > 0 : place.progress < place.materials.limit())
            beginConstructionStroke(this as Town, p, place.id, place.center, repairing ? 'repairing' : 'building');
        } else if (workBuilding(this as Town, place, repairing, f(dt * workEfficiency(p, 'construction')))) {
          hammerContact(this, p, dt, place.center);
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
        const animated = usesWorkStrokes(p),
          spot = roadWorkSpot(this,p,road),
          off = distance(p.position, spot);
        if (off > roadLayReach && emptyHanded(this as Town, p, Activity.Roadwork, road.id) && this.prepareConstruction(p, Activity.Roadwork, road.id)) break;
        // A step ahead of the front they lay from where they stand: the front comes to them.
        if (off > (animated ? roadCrewStep : f(0.0001)) && !waitsForFront(road, spot, p.position)) {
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
        const mode = !paving ? 'laying' : road.paving >= 0 ? 'paving' : 'mending';
        if (mode !== 'mending' && this.prepareConstruction(p, Activity.Roadwork, road.id)) break;
        if (animated) {
          const share = paving ? road.paving : road.built;
          if (mode === 'mending' || share < road.materials.limit()) {
            const heading = roadWorkHeading(road);
            beginConstructionStroke(this as Town, p, road.id, heading ? add(spot, scale(heading, .5)) : spot, mode);
          }
          break;
        }
        if (workRoad(this as Town, road, mode, f(dt * workEfficiency(p, 'construction')))) hammerContact(this, p, dt);
        const more = mode === 'laying' ? road.built < 1 : mode === 'paving' && road.paving >= 0;
        if (more && !waitsForFront(road, roadWorkSpot(this,p,road), p.position)) {
          if (this.walkTo(p, roadWorkSpot(this,p,road))) this.walk(p, dt);
          // A bridge can enter a new water cell between the ordinary 5% updates.
          // Publish that newly laid segment before the next walking step; stale
          // navigation must neither strand its builder nor force a position jump.
          else this.roadChanged();
        }
        break;
      }
      case Activity.Felling:
      case Activity.Mining:
        harvestWork(this, p, dt);
        break;
      case Activity.Collecting:
        if (this.time >= p.until) {
          p.activity = Activity.Idle;
          p.until = this.time;
          if ([Activity.Building, Activity.Roadwork].includes(p.task)) this.resumeOrder(p);
          // What it gathered went straight to Odin: nothing to carry, it goes back to work.
          else if (p.carrying <= 0 && packTotal(p) <= 0) break;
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

function harvestWork(town: TickTown, p: Person, dt: number): void {
  const odin = isOdin(p), place = town.site(p.target);
  const stone = p.activity === Activity.Mining,
    x = p.tree % town.world.width(),
    y = Math.trunc(p.tree / town.world.width()),
    job = town.building(p.job),
    exists =
      p.tree >= 0 &&
      town.world.inside(x, y) &&
      (stone ? mining.deposit(town.world, x, y) : town.world.at(x, y).trees > 0),
    clearing = !stone && (p.task === Activity.Building || p.task === Activity.Roadwork),
    construction = p.task === Activity.Building || p.task === Activity.Roadwork,
    product = exists && !clearing ? harvestProduct(town.world, x, y, stone) : Product.Wood;
  if (
    !exists || !canHarvest(p, product, stone && p.tree === town.world.basaltCell) ||
    (!clearing &&
      p.task === Activity.Working &&
      !p.ordered &&
      job &&
      job.kind !== (stone ? Structure.Quarry : Structure.Lumberyard) &&
      processingRecipe(job.kind)?.input !== (stone ? Product.Stone : Product.Wood))
  ) {
    p.tree = -1;
    p.activity = Activity.Idle;
    p.until = town.time;
    return;
  }
  if (place) place.workedSeconds = f(place.workedSeconds + f(dt));
  let stroke = activeWorkStroke(p, town.time);
  const duration = stroke?.harvest?.duration ?? harvestDuration(p, stone),
    started = stroke?.harvest?.started ?? p.until - duration,
    timing = { period: harvestSwingPeriod(duration), impact: harvestTiming.impact },
    contact = workImpactBetween(town.time - dt - started, Math.min(duration, town.time - started), timing);
  if (!stroke && usesWorkStrokes(p)) {
    const aim = stone ? mining.position(x, y) : treePosition(town.world, x, y, town.world.at(x, y).trees - 1);
    stroke = beginHarvestStroke(town as Town, p, aim, started, duration);
  }
  const restingAt = Math.max(town.time, stroke?.end ?? town.time);
  let fractured = false;
  if (contact !== null) {
    let stoneStage: number | undefined;
    if (stone && product === Product.Stone && contact < duration - 1e-8) {
      const stage = miningStageAtContact(contact, duration);
      if (stage > (town.world.tiles[p.tree].miningStage ?? 0)) {
        town.world.setMiningStage(p.tree, stage);
        stoneStage = stage;
        fractured = true;
      }
    }
    town.timberEvents.push({
      serial: town.nextTreeEvent++, kind: stone ? TreeWorkKind.Mine : TreeWorkKind.Chop,
      person: p.id, cell: p.tree, index: stone ? 0 : town.world.at(x,y).trees - 1,
      worker: { ...p.position }, at: Math.abs(contact - duration) < 1e-8 ? p.until : started + contact,
      stoneStage,
    });
  }
  // A tree child takes one unit a trip: the source stands until its last (`harvest-trips.ts`).
  if (partTrip(town, p, p.tree, product, clearing)) {
    // A stone trip ends at a fracture. Timber, ore and bones wait for the contact that earns their share of the work.
    const need = tripShare(town, p.tree, product) * duration;
    const reached = stone && product === Product.Stone ? fractured
      : stroke ? contact !== null && contact >= need : town.time >= started + need;
    if (!reached) return;
    takeOne(town, p.tree);
    p.carriedProduct = product;
    // Gathered, it goes straight to Odin (`straightToOdin`); a builder keeps what it gathered for its site.
    if (construction || !straightToOdin(town, product, 1, p.position)) p.carrying += 1;
    p.tree = -1;
    p.activity = Activity.Collecting;
    p.until = restingAt + collectSeconds(stone);
    return;
  }
  if (town.time < p.until) return;
  const left = harvestAmount(product) - takenFrom(town, p.tree, product);
  sourceGone(town, p.tree);
  if (stone) {
    town.world.at(x, y).quarried = true;
    town.world.setMiningStage(p.tree, 0);
    if (p.tree === town.world.basaltCell) {
      town.combatState.flows.clear();
      town.notify('The basalt passage is open');
    }
  } else --town.world.at(x, y).trees;
  town.timberEvents.push({
    serial: town.nextTreeEvent++,
    kind: stone ? TreeWorkKind.Shatter : TreeWorkKind.Fall,
    person: p.id,
    cell: p.tree,
    index: town.world.at(x, y).trees,
    worker: { ...p.position },
    at: p.until,
  });
  const foot = stone ? mining.position(x, y) : treePosition(town.world, x, y, town.world.at(x, y).trees);
  p.carriedProduct = product;
  if (odin && !construction) {
    // What Odin fells or mines himself lies at its foot and flies into the stores, his pouch (`odin-pouch.ts`); out of
    // his reach a free tree child is sent for it.
    layLoad(town, foot, product, left);
  } else if (isTreeBorn(p) && left > 1) {
    // A tree child clearing a way fells the whole tree, carries its one and leaves the rest at the stump.
    p.carrying += 1;
    layLoad(town, foot, product, left - 1);
  } else if (construction || !straightToOdin(town, product, left, foot)) p.carrying += left;
  // A felled tree or a broken rock redraws its row; the basalt passage opens ground and is a change of its own.
  if (p.tree === town.world.basaltCell) ++town.changes;
  else town.sceneryChanged(p.tree);
  p.tree = -1;
  p.activity = Activity.Collecting;
  // Odin does not stoop for the load: he moves on at once (what he felled on his own stays on the ground).
  p.until = restingAt + (odin ? 0 : collectSeconds(stone));
}

/** A builder on its way with the site short of material turns to fetch it as soon as the need is known. */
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
