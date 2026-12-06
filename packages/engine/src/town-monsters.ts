import { foeBlowTaken } from './foe-skills';
import { leapBrace, type OpenerBlow } from './leap-opener';
import { auraBlow } from './aesir-aura';
import { attackDungeon, dungeonLevelsPerTier, targetedDungeon } from './dungeon-siege';
import { baseWorker, noteStruck, strikerOf } from './worker-strikes';
import { defendsItself, selfDefenceBlow, workerFightRules } from './worker-self-defence';
import { ahead, comingBack, guards, shunsFights, wayTo } from './night-roles';
import { reachFor } from './home-leash';
import { sameFaction } from './faction';
import { runOver, sealProgress } from './gate-seals';
// Native town_monsters.cpp combat, raids, expeditions and damage. Native RNG order is retained.
import { TownState } from './town-state';
import { Person, Monster, Race, Role, Calling, Activity, experienceForLevel } from './person';
import { Building } from './town-models';
import { Structure, Resources, isSeat, structureSpec } from './building-catalog';
import { Dungeon, DungeonKind, impassable } from './world-types';
import { WorldMap } from './world-map';
import { Point, point, add, sub, scale, rotated, distance, normalized } from './geometry';
import { f32 as f, hash01, lround } from './numeric';
import { animalSpec, huntsWildlife } from './wildlife';
import { contactReach, withinWallReach } from './monster-engagement';
import { spreadFighter } from './person-navigation';
import { aimGroup, huntOdin, planRaiderApproach } from './monster-navigation';
import { chill, chillPace, mastered, masteryRules, turnsFirstBlow } from './masteries';
import { setBurning } from './mage-spells';
import { byTier, varietyOf, varietyPower, varietyRules } from './kind-varieties';
import { heartBlow } from './heartening';
import { riposte } from './kind-skills';
import { bounded } from './play-area';
import { bandPress } from './band-press';
import { noteFelled, noteHarm } from './unit-deeds';
import { besieged, campTier, flowRate, flowSwell, gameMinutes, groupGap, groupRanks, groupSize, hardnessNow, pressBrutes, pressOn, pressToughness, raidMuster, raidRoom, siegeMonsterLevel, siegeRaids } from './raid-progression';
import { beyond, firstRaidSent, gateActive, gateCenter, raidableBuilding, streamMuster, musterRules } from './gate-progression';
import { attackDamage, attackReach, combatItem, damageTakenMultiplier, raisedShield } from './equipment';
import { CombatCue, MonsterRank, combatRules } from './combat-events';
import { Boon, boon, boonRules } from './gate-boons';
import { inArea } from './realm-layout';
import { FirstSlam } from './first-slam';
import { bossBoon, bossFalls, isBoss, isRimeGiant } from './boss-raids';
import { crumbleSummoned } from './boss-patterns';
import { bossFelled, dressForStep, stepToughness, strikeWithFamily } from './campaign-steps';
import { championFallsNotice, isChampion, raidRewardHealth, rankMonster, rankPause, rankRules, rankWorth } from './monster-ranks';
import { StrikeKind, chainStrike, strikeOf, type StrikeSpec } from './strike-kind';
import { aimAt, areaBlows, areaTargets, blowArea } from './blow-area';
import { hitPoint, landing, landOf, tallyLanding, sweetSpotRules, type SpotKind } from './sweet-spot';
import { isOdin, odinOf } from './odin-identity';
import { odinLearnsFrom, treeBornGame } from './sprouts';
import { gainExperience } from './level-up';
import { drawIn, type Remains } from './odin-remains';
import { creatureById, creaturesNear, creaturesOutward, peopleNear, raidAfoot } from './nearby-units';
import { isSprout } from './sprouts';
import { noticeRules, personNotice, personNoticeMost, strikingAt } from './fight-reach';
import { crowdedBy, standToFight } from './fighter-ring';
import { disengage } from './ranged-disengage';
import { chainFromBlow } from './odin-skills';
import type { Town } from './town';
import { beginSwing, blowTempo, swingInterval } from './swing';
import { setOutRunning } from './raider-rush';
import { sproutCombatRules, sproutStats, sproutTier } from './sprout-rules';
import { pushAway } from './combat-shove';
import { spendHornGuard } from './aesir-guard';
import { foeAreaRules, foeAreaVictims, foeBlowArea, throwsBack } from './foe-blow-area';
import { wallRules } from './wall-breach';
export interface CombatTown extends TownState {
  strikeDown(p: Person, cause: string, notice?: string): void;
  blowStrength(p: Person): number;
  hurtCreature(foe: Monster, damage: number, by: Person | null): boolean;
  blowAgainst(foe: Monster, damage: number): number;
  walk(p: Person, dt: number): void;
  reveal(x: number, y: number, radius: number): void;
  walkTo(p: Person, at: Point): boolean;
  power(p: Person): number;
  settlementOf(p: Person | Building): number;
  store(gain: Resources, village: number): void;
  rewardExperience(p: Person, points: number): void;
  creatureTarget(id: number): Monster | null;
  strike(p: Person, foe: Monster, from?: Point, opener?: OpenerBlow): void;
  hurtGuest(p: Person, killed: boolean): void;
  raiding(): boolean;
  resumeOrder(p: Person): boolean;
  changeRenown(village: number, amount: number): void;
  raze(id: number): void;
  orderAttackDungeon(ids: number[], gate: number): boolean;
  setOrder(p: Person, task: Activity, target?: number): void;
}
export interface BiteTown extends TownState {
  hurtGuest(p: Person, killed: boolean): void;
  strikeDown(p: Person, cause: string, notice?: string): void;
  camp(id?: number): Building | null;
  settlementOf(p: Person | Building): number;
}
// Read at the call: an import cycle may load this module before `gate-progression.ts`.
export const lairOf: typeof gateCenter = (site) => gateCenter(site);
export const monsterEntrance = (site: Dungeon): Point =>
  point(f(site.origin.x + 1), f(site.origin.y + f(2.3)));
export interface Breed {
  health: number;
  bite: number;
  speed: number;
  pause: number;
}
// The breed supplies the base stats. A raiding pack and a dungeon guardian use different scales.
export function breedOf(kind: DungeonKind): Breed {
  switch (kind) {
    case DungeonKind.Cave:
      return { health: f(13.5), bite: f(0.028), speed: f(1.45), pause: 1 };
    case DungeonKind.Crypt:
      return { health: 21, bite: f(0.023), speed: f(0.9), pause: f(1.3) };
    case DungeonKind.Portal:
      return { health: f(10.5), bite: f(0.04), speed: f(1.25), pause: f(0.9) };
    case DungeonKind.Ruin:
      return { health: f(16.5), bite: f(0.025), speed: f(1.1), pause: 1 };
    case DungeonKind.GiantHall:
      return { health: 48, bite: f(0.06), speed: f(0.85), pause: f(1.6) };
    default:
      return { health: 18, bite: f(0.04), speed: 1, pause: 1 };
  }
}
/** The kind of the place a monster belongs to; one of no place of this map (a test's, a scene's) is of a ruin. The Rime
 * giant boss is of the giants' kind (its figure and its pace) whatever place it came by. */
