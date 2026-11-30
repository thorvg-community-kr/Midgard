// Worlds beyond a gate are gone: no party sets out any more. A save from when one could be out there still holds it
// (the party, the raised world in the sea, its loot); the reader brings everyone home with what they earned.
import { Activity, Role, type Person } from './person';
import { Resources } from './building-catalog';
import { walkingObstacles } from './town-models';
import { add, point, rotated } from './geometry';
import { DungeonKind, type Dungeon } from './world-types';
import { monsterEntrance } from './town-monsters';
import { rebuildGround } from './play-area';
import { inArea, planRealm, sinkRealm, type RealmPlan } from './realm-layout';
import type { Town } from './town';
import type { TownState } from './town-state';

export { FirstSlam } from './first-slam';

const inRealm = (town: TownState, at: { x: number; y: number }): boolean =>
  town.realmGate >= 0 && inArea(town.realmArea, at);
/** The raised world's chambers, for the reader to restore its passages before the party is brought home. */
export function realmPlan(town: TownState): RealmPlan | null {
  if (town.realmGate < 0 || !town.realmArea) return null;
  const key = `${town.realmGate}:${town.realmFloor}:${town.realmArea.x}:${town.realmArea.y}:${town.realmArea.size}`;
  if (town.realmPlanKey !== key) {
    town.realmPlanKey = key;
    town.realmPlanCache = planRealm(town.world.seed(), town.realmGate, town.realmFloor, town.realmArea);
  }
  return town.realmPlanCache;
}
function closeRealm(town: Town): void {
  town.beasts = town.beasts.filter((m) => !inRealm(town, m.home));
  const state = town.combatState;
  state.flows.clear();
  state.steering.clear();
  state.struckAt.clear();
  state.spoils = 0;
  state.breakAt = null;
  state.lostAt = -1;
  const sites = town.world.dungeons();
  if (sites.at(-1)?.kind === DungeonKind.Return) {
    sites.pop();
    town.open = town.open.slice(0, sites.length);
    if (town.depth.length > sites.length) town.depth.length = sites.length;
  }
  if (town.realmArea) sinkRealm(town.world, town.realmArea);
  town.realmGate = town.realmGuardian = -1;
  town.realmArea = null;
  town.realmLoot = new Resources();
  town.realmCleared = false;
  ++town.changes;
  ++town.realmRevision;
}
function bringHome(town: Town, party: Person[], site: Dungeon): void {
  rebuildGround(town, walkingObstacles(town.placed));
  party.forEach((p, i) => {
    p.position = town.grid.nearestWalkable(
      add(monsterEntrance(site), rotated(point(0.6 + 0.25 * Math.floor(i / 6), 0), (i * 6.2832) / Math.min(6, party.length))),
    );
    p.entrance = { ...p.position };
    p.threshold = { ...p.position };
    p.doorway = 0;
    p.inside = false;
    p.path = [];
    p.activity = p.downedAt >= 0 ? Activity.Downed : Activity.Idle;
    p.task = Activity.Idle;
    p.taskSite = p.target = p.foe = -1;
    p.ordered = p.approachingOrder = p.hunting = p.holding = false;
    p.until = town.time;
  });
}
/** Everyone beyond a gate or on the way into one comes home at the gate's mouth, and its spoils reach the stores. */
export function retireExpeditions(town: Town): void {
  if (town.realmGate >= 0) {
    const site = town.world.dungeons()[town.realmGate],
      loot = town.realmLoot;
    const occupants = town.folk.filter((p) => inRealm(town, p.position));
    const party = occupants.filter((p) => p.role === Role.Resident && p.faction === town.controlFaction);
    const village = party.length ? town.settlementOf(party[0]) : (town.camp()?.id ?? -1);
    closeRealm(town);
    bringHome(town, occupants, site);
    town.credit(loot, village);
    town.realmPatrol = [];
    town.realmBroodCalled = false;
    town.realmPatrolAt = 0;
  }
  for (const p of town.folk) {
    if (p.activity !== Activity.Expedition && p.activity !== Activity.Exploring) continue;
    if (p.inside || p.crossingDoorway()) {
      const site = town.world.dungeons()[p.target];
      p.position = town.grid.nearestWalkable(site ? monsterEntrance(site) : town.world.camp());
    }
    p.inside = false;
    p.doorway = 0;
    p.entrance = p.threshold = { ...p.position };
    p.activity = p.task = Activity.Idle;
    p.ordered = p.approachingOrder = p.holding = false;
    p.taskSite = p.target = p.foe = -1;
    p.path = [];
    p.until = town.time;
  }
  town.parties = [];
}