export const lairKind = (map: { dungeons(): readonly Dungeon[] }, beast: { lair: number }): DungeonKind =>
  beast instanceof Monster && isRimeGiant(beast) ? DungeonKind.GiantHall : (map.dungeons()[beast.lair]?.kind ?? DungeonKind.Ruin);
export const lairBreed = (map: { dungeons(): readonly Dungeon[] }, beast: { lair: number }): Breed =>
  breedOf(lairKind(map, beast));
export function steps(map: WorldMap, to: Point): boolean {
  const tile = map.cell(to);
  return !!tile && !impassable(tile.terrain);
}
export const reachOf = (p: Person): number => f(attackReach(p));
/** A bow or staff shoots; every other weapon, however long, strikes hand to hand. */
export const shoots = (p: Person): boolean => {
  const shape = combatItem(p)?.visual;
  return shape === 'bow' || shape === 'staff';
};
export const blowOf = (p: Person): number => f(attackDamage(p));
export function power(this: CombatTown, p: Person): number {
  return f(attackDamage(p));
}
/** The raid alarm sounds when the stream reaches a standing building. */
export function raiding(this: TownState): boolean {
  return raidAfoot(this);
}
/** The defenders’ blows and standing watchtowers contribute to the size of a raid. */
export function settlementMight(town: TownState & { power(p: Person): number }): number {
  let might = 0;
  for (const p of town.folk)
    if (
      p.role === Role.Resident && p.faction === town.controlFaction && p.health > 0 && p.downedAt < 0 &&
      p.activity !== Activity.Leaving
    )
      might += raidMuster.perBlow * f(town.power(p)) * p.vitalityMultiplier();
  for (const b of town.placed) {
    if (!b.built() || b.faction !== town.controlFaction) continue;
    if (b.kind === Structure.Watchtower) might += raidMuster.perTower;
  }
  return might;
}
/** Raiders a minute out of the open place `gate` now: its flow by the clock, the settlement's might and its swell. */
export function placeFlow(town: TownState & { power(p: Person): number }, gate: number): number {
  const minutes = gameMinutes(town);
  return flowRate(minutes, settlementMight(town), town.climate().night > 0.5, town.days) *
    flowSwell(town.world.seed(), gate, minutes);
}
/**
 * One group of the besieged game's stream sets out from an open place, unannounced: it is seen coming. Its size is the
 * place's flow over `gap` seconds, at least `least`. The flow follows the game's saved clock (`gameMinutes`), so it
 * carries across a save.
 */
export function sendPack(this: CombatTown, gate: number, gap = groupGap(this.days, 0.5, gameMinutes(this)), least = 1): number {
  if (!gateActive(this, gate)) return 0;
  const seed = this.world.seed(),
    count = this.raidCount,
    size = Math.max(least, groupSize(placeFlow(this, gate), gap, hash01(seed, count, gate, 0x6a3))),
    room = raidRoom(this),
    ranks = groupRanks(Math.min(size, room), gameMinutes(this), (i) => hash01(seed, count, i, 0x7b1), pressBrutes(this));
  // What the cap holds back presses on: the next groups come bulkier and tougher (`pressure`).
  pressOn(this, size - ranks.length);
  const sent = sendRanks(this, gate, ranks);
  ++this.raidCount;
  firstRaidSent(this, gate);
  return sent.length;
}
/**
 * Raiders of the stream's make, of these ranks: a group as `sendPack` sends it. In a game the player is in they come
 * out of the land beyond one of the play area's entries (`streamMuster`), and walk all the land (`town.afield`).
 */
export function sendRanks(town: CombatTown, gate: number, ranks: readonly MonsterRank[], forOdin = false): Monster[] {
  const was = town.afield;
  town.afield = true;
  try {
    return musterRanks(town, gate, ranks, forOdin);
  } finally {
    town.afield = was;
  }
}
function musterRanks(town: CombatTown, gate: number, ranks: readonly MonsterRank[], forOdin: boolean): Monster[] {
  if (!besieged(town) && !town.placed.some(b => raidableBuilding(town, b))) return [];
  // The group gathers behind its mouth, farther out, so that none of it stands nearer the play area than the mouth.
  // It gathers loosely, not on one point, so that it sets out as a body (`musterRules.gather` tiles between members).
  const spread = musterRules.gather * Math.sqrt(Math.max(0, ranks.length - 1)),
    muster = streamMuster(town, gate, town.raidCount, spread), mouth = town.grid.nearestWalkable(muster.at),
    behind = muster.back && add(mouth, scale(muster.back, spread)),
    entrance = behind && town.grid.walkable(behind) && town.grid.clear(mouth, behind, Infinity, true) ? behind : mouth,
    bite = muster.lair === gate ? 1 : kindBite(town.world, muster.lair),
    // Later is harder: health and bite by the minutes held (`hardness`), never more raiders.
    hard = town.combatField ? 1 : hardnessNow(town) * (forOdin ? 1 : pressToughness(town)),
    press = bandPress(town);
  const group = ranks.map((rank, i) => {
    const out = rotated(point(musterRules.gather * Math.sqrt(i), 0), i * 2.39996),
      fits = (q: Point) => town.grid.walkable(q) && town.grid.clear(entrance, q, Infinity, true),
      slot = add(entrance, out), half = add(entrance, scale(out, 0.5)),
      at = fits(slot) ? slot : fits(half) ? half : entrance;
    const beast = new Monster(town.nextMonster++, muster.lair, at);
    beast.raider = true;
    beast.home = { ...at };
    beast.prey = -1;
    beast.health = siegeRaids.health * (rank === MonsterRank.Guardian ? 1 : siegeRaids.minionHealth);
    beast.strength = siegeRaids.strength * (rank === MonsterRank.Swarmer ? raidMuster.swarmBite : 1) * bite;
    // It climbs out of the ground of the land beyond: where a wider screen than the widest views shows its mouth
    // (`playAreaRules.sight`), it is seen rising there in the family's look, never popping into view.
    if (bounded(town)) beast.bornAt = town.time;
    setOutRunning(beast, town.time);
    rankMonster(beast, rank);
    if (hard !== 1) {
      setOutHardness.set(beast, hard);
      beast.health = f(beast.health * hard);
      beast.vigor = f(beast.vigor * hard);
      beast.strength = f(beast.strength * hard);
    }
    // The campaign's day follows the band's strength (`band-press.ts`); it teaches as the day's hardening alone.
    if (!forOdin && press !== 1) {
      beast.health = f(beast.health * press);
      beast.vigor = f(beast.vigor * press);
      // A band that lost its fighters is bitten gentler too, or Odin stands alone against the day's full bite.
      if (press < 1) beast.strength = f(beast.strength * press);
    }
    // In the campaign (`campaign-steps.ts`) the day's family is tougher by its own measure and its step's.
    dressForStep(town, beast);
    town.beasts.push(beast);
    return beast;
  });
  // Choose the group's destination before making any paths. Building-bound raiders share its approach.
  if (forOdin) huntOdin(town, group);
  else aimGroup(town, group, entrance, town.raidCount);
  const routes = new Map<number, Point[]>();
  for (const beast of group) planRaiderApproach(town, beast, routes);
  return group;
}
/** What a raider teaches Odin at least: few and tough, each one felled is worth a few of the old swarm's. */
const raidLeastLesson = 3;
/** The hardening a raider set out with (the day's and the cap's pressure, `pressToughness`), so what it teaches is
 * taken from its health without either; kept in memory only (after a load, the day's alone). */
const setOutHardness = new WeakMap<Monster, number>();
/**
 * A raider of another kind than the land beyond's first bites so that it takes as much a second as the first kind
 * does: each kind keeps its own pace and the rhythm of its blows, and the stream's weight stays the horde's.
 */
function kindBite(map: WorldMap, lair: number): number {
  const own = lairBreed(map, { lair }), first = lairBreed(map, { lair: beyond });
  return (first.bite / first.pause) * (own.pause / own.bite);
}
/** Whom each monster struck last, so its blows on one mark keep one side. */
const lastMark = new WeakMap<Monster, number>();
/** How far a mark must stand on the other side (along the screen's left and right) before the blows turn to it. */
const turnMargin = 0.35;
/**
 * The way a blow is struck: toward the mark, but on the side the last blow on the same mark faced while the mark has
 * only shifted a little across, so a creature at someone's throat does not jerk left and right from blow to blow.
 */
function blowHeading(beast: Monster, prey: Person): Point {
  const toward = sub(prey.position, beast.position),
    lean = toward.x - toward.y,
    was = beast.swingHeading,
    side = was ? Math.sign(was.x - was.y) : 0;
  const same = lastMark.get(beast) === prey.id;
  lastMark.set(beast, prey.id);
  if (!same || !side || Math.sign(lean) === side || Math.abs(lean) > turnMargin) return toward;
  // Keep the side: lay the heading just over the screen's diagonal on the old side.
  const along = (toward.x + toward.y) / 2, keep = (side * Math.max(Math.abs(lean), 0.14)) / 2;
  return point(along + keep, along - keep);
}
/** One monster blow against a resident, shared by the overworld and the worlds beyond: begun and landed at once (a slam,
 * a skill's strike). A raider's ordinary blow winds up first and a shot flies (`foe-strikes.ts`). */
export function monsterBite(
  town: BiteTown,
  beast: Monster,
  prey: Person,
  breed: Breed,
  power = 1,
  slam = false,
  ranged = false,
): void {
  power *= biteBegins(town, beast, prey, breed, slam);
  biteLands(town, beast, prey, breed, power, slam, ranged);
}
/** A blow begins: its rhythm is set from now and the figure turns to its mark. Returns the share of its power it strikes
 * with (a raider bites more often and as much lighter, `siegeRaids.biteTempo`; a boss and a slam keep their own). */
export function biteBegins(town: BiteTown, beast: Monster, prey: Person, breed: Breed, slam = false): number {
  const tempo = beast.raider && beast.rank !== MonsterRank.Guardian && !slam ? siegeRaids.biteTempo : 1;
  // A chilled enemy's bites come slower too, by the root of its chill (`masteries.ts`).
  beast.ready = town.time + (breed.pause * rankPause(beast) * tempo) / Math.sqrt(chillPace(town as unknown as TownState, beast));
  beast.swingAt = town.time;
  beast.swingHeading = blowHeading(beast, prey);
  return tempo;
}
/** A blow lands on `prey`, who is there to take it; `from` is where a shot was loosed from. */
export function biteLands(town: BiteTown, beast: Monster, prey: Person, breed: Breed, power: number, slam = false, ranged = false, from?: Point): void {
  // A merged sword ready for it parries and answers at once (`kind-skills.ts`).
  if (!slam && riposte(town as unknown as CombatTown, prey, beast)) {
    town.engage(prey);
    noteStruck(town as unknown as TownState, prey, beast);
    town.emit(CombatCue.Block, prey.position, { person: prey.id, creature: beast.id });
    return;
  }
  // The blow takes everyone of Odin's its weapon and body reach, each whole (`foe-blow-area.ts`).
  const area = slam ? null : foeBlowArea(town, beast, prey, ranged),
    others = area ? foeAreaVictims(town, beast, area, prey) : [];
  const ward = biteOne(town, beast, prey, breed, power, slam, ranged, area?.kind ?? StrikeKind.Single, true, from);
  for (const other of others) {
    const cover = biteOne(town, beast, other, breed, power, slam, ranged, area!.kind, false, from);
    if (throwsBack(area!) && other.health > 0 && !other.swing) pushAway(town, other, prey.position, foeAreaRules.brute.push * cover);
  }
  if (area && throwsBack(area) && prey.health > 0 && !prey.swing) pushAway(town, prey, beast.position, foeAreaRules.brute.push * ward);
}
/** One of Odin's people takes `beast`'s blow: turned by a shield or hurt. */
function biteOne(town: BiteTown, beast: Monster, prey: Person, breed: Breed, power: number, slam: boolean, ranged: boolean,
  strike: StrikeKind, primary: boolean, origin?: Point): number {
  town.engage(prey);
  noteStruck(town as unknown as TownState, prey, beast);
  const shield = raisedShield(prey);
  // A mastered warrior's shield turns the first blow of every fight (`masteries.ts`).
  if (!slam && shield && (turnsFirstBlow(town, prey) || town.roll() < shield.block)) {
    town.blows.push({
      serial: town.nextBlow++,
      from: { ...(origin ?? beast.position) },
      to: { ...prey.position },
      damage: 0,
      onPerson: true,
      ranged,
      at: town.time,
      person: prey.id,
      blocked: true,
      strike,
      primary,
    });
    town.emit(CombatCue.Block, prey.position, { person: prey.id, creature: beast.id });
    return 1;
  }
  const ward = spendHornGuard(prey, town.time),
    soak = damageTakenMultiplier(prey, slam ? 0.5 : 1, shield),
    // A leaper just landed braces (`leap-opener.ts`).
    bite = f(breed.bite * beast.strength * power * soak * ward * leapBrace(prey, town.time));
  prey.health = f(prey.health - f(bite / prey.vitalityMultiplier()));
  // A frost blow chills and a fire blow burns (`campaign-steps.ts`).
  strikeWithFamily(town, beast, prey, bite);
  town.blows.push({
    serial: town.nextBlow++,
    from: { ...(origin ?? beast.position) },
    to: { ...prey.position },
    damage: Math.max(1, lround(f(bite * 100))),
    onPerson: true,
    ranged,
    at: town.time,
    person: prey.id,
    strike,
    primary,
  });
  const alarm = beast.raider ? Math.min(1, beast.strength) : 1;
  prey.stress = Math.min(1, f(prey.stress + f(0.03 * alarm)));
  town.hurtGuest(prey, prey.health <= 0);
  if (prey.health <= 0) {
    const cause = beast.rank === MonsterRank.Guardian ? 'Killed by the guardian' : 'Killed by monsters';
    town.strikeDown(prey, cause, prey.name + ' was ' + cause.toLowerCase());
  }
  return ward;
}
export function rewardExperience(this: TownState, p: Person, points: number, includeDowned = false): void {
  if (boon(this, Boon.Lore)) points = Math.round(points * boonRules.loreExperience);
  gainExperience(this, p, points, includeDowned);
}
/** The weapon and its wielder's attributes set the blow before songs, rally, Valor and crits. */
export function blowStrength(this: CombatTown, p: Person): number {
  return f(
    (selfDefenceBlow(this as unknown as TownState, p) ?? blowOf(p)) * (boon(this, Boon.Valor) ? boonRules.valorAttack : 1) * auraBlow(this, p) * heartBlow(p),
  );
}
/** What a blow of `damage` leaves after the hide of a monster beyond a gate. */
export function blowAgainst(this: TownState, foe: Monster, damage: number): number {
  if (foe.animal !== null || this.realmGate < 0 || !inArea(this.realmArea, foe.home)) return damage;
  return f(Math.max(damage * 0.2, damage - rankRules.hide));
}
/** The killer and their nearby fighting allies learn from a defeated monster. */
export function hurtCreature(this: CombatTown, foe: Monster, damage: number, by: Person | null): boolean {
  if (foe.health <= 0) return false;
  if (by && foe.animal === null) this.engage(by);
  if (foe.rank === MonsterRank.Den) this.combatState.struckAt.set(foe.id, this.time);
  damage = foeBlowTaken(this, foe, damage);
  if (damage < 0) return false;
  if (foe.animal === null) noteHarm(this, by, Math.min(damage, foe.health));
  foe.health = f(foe.health - damage);
  if (foe.health > 0) return false;
  if (!by) return true;
  this.combatState.slayers.set(foe.id, by.id);
  if (foe.animal !== null) return true;
  // What it teaches Odin is drawn into him at once, wherever it fell (`odin-remains.ts`); an enemy that falls to Odin or
  // near him gives a little of his mana back the same way.
  const odinNow = treeBornGame(this) ? odinOf(this) : null,
    remains: Remains | null = odinNow ? { points: 0, mana: false } : null,
    paid = () => {
      if (remains && odinNow && remains.points > 0) drawIn(this, foe.id, foe.position, remains, (r) => this.rewardExperience(odinNow, r.points));
    };
  if (remains && odinLearnsFrom(odinNow, by, foe.position)) remains.mana = true;
  const weight = rankWorth(foe), scraps = new Resources();
  // A swarm leaves scraps: one bone for every few small ones.
  scraps.bones = weight >= 1 ? 2 : foe.id % 3 === 0 ? 1 : 0;
  if (foe.rank === MonsterRank.Brute) scraps.hides = 1;
  if (this.realmGate >= 0 && inArea(this.realmArea, foe.home)) this.realmLoot.add(scraps);
  else if (!scraps.empty()) this.store(scraps, this.settlementOf(by));
  // A raider hardened by the minutes held (`hardness`), or by the campaign's step and family (`stepToughness`),
  // teaches no more than it did unhardened, so the levels keep their pace while the horde grows tougher.
  const ordinary = foe.raider && foe.vigor > 0 ? Math.max(raidLeastLesson, Math.round(raidRewardHealth(foe, (setOutHardness.get(foe) ?? hardnessNow(this)) * stepToughness(this, foe)) * 1.33)) :
    lround(f(lairBreed(this.world, foe).health * weight));
  // Nightly raids keep training the army between dungeon tiers. Opening scouts always teach the base amount.
  const lesson = foe.raider && foe.level > 1 ? foe.level + sealProgress(this).sealed * dungeonLevelsPerTier : foe.level;
  // The tree-born have no levels: what one of them kills, anywhere, teaches Odin, and nobody else is asked.
  if (by.race === Race.TreeBorn) {
    const odin = odinOf(this);
    if (odin && odin.health > 0) {
      const level = Math.min(lesson, odin.level + dungeonLevelsPerTier, Person.maximumLevel - 1),
        points = level > 1 ? Math.max(ordinary, Math.round(experienceForLevel(level) * weight / 40)) : ordinary;
      if (remains) remains.points += points;
      else this.rewardExperience(odin, points);
    }
    paid();
    return true;
  }
  // Only who fights near the fall learns from it, and whoever struck the blow from any distance.
  const near = peopleNear(this, foe.position, 6);
  for (const ally of near.includes(by) ? near : [by, ...near]) {
    if (!sameFaction(ally, by) || ally.health <= 0) continue;
    if (ally.id !== by.id) {
      if (ally.inside || ally.activity !== Activity.Fighting || distance(ally.position, foe.position) > 6) continue;
      if (ally.foe !== foe.id && huntsWildlife(ally, this.animals)) continue;
    }
    // A junior in a late battle can learn up to one dungeon tier ahead of their own level.
    const level = Math.min(lesson, ally.level + dungeonLevelsPerTier, Person.maximumLevel - 1);
    const points = level > 1 ? Math.max(ordinary, Math.round(experienceForLevel(level) * weight / 40)) : ordinary;
    if (remains && ally === odinNow) remains.points += points;
    else this.rewardExperience(ally, points);
  }
  paid();
  return true;
}
/** Counts a dead creature once, for the killer, the chronicle and the presentation. */
export function tallyKill(this: TownState, foe: Monster): void {
  const by = this.combatState.slayers.get(foe.id) ?? -1,
    killer = by >= 0 ? this.person(by) : null;
  this.combatState.forgetCreature(foe.id);
  if (killer) ++killer.kills;
  if (foe.animal === null) ++this.chronicle.monstersSlain;
  if (foe.animal === null) noteFelled(this, killer);
  if (foe.rank === MonsterRank.Guardian && foe.brood === foe.id) ++this.chronicle.guardiansSlain;
  this.emit(CombatCue.Kill, foe.position, { person: killer?.id ?? -1, creature: foe.id });
  // Surtr's fall wins the campaign (`campaign-steps.ts`): nothing more is given for it.
  if (foe.animal === null && isBoss(foe)) bossFelled(this, foe);
  // What a boss summoned crumbles with it (`boss-patterns.ts`).
  if (foe.animal === null && isBoss(foe)) crumbleSummoned(this as unknown as CombatTown, foe);
  // A champion felled, whoever felled it, gives Odin a level (`elite-groups.ts`).
  if (foe.animal === null && (isChampion(foe) || isBoss(foe)) && !runOver(this)) {
    const odin = odinOf(this);
    if (odin && odin.health > 0 && odin.downedAt < 0) {
      rewardExperience.call(this, odin, odin.experienceToNextLevel());
      // A boss felled also makes his next offer rare (`boss-raids.ts`).
      if (isBoss(foe)) this.told.push(bossBoon);
      this.notify(isBoss(foe) ? bossFalls(this, foe) : championFallsNotice);
    }
  }
  if (foe.rank === MonsterRank.Den)
    this.emit(CombatCue.DenDestroyed, foe.position, { person: killer?.id ?? -1, creature: foe.id });
}
/** An Aimed Shot breaks a guardian's wind-up; the slam comes again later. */
export function breakWindup(this: TownState, beast: Monster): void {
  if (beast.id === this.realmGuardian && beast.windupUntil >= 0 && this.firstExpedition.slam === FirstSlam.Winding)
    this.firstExpedition.slam = FirstSlam.Interrupted;
  beast.windupUntil = -1;
  this.combatState.slamAt.set(beast.id, this.time + rankRules.slamBroken);
}
const canCatch = (m: Monster): boolean =>
  m.animal === null && m.health > 0;

/** Secondary targets beside the impact, or in the narrow lane behind a piercing blow. */
function nearbyStrikeTargets(town: CombatTown, from: Point, foe: Monster, spec: StrikeSpec): Monster[] {
  const out: { beast: Monster; gap: number }[] = [];
  const lane = spec.kind === StrikeKind.Pierce ? normalized(sub(foe.position, from)) : null;
  for (const m of creaturesNear(town, foe.position, spec.reach)) {
    if (m === foe || !canCatch(m)) continue;
    const gap = distance(m.position, foe.position);
    if (gap > spec.reach) continue;
    if (lane) {
      const dx = m.position.x - foe.position.x, dy = m.position.y - foe.position.y;
      if (dx * lane.x + dy * lane.y <= 0 || Math.abs(dx * lane.y - dy * lane.x) > 0.28) continue;
    }
    if (spec.kind !== StrikeKind.Splash && !town.grid.clear(foe.position, m.position, Infinity, true)) continue;
    out.push({ beast: m, gap });
  }
  return out
    .sort((a, b) => a.gap - b.gap || a.beast.id - b.beast.id)
    .slice(0, spec.most - 1)
    .map((entry) => entry.beast);
}
/** A trained mage, or a fire mage's spark, follows openings beyond the ordinary splash. Each hop starts at the last
 * target; `leaps` hops at most. */
function chainTargets(town: CombatTown, first: Monster, splashReach: number, leaps = chainStrike.most - 1): Monster[] {
  const targets: Monster[] = [];
  let from = first;
  for (let hop = 1; hop <= leaps; ++hop) {
    let next: Monster | null = null, best = chainStrike.reach;
    for (const m of creaturesNear(town, from.position, chainStrike.reach)) {
      if (m === first || targets.includes(m) || !canCatch(m) || distance(first.position, m.position) <= splashReach) continue;
      const gap = distance(from.position, m.position);
      if (gap > best || (gap === best && next && next.id < m.id) || !town.grid.clear(from.position, m.position, Infinity, true)) continue;
      next = m;
      best = gap;
    }
    if (!next) break;
    targets.push(next);
    from = next;
  }
  return targets;
}
/**
 * Resolve a blow on its contact (`swing.ts`), or a shot as it lands; `from` is where a shot was loosed. Odin's and a
 * tree child's blow is an area (`blow-area.ts`): `foe` and every other enemy inside take it whole. Anyone else's
 * keeps its weapon's old strike.
 */
export function strike(this: CombatTown, p: Person, foe: Monster, from: Point = p.position, opener?: OpenerBlow): void {
  if (foe.health <= 0) return;
  const stats = sproutStats(p), visual = combatItem(p)?.visual;
  const critChance = stats ? (visual === 'axe' ? sproutCombatRules.axeCritChance : 0)
    : combatRules.critChance * (p.calling === Calling.Ranger ? 2 : 1) + (boon(this, Boon.Ember) ? boonRules.emberCrit : 0);
  const crit = critChance > 0 && this.roll() < critChance;
  // A mage's or an archer's variety sets how hard it strikes (`kind-varieties.ts`).
  const whole = f(this.blowStrength(p) * (crit ? (stats ? sproutCombatRules.axeCritDamage : combatRules.critDamage) : 1) * varietyPower(this, p)),
    power = f(whole * blowTempo());
  const variety = varietyOf(this, p);
  const area = !areaBlows(p) ? null : opener?.round
    ? { shape: 'round' as const, kind: StrikeKind.Crush, reach: opener.round, half: 0, most: opener.most, spread: 1 }
    : blowArea(this, p);
  const base = area ? null : strikeOf(visual);
  // Every other enemy struck, with the share of the blow it takes and where its stroke comes from.
  const others: { beast: Monster; share: number; kind: StrikeKind }[] = [];
  // A leaping strike's smash (`leap-opener.ts`) crushes round where it lands: those beside its mark take its splash.
  if (area) for (const m of areaTargets(this, area, from, foe)) others.push({ beast: m, share: opener?.splash ?? 1, kind: area.kind });
  else if (base!.most > 1) for (const m of nearbyStrikeTargets(this, from, foe, base!)) others.push({ beast: m, share: base!.share, kind: base!.kind });
  // Forked bolts leap on from the burst to enemies outside it, and a lightning mage's strike leaps on beside them.
  const leaps = visual !== 'staff' ? 0 : (stats?.chain ? chainStrike.most - 1 : 0) + (variety === 'lightning' ? byTier(varietyRules.lightning.leaps, sproutTier(p)) : 0),
    leapShare = variety === 'lightning' ? varietyRules.lightning.share : chainStrike.share;
  if (leaps > 0)
    for (const m of chainTargets(this, foe, area?.reach ?? base!.reach, leaps)) others.push({ beast: m, share: leapShare, kind: StrikeKind.Chain });
  const kind = area?.kind ?? base!.kind,
    stagger = opener ? opener.reel : area ? (area.shape === 'round' ? strikeOf('mace').stagger : 0) : base!.stagger;
  const ranged = visual === 'bow' || visual === 'staff';
  // An ice mage's bolt chills what it strikes; with Frost bolts deeper, and the other mages' bolts lightly (`masteries.ts`).
  // An ice mage's icicle chills deeper by its tier and deeper again on one already chilled.
  const frostBolts = visual === 'staff' && mastered(this, p, 'mage'), tier = sproutTier(p), ice = varietyRules.ice,
    chillBy = visual !== 'staff' ? null
      : variety === 'ice' ? (frostBolts ? { ...ice.mastered, deepen: ice.deepen, floor: Math.min(ice.mastered.chill, byTier(ice.floor, tier)) }
        : { chill: byTier(ice.chill, tier), chillSeconds: byTier(ice.chillSeconds, tier), deepen: ice.deepen, floor: byTier(ice.floor, tier) })
      : frostBolts ? (variety ? ice.light : { chill: masteryRules.chill, chillSeconds: masteryRules.chillSeconds }) : null,
    frost = chillBy !== null,
    chillIt = (m: Monster) => chill(this, m, chillBy!.chill, chillBy!.chillSeconds, 'deepen' in chillBy! ? chillBy.deepen : 0, 'floor' in chillBy! ? chillBy.floor : chillBy!.chill),
    // A fire mage's fireball sets what it takes burning (`mage-spells.ts`).
    burnRate = visual === 'staff' && variety === 'fire' ? f(whole * varietyRules.fire.burn) : 0;
  // A melee blow hurts by how near each body is to its hit point (`sweet-spot.ts`).
  const spotKind: SpotKind | null = !area ? null : opener?.round ? 'leap' : isOdin(p) ? 'odin'
      : area.shape === 'arc' ? (visual === 'sword' || visual === 'axe' ? visual : 'short')
      : area.shape === 'line' ? 'spear' : area.shape === 'round' ? 'mace' : null,
    spot = spotKind ? sweetSpotRules[spotKind] : null,
    point = spot ? hitPoint(spot, area!, from, foe.position) : null,
    landed = (m: Monster) => (spot ? landing(spot, point!, m) : -1),
    // A leap's mark is struck clean at the landing, then by the smash's own factor.
    firstQ = opener ? 1 : landed(foe),
    blow = this.blowAgainst(foe, f((spot ? f(power * tallyLanding(spotKind!, firstQ)) : power) * (opener?.power ?? 1)));
  const impact = { ...foe.position };
  p.swingAt = this.time;
  this.hurtCreature(foe, blow, p);
  if (!stats && stagger > 0 && foe.health > 0) foe.ready = Math.max(foe.ready, this.time) + stagger;
  let hopFrom = impact;
  for (const { beast: other, share: part, kind: how } of others) {
    const chained = how === StrikeKind.Chain,
      at = { ...other.position },
      q = chained ? -1 : landed(other),
      share = this.blowAgainst(other, f(power * part * (q >= 0 ? tallyLanding(spotKind!, q) : 1)));
    this.hurtCreature(other, share, p);
    if (!other.raider) other.angry = true;
    if (stats && stagger > 0) reel(this, other, from, stagger, p, !opener);
    if (frost) chillIt(other);
    if (burnRate > 0) setBurning(this, other, f(burnRate * part), varietyRules.fire.burnSeconds, p);
    this.blows.push({
      serial: this.nextBlow++,
      from: { ...(chained ? hopFrom : from) },
      to: at,
      creature: other.id,
      damage: lround(f(share * 10)),
      onPerson: false,
      ranged,
      at: this.time,
      person: p.id,
      attacker: p.id,
      strike: how,
      primary: false,
      ...(q >= 0 ? { land: landOf(q) } : {}),
    });
    if (chained) hopFrom = at;
  }
  if (foe.animal !== null && (!foe.angry || foe.health <= 0))
    this.animalCalls.push({
      serial: this.nextAnimalCall++,
      kind: foe.animal,
      position: { ...foe.position },
      at: this.time,
    });
  if (foe.animal !== null && !foe.angry) foe.ready = this.time + 0.15;
  if (!foe.raider) foe.angry = true;
  if (foe.animal !== null) foe.provokedBy = p.id;
  if (stats && stagger > 0) reel(this, foe, from, stagger, p, !opener);
  if (frost) chillIt(foe);
  if (burnRate > 0) setBurning(this, foe, burnRate, varietyRules.fire.burnSeconds, p);
  this.blows.push({
    serial: this.nextBlow++,
    from: { ...from },
    to: impact,
    creature: foe.id,
    damage: lround(f(blow * 10)),
    onPerson: false,
    ranged,
    at: this.time,
    person: p.id,
    attacker: p.id,
    strike: kind,
    primary: true,
    ...(crit ? { crit: true } : {}),
    ...(opener ? { heavy: true } : {}),
    ...(firstQ >= 0 ? { land: landOf(firstQ) } : {}),
    ...(area && area.spread !== 1 ? { spread: area.spread } : {}),
  });
  if (crit) this.emit(CombatCue.Crit, impact, { person: p.id, creature: foe.id, amount: lround(f(blow * 10)) });
  // Odin's chain lightning leaps on from his own blow (`odin-skills.ts`, an experiment).
  if (isOdin(p)) chainFromBlow(this, p, foe, others.map((o) => o.beast));
}
/** A tree child's club: what it strikes and survives reels, its next bite put off, and is knocked back. */
function reel(town: CombatTown, m: Monster, from: Point, stagger: number, by: Person, knock = true): void {
  if (m.health <= 0) return;
  // A mastered maul warrior's blow keeps it reeling longer and knocks it farther (`masteries.ts`).
  const crush = mastered(town, by, 'maul');
  m.ready = Math.max(m.ready, town.time + stagger * (crush ? masteryRules.stun : 1));
  // A leaping strike's smash only stuns: a knock-back would carry its foes out of the others' reach.
  if (m.rank === MonsterRank.Den || !knock) return;
  const heavy = m.rank === MonsterRank.Guardian || m.rank === MonsterRank.Brute;
  pushAway(town, m, from, sproutCombatRules.clubPush * (heavy ? 0.5 : 1) * (crush ? masteryRules.push : 1));
}
/** Range to a visible enemy that can be struck from here. */
function rangeToFoe(town: CombatTown, p: Person, m: Monster, reach: number): number {
  if (m.health <= 0 || m.pen >= 0) return Infinity;
  if (m.animal !== null && !(m.angry && animalSpec(m.animal).defends)) return Infinity;
  const gap = distance(m.position, p.position);
  return gap <= reach && town.world.revealed(m.position) ? gap : Infinity;
}
function fightInReach(town: CombatTown, p: Person, reach: number): boolean {
  let foe: Monster | null = null, nearest = Infinity;
  for (const m of creaturesNear(town, p.position, reach, true)) {
    const gap = rangeToFoe(town, p, m, reach);
    if (gap <= reach && (gap < nearest || (m.id === p.foe && gap <= nearest + 0.3))) {
      foe = m;
      nearest = gap;
    }
  }
  if (!foe) return false;
  p.path = [];
  p.foe = foe.id;
  p.activity = Activity.Fighting;
  if (town.time >= p.ready) beginSwing(town, p, { foe: aimAt(town, p, foe, reach) }, shoots(p));
  return true;
}
/** True while a foe stands within `p`'s weapon's reach where it stands: Odin's own work gives way to it. */
export function foeInReach(town: CombatTown, p: Person): boolean {
  const reach = reachOf(p);
  for (const m of creaturesNear(town, p.position, reach, true)) if (rangeToFoe(town, p, m, reach) <= reach) return true;
  return false;
}
/** A creature a resident may turn on by themselves. */
const threat = (m: Monster): boolean =>
  m.health > 0 && (m.animal === null || (m.angry && animalSpec(m.animal).defends));
// Threats interrupt an order without replacing its task/site. When combat ends,
// the original move, resource or construction transaction resumes.
export function fight(this: CombatTown, p: Person, dt: number): void {
  if (
    p.faction !== this.controlFaction || p.health <= 0 ||
    p.activity === Activity.Leaving || p.crossingDoorway()
  ) return;
  if (p.ordered && !p.aggressive && p.task === Activity.Moving) {
    // Called by Odin's rally, an archer comes without stopping to shoot.
    if (p.task === Activity.Moving && !p.inside && shoots(p) && !this.band.called.includes(p.id) && (p.moving() || p.activity === Activity.Fighting)) {
      const reach = reachOf(p);
      // A fresh Move during combat breaks contact with the current opponent before the next engagement.
      const leaving = p.activity === Activity.Moving && p.foe >= 0 ? this.creatureTarget(p.foe) : null;
      if (leaving && rangeToFoe(this, p, leaving, reach) <= reach) return;
      if (fightInReach(this, p, reach)) return;
    }
    p.foe = -1;
    if (p.activity === Activity.Fighting) this.resumeOrder(p);
    return;
  }
  // Odin goes after a foe only when the player sends him at it (Act); else he strikes what comes within his reach where
  // he stands, and takes no step for it (the user: "Make Odin not move on his own").
  if (isOdin(p) && !(p.ordered && p.task === Activity.Fighting)) {
    if (fightInReach(this, p, reachOf(p))) return;
    p.foe = -1;
    if (p.activity === Activity.Fighting) p.activity = Activity.Idle;
    return;
  }
  if (p.holding) {
    p.path = [];
    if (!fightInReach(this, p, reachOf(p))) {
      p.foe = -1;
      if (p.activity === Activity.Fighting) p.activity = Activity.Holding;
    }
    return;
  }
  // A member of a posted line still on its way to its place keeps to the line: it strikes only what is within its reach.
  if (this.band.posted && this.band.has(p.id)) {
    if (!fightInReach(this, p, reachOf(p))) {
      p.foe = -1;
      if (p.activity === Activity.Fighting) p.activity = Activity.Idle;
    }
    return;
  }
  // With the Disengage card an archer or a mage pressed in melee runs off a way first (`ranged-disengage.ts`).
  if (isSprout(p) && disengage(this, p, dt)) return;
  // A foe is noticed only within reach (`fight-reach.ts`).
  const notice = personNoticeMost(p);
  // Only who stands near is asked: the one already being fought, else the nearest threat.
  // A tree child at the base goes after nothing beyond the green round its home (`home-leash.ts`), but strikes back at
  // what it can reach from where it stands, and at one that strikes it wherever that one stands.
  const roam = reachFor(this as unknown as TownState, p);
  // A worker at the base takes up only the monster that struck it, lately (`worker-strikes.ts`).
  // With the rounds on, a worker that has no place takes up none at all (`night-roles.ts`).
  // With Workers fight back such a worker also strikes a foe that comes close to it (`worker-self-defence.ts`).
  const self = defendsItself(this as unknown as TownState, p) && (shunsFights(this as unknown as TownState, p) || (baseWorker(this as unknown as TownState, p) && !guards(this as unknown as TownState, p)));
  const striker = self ? strikerOf(this as unknown as TownState, p) : shunsFights(this as unknown as TownState, p) ? -2 : baseWorker(this as unknown as TownState, p) && !guards(this as unknown as TownState, p) ? strikerOf(this as unknown as TownState, p) : null;
  const close = (_m: Monster, gap: number, engaged = false): boolean =>
    self && gap <= workerFightRules.close + (engaged ? workerFightRules.keep : 0);
  // A placed unit still on its way to its place takes up only what lies ahead of it (`wayTo`), and none while its guard
  // has called it back (`comingBack`).
  const way = isSprout(p) ? wayTo(this as unknown as TownState, p) : null,
    back = isSprout(p) && comingBack(this as unknown as TownState, p);
  const threatens = (m: Monster, gap: number, engaged = false): boolean =>
    !back && (striker === null || m.id === striker || close(m, gap, engaged)) &&
    (!way || engaged || gap <= reachOf(p) + noticeRules.margin || ahead(p.position, way, m.position)) &&
    gap <= personNotice(p, m, engaged) && (m.raider || m.angry || gap < 2.5) && this.world.revealed(m.position) &&
    (!roam || roam(m.position) || gap <= reachOf(p) + noticeRules.margin || strikingAt(m) === p);
  const dungeon = targetedDungeon(p);
  if (dungeon >= 0) {
    // A follower who went for the stones of itself leaves them for any foe it recognises.
    const foe = this.band.stones.has(p.id) && creaturesNear(this, p.position, notice, true).some((m) => threat(m) && threatens(m, distance(m.position, p.position)));
    if (!foe) return attackDungeon(this, p, dungeon, dt);
    this.band.stones.delete(p.id);
    p.ordered = p.aggressive = false;
    p.task = Activity.Idle;
    p.taskSite = -1;
    p.path = [];
  }
  const fought = creatureById(this, p.foe),
    engaged = fought && threat(fought) && threatens(fought, distance(fought.position, p.position), true) ? fought : null;
  let nearest: Monster | null = null, nearestGap = Infinity, nearestSquare = Infinity;
  // A tree child with a blade takes the nearest foe that is not already crowded: each fighter on a foe makes it
  // look farther (`crowdedBy`), never nearer, so the search still stops at the nearest blocks.
  const spreads = isSprout(p) && !shoots(p);
  if (!engaged)
    creaturesOutward(this, p.position, notice, (m) => {
      if (!threat(m)) return;
      const dx = m.position.x - p.position.x, dy = m.position.y - p.position.y, square = dx * dx + dy * dy;
      // The root is taken only for a creature that may be the nearest.
      if (square > nearestSquare * 1.00001) return;
      const gap = distance(m.position, p.position);
      if (!threatens(m, gap)) return;
      const seen = spreads && m.animal === null ? gap + crowdedBy(m, p) : gap;
      if (seen > nearestGap || (seen === nearestGap && m.id > nearest!.id)) return;
      nearest = m;
      nearestGap = seen;
      nearestSquare = seen * seen;
    }, () => nearestGap);
  // A target the player picked is fought before whatever happens to stand closer.
  const picked = p.ordered && p.task === Activity.Fighting && p.attackPerson < 0 ? this.creatureTarget(p.taskSite) : null,
    chosen = picked && (!roam || roam(picked.position)) && (striker === null || picked.id === striker) ? picked : null;
  let foe: Monster | null = (chosen && chosen.health > 0 ? chosen : null) ?? engaged ?? nearest;
  let person: Person | null = null;
  if (foe && p.hunting && foe.id !== p.foe) p.hunting = false;
  if (!foe && p.ordered && p.task === Activity.Fighting) {
    if (p.attackPerson >= 0) person = this.person(p.attackPerson);
    else foe = chosen ? this.creatureTarget(p.taskSite) : null;
  }
  if (!foe && !person && p.hunting) foe = this.creatureTarget(p.foe);
  if (foe && roam && !roam(foe.position) && foe.id !== striker && strikingAt(foe) !== p) foe = null;
  if (foe && striker !== null && foe.id !== striker && !close(foe, distance(foe.position, p.position), foe.id === p.foe)) foe = null;
  if (foe && foe.health <= 0) foe = null;
  if (person && (person.health <= 0 || person.id === p.id || person.activity === Activity.Leaving)) person = null;
  if (!foe && !person) {
    p.foe = -1;
    if (p.activity === Activity.Fighting || p.task === Activity.Fighting) {
      p.path = []; p.activity = Activity.Idle; p.until = this.time;
      // Combat borrows the movement path, including an automatic builder's
      // approach. Restore that transaction now: its approach marker otherwise
      // makes the scheduler wait forever for a path that combat discarded.
      // A dead explicit target completes immediately, without walking to its
      // obsolete click position. resumeOrder applies the normal return-to-Auto.
      if (p.task === Activity.Fighting) p.approachingOrder = false;
      this.resumeOrder(p);
    }
    return;
  }
  // Explicit Stop holds position, but does not make a resident ignore an attacker.
  const target = foe ?? person!, at = target.position, gap = distance(at,p.position);
  p.foe = foe?.id ?? -1;
  p.activity = Activity.Fighting;
  if (p.inside) {
    this.walkTo(p, at);
    return;
  }
  const reach = reachOf(p);
  // A tree child takes its own place round the foe (`fighter-ring.ts`): blades at its body, bows and staves at range.
  if (foe && isSprout(p) && foe.animal === null) {
    const stand = standToFight(this, p, foe, reach, shoots(p), dt, !chosen, (m) => threat(m) && threatens(m, distance(m.position, p.position)));
    if (stand) {
      if (stand.strikes && this.time >= p.ready && distance(stand.foe.position, p.position) <= reach) beginSwing(this, p, { foe: aimAt(this, p, stand.foe, reach) }, shoots(p));
      return;
    }
  }
  if (gap > reach) {
    if (!p.path.length || distance(p.path[p.path.length-1],at) > Math.min(reach * 0.6, 0.7)) {
      if (!this.walkTo(p, at)) { p.foe = -1; p.activity = Activity.Idle; p.until = this.time + .5; return; }
    }
    this.walk(p, dt);
    if (!this.world.revealedWithin(p.position, f(3.5))) this.reveal(p.position.x,p.position.y,f(7.5));
    return;
  }
  p.path = [];
  spreadFighter(this,p,target,reach,dt);
  if (this.time < p.ready) return;
  if (foe) beginSwing(this, p, { foe: aimAt(this, p, foe, reach) }, shoots(p));
  else {
    this.engage(p);
    const damage = f(this.blowStrength(p) * .1 * damageTakenMultiplier(person!) / person!.vitalityMultiplier());
    person!.health = f(person!.health - damage);
    p.ready = this.time + swingInterval(p, this);
    p.swingAt = this.time;
    this.blows.push({serial:this.nextBlow++,from:{...p.position},to:{...person!.position},damage:lround(damage*100),onPerson:true,ranged:shoots(p),at:this.time,person:person!.id,attacker:p.id,strike:StrikeKind.Single,primary:true});
    this.hurtGuest(person!,person!.health <= 0);
    if (person!.health <= 0) this.strikeDown(person!, 'Killed by ' + p.name, person!.name + ' was killed');
  }
}
/** A tool's monster, set down at `at`: one of the kind the land beyond sends (`beyond`), at the day's level. */
export function releaseMonster(this: CombatTown, at: Point): void {
  const site: Dungeon | undefined = this.world.dungeons()[beyond];
  const beast = new Monster(this.nextMonster++, beyond, this.grid.nearestWalkable(at));
  beast.level = siegeMonsterLevel(this.days, distance(beast.position, this.world.camp()));
  beast.health = f(breedOf(site?.kind ?? DungeonKind.Ruin).health * (1 + 0.18 * (beast.level - 1)));
  beast.strength = f(1 + 0.08 * (beast.level - 1));
  beast.home = { ...beast.position };
  rankMonster(beast, MonsterRank.Grunt);
  this.beasts.push(beast);
}
export function hurtGuest(this: CombatTown, p: Person, killed: boolean): void {
  if (p.role !== Role.Guest || isOdin(p)) return;
  this.changeRenown(this.settlementOf(p), killed ? -8 : f(-0.4));
  if (killed) this.notify('A guest was killed');
}
export function wreck(this: CombatTown, beast: Monster, dt: number): void {
  const breed = lairBreed(this.world, beast);
  if (this.time < beast.ready) return;
  const target = beast.raider ? this.building(beast.prey) : null;
  // The building it came for is tried first, then whatever else it stands against.
  for (let i = target ? -1 : 0; i < this.placed.length; ++i) {
    const item = i < 0 ? target! : this.placed[i];
    if (i >= 0 && item === target) continue;
    // The first test of `withinWallReach` (`Footprint.contains`), to the same bit, before a footprint is made for it.
    const bound = f(2 * f(f(structureSpec(item.kind).size / 2) + contactReach));
    if (Math.abs(f(beast.position.x - item.center.x)) > bound || Math.abs(f(beast.position.y - item.center.y)) > bound) continue;
    const footprint = item.footprint();
    if (!withinWallReach(footprint, beast.position)) continue;
    if (beast.raider && !raidableBuilding(this, item)) continue;
    // A wall is torn down only where it stands across a raider's way (`wall-breach.ts`).
    if (item.kind === Structure.Wall) continue;
    strikeBuilding(this, beast, item, breed);
    return;
  }
}
/** A monster's blow on a building it stands against: the site loses progress, a standing building health. */
export function strikeBuilding(town: TownState & Pick<CombatTown, 'engage' | 'raze' | 'notify'>, beast: Monster, item: Building, breed = lairBreed(town.world, beast)): void {
    const footprint = item.footprint(), wall = footprint.closestPoint(beast.position);
    town.engage(item);
    const blow = f(breed.bite * beast.strength * 0.25 * (beast.raider ? siegeRaids.wallBite : 1) *
      (boon(town, Boon.Bulwark) ? boonRules.bulwarkBuildingDamage : 1) * (item.kind === Structure.Wall ? wallRules.frailty : item.kind === Structure.Campfire ? 0 : 1));
    beast.ready = town.time + breed.pause;
    beast.swingAt = town.time;
    beast.swingHeading = sub(wall, beast.position);
    town.blows.push({
      serial: town.nextBlow++,
      from: { ...beast.position },
      to: wall,
      damage: Math.max(1, lround(f(blow * 100))),
      onPerson: true,
      ranged: false,
      at: town.time,
      person: -1,
      strike: StrikeKind.Single,
      primary: true,
    });
    if (!item.built()) {
      item.progress = f(item.progress - blow);
      if (item.progress <= 0) {
        town.notify('Monsters wrecked the ' + structureSpec(item.kind).name + ' site');
        town.raze(item.id);
      }
      return;
    }
    item.health = f(item.health - blow);
    if (item.health <= 0) {
      // A tile of wall torn down is seen where it falls; a long wall would fill the feed.
      if (item.kind !== Structure.Wall) town.notify('Monsters destroyed the ' + structureSpec(item.kind).name);
      town.raze(item.id);
    }
}
