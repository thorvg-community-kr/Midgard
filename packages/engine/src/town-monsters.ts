import { attackDungeon, dungeonAttackProblem, dungeonLevelsPerTier, targetedDungeon } from './dungeon-siege';
import { belongsToFaction, canControl, sameFaction } from './faction';
import { sealProgress } from './gate-seals';
// Native town_monsters.cpp combat, raids, expeditions and damage. Native RNG order is retained.
import { TownState } from './town-state';
import { Person, Monster, Expedition, Race, Role, Calling, Activity, adventurer, experienceForLevel } from './person';
import { Building, Check } from './town-models';
import { Structure, Resources, isSeat, structureSpec, describe } from './building-catalog';
import { Dungeon, DungeonKind, impassable } from './world-types';
import { WorldMap } from './world-map';
import { Point, point, add, sub, scale, normalized, rotated, distance } from './geometry';
import { f32 as f, lround } from './numeric';
import { CampEconomy } from './camp-economy';
import { animalSpec, huntsWildlife } from './wildlife';
import { withinWallReach } from './monster-engagement';
import { spreadFighter } from './person-navigation';
import { planRaiderApproach } from './monster-navigation';
import {
  besieged, campTier, dungeonThreat, packShape, raidKind, raidMight, raidMonsterLevel, raidMuster, raidRoom, raidSeason, raidShape,
  RaidKind, siegeLevel, siegeMonsterLevel, siegeRaids, waveMight,
} from './raid-progression';
import { canFall, gateActive, gateCenter, inRaidedVillage, raidSeat, raidSources, updateGateOpenings } from './gate-progression';
import { attackDamage, attackReach, armorProtection, combatItem, equippedItem, raisedShield } from './equipment';
import { songOf, wardOf } from './calling-auras';
import { CombatCue, MonsterRank, combatRules } from './combat-events';
import { Boon, boon, boonRules } from './gate-boons';
import { inArea } from './realm-layout';
import { FirstSlam } from './expedition-record';
import { hardenRaider, raidRewardHealth, rankMonster, rankPause, rankRules, rankWorth, skillEffects, slowedBy } from './monster-ranks';
import { StrikeKind, strikeOf } from './skill-catalog';
import { isOdin, odinOf } from './odin-identity';
import { odinLearnsFrom, treeGivesNotice } from './sprouts';
import { sproutsPerTree } from './sprouts';
import { creatureById, creaturesNear, creaturesOutward, peopleNear, raidAfoot } from './nearby-units';
import { placeName } from './thought-names';
import { callPause, callStrength } from './odin-skills';
import { isSprout } from './sprouts';
/** The mage tower's ward rite: monster blows near the resident's own seat. */
const wardRite = { factor: 0.7, reach: 2 * TownState.campReach };
export interface CombatTown extends TownState {
  strikeDown(p: Person, cause: string, notice?: string): void;
  blowStrength(p: Person): number;
  hurtCreature(foe: Monster, damage: number, by: Person | null): boolean;
  blowAgainst(foe: Monster, damage: number): number;
  rallied(p: Person): boolean;
  walk(p: Person, dt: number): void;
  reveal(x: number, y: number, radius: number): void;
  walkTo(p: Person, at: Point): boolean;
  staffed(kind: Structure): boolean;
  camp(id?: number): Building | null;
  power(p: Person): number;
  settlementOf(p: Person | Building): number;
  settlementAt(at: Point): number;
  credit(gain: Resources, village: number): void;
  store(gain: Resources, village: number): void;
  rewardExperience(p: Person, points: number): void;
  creatureTarget(id: number): Monster | null;
  strike(p: Person, foe: Monster): void;
  hurtGuest(p: Person, killed: boolean): void;
  raiding(): boolean;
  arrive(p: Person): void;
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
export const lairOf = gateCenter;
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
/** A raid is on. Besieged, raiders are always somewhere on the way: it is on while one of them is near a seat. */
export function raiding(this: TownState): boolean {
  return raidAfoot(this);
}
/** What a raid weighs itself against: the residents at home, their arms and levels, watchtowers and walls. */
export function settlementMight(town: CombatTown): number {
  let might = 0;
  for (const p of town.folk)
    if (
      p.role === Role.Resident && p.faction === town.controlFaction && p.health > 0 && p.downedAt < 0 &&
      p.activity !== Activity.Expedition && p.activity !== Activity.Leaving && !(town.realmGate >= 0 && inArea(town.realmArea, p.position))
    )
      might += raidMuster.perBlow * f(town.power(p)) * p.vitalityMultiplier();
  for (const b of town.placed) {
    if (!b.built() || b.faction !== town.controlFaction) continue;
    if (b.kind === Structure.Watchtower) might += raidMuster.perTower;
    if (isSeat(b.kind)) might += raidMuster.perTier * campTier(b.kind);
  }
  return might;
}
interface RaidSource {
  index: number;
  site: Dungeon;
  seat: Building;
  routes: Map<number, Point[]>;
}
interface RaiderMake {
  rank: MonsterRank;
  level: number;
  /** Health and bite against the breed's base, a leader's share of each, and whether the rank scales them further. */
  health: number;
  strength: number;
  leaderHealth: number;
  leaderStrength: number;
  scale: boolean;
}
/** One raider at the mouth of its place, the `place`-th to come out, already on its way to the seat. */
function sendRaider(town: CombatTown, source: RaidSource, place: number, make: RaiderMake): Monster {
  const entrance = town.grid.nearestWalkable(monsterEntrance(source.site)),
    // Fill the mouth from the centre out. A blocked side stays tucked inside the entrance.
    slot = add(entrance, rotated(point(0.48 * Math.sqrt(place), 0), place * 2.39996)),
    at = town.grid.walkable(slot) && town.grid.clear(entrance, slot, Infinity, true) ? slot : entrance,
    beast = new Monster(town.nextMonster++, source.index, at);
  beast.raider = true;
  beast.home = { ...beast.position };
  beast.prey = source.seat.id;
  beast.level = make.level;
  beast.health = f(breedOf(source.site.kind).health * 0.24 * make.health * make.leaderHealth);
  beast.strength = f(0.25 * make.strength * make.leaderStrength);
  rankMonster(beast, make.rank, make.scale);
  // Opening scouts share a small base, even when the first raid was delayed until a later week.
  if (make.level === 1) beast.vigor = beast.health = Math.min(1, beast.health);
  if (make.rank === MonsterRank.Swarmer) beast.strength = f(beast.strength * raidMuster.swarmBite);
  hardenRaider(beast);
  town.beasts.push(beast);
  planRaiderApproach(town, beast, source.routes);
  return beast;
}
function raidSource(town: CombatTown, index: number): RaidSource[] {
  const seat = raidSeat(town, index);
  return seat ? [{ index, site: town.world.dungeons()[index], seat, routes: new Map<number, Point[]>() }] : [];
}
/** A small pack sets out from one open place, by day or by night, with no warning: it is seen coming. */
export function sendPack(this: CombatTown, gate: number): number {
  const [source] = gateActive(this, gate) ? raidSource(this, gate) : [];
  if (!source) return 0;
  const level = siegeLevel(sealProgress(this).sealed),
    pressure = dungeonThreat(this.days, lairOf(source.site), this.placed, level),
    shape = packShape(this.days - siegeRaids.graceDays, settlementMight(this), raidSeason(this.days)),
    count = Math.min(shape.swarm + shape.brutes, raidRoom(this));
  for (let i = 0; i < count; ++i) {
    const rank = i < shape.brutes ? MonsterRank.Brute : MonsterRank.Swarmer;
    sendRaider(this, source, i, { rank, level, health: pressure.health, strength: pressure.damage, leaderHealth: 1, leaderStrength: 1, scale: true });
  }
  return count;
}
export function summonRaid(this: CombatTown, kind = raidKind(this.world.seed(), this.days), warned?: readonly number[]): void {
  if (!warned) updateGateOpenings(this);
  const sources = (warned ?? raidSources(this, kind)).filter(gate => gateActive(this, gate)).flatMap(index => raidSource(this, index));
  if (!sources.length) return;
  if (kind === RaidKind.Pincer && sources.length < 2) kind = RaidKind.Pack;
  const siege = besieged(this),
    purified = sealProgress(this).sealed,
    level = siege ? siegeLevel(purified) : raidMonsterLevel(this.days, this.raidCount),
    pressure = dungeonThreat(this.days, lairOf(sources[0].site), this.placed, level),
    open = siege ? this.world.dungeons().reduce((count, _, gate) => count + Number(gateActive(this, gate)), 0) : 0,
    might = siege
      ? waveMight(settlementMight(this), this.days - siegeRaids.graceDays, open, this.raidCount, raidSeason(this.days))
      : raidMight(settlementMight(this), this.raidCount ? pressure.week : 0),
    shape = raidShape(kind, might, siege ? siegeRaids.hordeSwell : undefined),
    // Leaders first, then the few brutes, then the swarm: a full settlement loses swarmers first.
    ranks = [
      ...Array<MonsterRank>(shape.count).fill(kind === RaidKind.Brutes ? MonsterRank.Brute : MonsterRank.Grunt),
      ...Array<MonsterRank>(shape.brutes).fill(MonsterRank.Brute),
      ...Array<MonsterRank>(shape.swarm).fill(MonsterRank.Swarmer),
    ].slice(0, raidRoom(this));
  if (!ranks.length) return;
  const wave: number[] = [];
  ranks.forEach((rank, i) => {
    const leader = i < shape.count;
    // The shape already makes leading brutes tough; the rank gives them their gait and look.
    wave.push(sendRaider(this, sources[i % sources.length], Math.floor(i / sources.length), {
      rank, level, scale: !leader, health: pressure.health, strength: pressure.damage,
      leaderHealth: leader ? shape.health : 1, leaderStrength: leader ? shape.damage : 1,
    }).id);
  });
  ++this.raidCount;
  if (siege) nightWaves.set(this, new Set(wave));
  sources.slice(0, ranks.length).forEach((source, i) => {
    this.open[source.index] = 1;
    const amount = Math.ceil((ranks.length - i) / sources.length);
    this.emit(CombatCue.Wave, monsterEntrance(source.site), { gate: source.index, amount });
    this.notify(siege ? `The night’s wave sets out from ${placeName(this, source.index)}.`
      : `Raiders from ${source.site.name} march on Camp #${source.seat.id + 1}`);
  });
}
/** The members of the besieged game's night wave still to be beaten; not saved, so a wave met across a load ends quietly. */
const nightWaves = new WeakMap<TownState, Set<number>>();
/** True once, when the last of the night's wave has fallen. */
export function nightWaveBeaten(town: TownState): boolean {
  const wave = nightWaves.get(town);
  if (!wave) return false;
  for (const m of town.beasts) if (m.health > 0 && wave.has(m.id)) return false;
  nightWaves.delete(town);
  return true;
}
/** Some of tonight's wave are still afield. */
export function waveAfield(town: TownState): boolean {
  const wave = nightWaves.get(town);
  return !!wave && town.beasts.some((m) => m.health > 0 && wave.has(m.id));
}
/**
 * Whether the screen should cry "Raid!": in a game with residents while any raid is on; besieged, where packs are
 * always somewhere on the way, while the night's wave is afield or raiders are at the seat itself.
 */
export function raidAlarm(town: TownState): boolean {
  if (!besieged(town)) return town.beasts.some((m) => m.raider);
  if (waveAfield(town)) return true;
  const seats = town.placed.filter((b) => isSeat(b.kind) && b.faction === town.controlFaction && b.built());
  return town.beasts.some(
    (m) => m.raider && m.health > 0 && seats.some((seat) => distance(m.position, seat.center) <= siegeRaids.packAlarm),
  );
}
export function canSendExpedition(
  this: CombatTown,
  ids: number[],
  dungeon: number,
  _floor?: number,
): Check {
  const check = new Check();
  check.reason = dungeonAttackProblem(this, dungeon);
  if (!check.reason && !this.folk.some(p => ids.includes(p.id) && canControl(p, this.controlFaction)))
    check.reason = 'Select residents to send';
  check.ok = !check.reason;
  return check;
}
/** Older clients' gate order now fights the structure on the main map. */
export function sendExpedition(this: CombatTown, ids: number[], dungeon: number, _floor?: number): boolean {
  return this.orderAttackDungeon(ids, dungeon);
}
/** One monster blow against a resident, shared by the overworld and the worlds beyond. */
export function monsterBite(
  town: BiteTown,
  beast: Monster,
  prey: Person,
  breed: Breed,
  power = 1,
  slam = false,
  ranged = false,
): void {
  const slowed = slowedBy(town, beast);
  town.engage(prey);
  beast.ready = town.time + (breed.pause * rankPause(beast)) / slowed;
  beast.swingAt = town.time;
  beast.swingHeading = sub(prey.position, beast.position);
  const shield = slam ? null : raisedShield(prey);
  if (shield && town.roll() < shield.block) {
    town.blows.push({
      serial: town.nextBlow++,
      from: { ...beast.position },
      to: { ...prey.position },
      damage: 0,
      onPerson: true,
      ranged,
      at: town.time,
      person: prey.id,
      blocked: true,
      strike: StrikeKind.Single,
      primary: true,
    });
    town.emit(CombatCue.Block, prey.position, { person: prey.id, creature: beast.id });
    return;
  }
  const seat = prey.role === Role.Resident ? town.camp(town.settlementOf(prey)) : null,
    warded = town.time < town.wardUntil && !!seat && distance(seat.center, prey.position) <= wardRite.reach,
    challenged = prey.calling === Calling.Warrior && prey.abilityUntil > town.time,
    soak = slam ? 1 - armorProtection(prey) / 2 : 1 - armorProtection(prey),
    disheartened = (town.combatState.dirged.get(beast.id) ?? -1) > town.time,
    bite = f(
      breed.bite * beast.strength * power * soak * wardOf(town.folk, prey) *
        (warded ? wardRite.factor : 1) * (challenged ? 0.5 : 1) * (disheartened ? skillEffects.dirgeBite : 1),
    );
  prey.health = f(prey.health - f(bite / prey.vitalityMultiplier()));
  town.blows.push({
    serial: town.nextBlow++,
    from: { ...beast.position },
    to: { ...prey.position },
    damage: Math.max(1, lround(f(bite * 100))),
    onPerson: true,
    ranged,
    at: town.time,
    person: prey.id,
    strike: StrikeKind.Single,
    primary: true,
  });
  const alarm = beast.raider ? Math.min(1, beast.strength) : 1;
  prey.stress = Math.min(1, f(prey.stress + f(0.03 * alarm)));
  town.hurtGuest(prey, prey.health <= 0);
  if (prey.health <= 0) {
    const cause = beast.giant()
      ? 'Killed by a provoked giant'
      : beast.rank === MonsterRank.Guardian
        ? 'Killed by the guardian'
        : 'Killed by monsters';
    town.strikeDown(prey, cause, prey.name + ' was ' + cause.toLowerCase());
  }
}
export function monsterAt(this: TownState, p: Point, reach: number): number {
  let best: Monster | null = null;
  for (const group of [this.beasts, this.animals])
    for (const beast of group)
      if (
        !beast.insideLair &&
        beast.health > 0 &&
        distance(beast.position, p) <= reach &&
        (!best || distance(beast.position, p) < distance(best.position, p))
      )
        best = beast;
  return best?.id ?? -1;
}
export function rewardExperience(this: TownState, p: Person, points: number, includeDowned = false): void {
  if (boon(this, Boon.Lore)) points = Math.round(points * boonRules.loreExperience);
  const gave = sproutsPerTree(p.level);
  if (p.gainExperience(points, includeDowned) > 0) {
    this.notify(p.name + ' reached level ' + p.level + '!');
    this.emit(CombatCue.LevelUp, p.position, { person: p.id, amount: p.level });
    // Odin's level is what makes a tree give more.
    if (isOdin(p) && sproutsPerTree(p.level) > gave && !this.told.includes(residentsMark))
      this.notify(treeGivesNotice(sproutsPerTree(p.level)));
  }
}
/** The weapon and its wielder's attributes set the blow before songs, rally, Valor and crits. */
export function blowStrength(this: CombatTown, p: Person): number {
  return f(
    blowOf(p) * songOf(this.folk, p) * (this.rallied(p) ? 1.25 : 1) * callStrength(this, p) *
      (boon(this, Boon.Valor) ? boonRules.valorAttack : 1),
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
  foe.health = f(foe.health - damage);
  if (foe.health > 0) return false;
  if (!by) return true;
  this.combatState.slayers.set(foe.id, by.id);
  if (foe.animal !== null) return true;
  const weight = rankWorth(foe), remains = new Resources();
  // A swarm leaves scraps: one bone for every few small ones.
  remains.bones = foe.giant() ? 6 : weight >= 1 ? 2 : foe.id % 3 === 0 ? 1 : 0;
  if (foe.rank === MonsterRank.Brute || foe.giant()) remains.hides = 1;
  if (this.realmGate >= 0 && inArea(this.realmArea, foe.home)) this.realmLoot.add(remains);
  else if (!remains.empty()) this.store(remains, this.settlementOf(by));
  const ordinary = foe.raider && foe.vigor > 0 ? Math.max(1, Math.round(raidRewardHealth(foe) * 1.33)) :
    lround(f(breedOf(this.world.dungeons()[foe.lair].kind).health * weight));
  // Nightly raids keep training the army between dungeon tiers. Opening scouts always teach the base amount.
  const lesson = foe.raider && foe.level > 1 ? foe.level + sealProgress(this).sealed * dungeonLevelsPerTier : foe.level;
  // The tree-born have no levels: what one of them kills near Odin teaches Odin, and nobody else is asked.
  if (by.race === Race.TreeBorn) {
    const odin = odinOf(this);
    if (odin && odinLearnsFrom(odin, by, foe.position)) {
      const level = Math.min(lesson, odin.level + dungeonLevelsPerTier, Person.maximumLevel - 1);
      this.rewardExperience(odin, level > 1 ? Math.max(ordinary, Math.round(experienceForLevel(level) * weight / 40)) : ordinary);
    }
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
    this.rewardExperience(ally, points);
  }
  return true;
}
/** Counts a dead creature once, for the killer, the chronicle and the presentation. */
export function tallyKill(this: TownState, foe: Monster): void {
  const by = this.combatState.slayers.get(foe.id) ?? -1,
    killer = by >= 0 ? this.person(by) : null;
  this.combatState.forgetCreature(foe.id);
  if (killer) ++killer.kills;
  if (foe.animal === null) ++this.chronicle.monstersSlain;
  if (foe.rank === MonsterRank.Guardian && foe.brood === foe.id) ++this.chronicle.guardiansSlain;
  this.emit(CombatCue.Kill, foe.position, { person: killer?.id ?? -1, creature: foe.id });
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
const residentsMark = 'odin-first-people';
/** Enemies caught by a staff bolt around its target, nearest first. */
function splashTargets(town: CombatTown, foe: Monster, spec: ReturnType<typeof strikeOf>): Monster[] {
  const out: { beast: Monster; gap: number }[] = [];
  for (const m of creaturesNear(town, foe.position, spec.reach)) {
    if (m === foe || m.animal !== null || m.health <= 0 || m.insideLair || (m.giant() && !m.angry)) continue;
    const gap = distance(m.position, foe.position);
    if (gap > spec.reach) continue;
    out.push({ beast: m, gap });
  }
  return out
    .sort((a, b) => a.gap - b.gap || a.beast.id - b.beast.id)
    .slice(0, spec.most - 1)
    .map((entry) => entry.beast);
}
/** Resolve the blow once fight or Hold has established contact with its target. */
export function strike(this: CombatTown, p: Person, foe: Monster): void {
  if (foe.health <= 0 || foe.insideLair) return;
  const critChance =
      combatRules.critChance * (p.calling === Calling.Ranger ? 2 : 1) + (boon(this, Boon.Ember) ? boonRules.emberCrit : 0),
    // A tree child has one plain blow: it never crits.
    crit = !isSprout(p) && this.roll() < critChance,
    blow = this.blowAgainst(foe, f(this.blowStrength(p) * (crit ? combatRules.critDamage : 1))),
    spec = strikeOf(combatItem(p)?.visual),
    ranged = shoots(p),
    others = spec.most > 1 ? splashTargets(this, foe, spec) : [];
  p.swingAt = this.time;
  this.hurtCreature(foe, blow, p);
  if (spec.stagger > 0 && foe.health > 0) foe.ready = Math.max(foe.ready, this.time) + spec.stagger;
  for (const other of others) {
    const share = this.blowAgainst(other, f(this.blowStrength(p) * (crit ? combatRules.critDamage : 1) * spec.share));
    this.hurtCreature(other, share, p);
    if (!other.raider) other.angry = true;
    if (other.giant()) other.provokedBy = p.id;
    this.blows.push({
      serial: this.nextBlow++,
      from: { ...p.position },
      to: { ...other.position },
      creature: other.id,
      damage: lround(f(share * 10)),
      onPerson: false,
      ranged,
      at: this.time,
      person: p.id,
      attacker: p.id,
      strike: spec.kind,
      primary: false,
    });
  }
  if (foe.animal !== null && (!foe.angry || foe.health <= 0))
    this.animalCalls.push({
      serial: this.nextAnimalCall++,
      kind: foe.animal,
      position: { ...foe.position },
      at: this.time,
    });
  if ((foe.giant() || foe.animal !== null) && !foe.angry) foe.ready = this.time + 0.15;
  if (!foe.raider) foe.angry = true;
  if (foe.giant() || foe.animal !== null) foe.provokedBy = p.id;
  p.ready = this.time + callPause(this, p);
  this.blows.push({
    serial: this.nextBlow++,
    from: { ...p.position },
    to: { ...foe.position },
    creature: foe.id,
    damage: lround(f(blow * 10)),
    onPerson: false,
    ranged,
    at: this.time,
    person: p.id,
    attacker: p.id,
    strike: spec.kind,
    primary: true,
    ...(crit ? { crit: true } : {}),
  });
  if (crit) this.emit(CombatCue.Crit, foe.position, { person: p.id, creature: foe.id, amount: lround(f(blow * 10)) });
}
/** Range to a visible enemy that can be struck from here. */
function rangeToFoe(town: CombatTown, p: Person, m: Monster, reach: number): number {
  if (m.health <= 0 || m.insideLair || m.pen >= 0 || (m.giant() && !m.angry)) return Infinity;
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
  if (town.time >= p.ready) town.strike(p, foe);
  return true;
}
/** A creature a resident may turn on by themselves. */
const threat = (m: Monster): boolean =>
  m.health > 0 && !m.insideLair && (!m.giant() || m.angry) && (m.animal === null || (m.angry && animalSpec(m.animal).defends));
// Threats interrupt an order without replacing its task/site. When combat ends,
// the original move, resource or construction transaction resumes.
export function fight(this: CombatTown, p: Person, dt: number): void {
  if (
    p.faction !== this.controlFaction || p.health <= 0 ||
    p.activity === Activity.Expedition || p.activity === Activity.Leaving || p.crossingDoorway()
  ) return;
  if (p.ordered && !p.aggressive && (p.task === Activity.Moving || p.task === Activity.Tending)) {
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
  if (p.holding) {
    p.path = [];
    if (!fightInReach(this, p, reachOf(p))) {
      p.foe = -1;
      if (p.activity === Activity.Fighting) p.activity = Activity.Holding;
    }
    return;
  }
  const dungeon = targetedDungeon(p);
  if (dungeon >= 0) return attackDungeon(this, p, dungeon, dt);
  const notice = this.raiding() ? 10 : 5;
  // Only who stands near is asked: the one already being fought, else the nearest threat.
  const threatens = (m: Monster, gap: number): boolean =>
    gap <= notice && (m.raider || m.angry || gap < 2.5) && this.world.revealed(m.position);
  const fought = creatureById(this, p.foe),
    engaged = fought && threat(fought) && threatens(fought, distance(fought.position, p.position)) ? fought : null;
  let nearest: Monster | null = null, nearestGap = Infinity, nearestSquare = Infinity;
  if (!engaged)
    creaturesOutward(this, p.position, notice, (m) => {
      if (!threat(m)) return;
      const dx = m.position.x - p.position.x, dy = m.position.y - p.position.y, square = dx * dx + dy * dy;
      // The root is taken only for a creature that may be the nearest.
      if (square > nearestSquare * 1.00001) return;
      const gap = distance(m.position, p.position);
      if (!threatens(m, gap) || gap > nearestGap || (gap === nearestGap && m.id > nearest!.id)) return;
      nearest = m;
      nearestGap = gap;
      nearestSquare = square;
    }, () => nearestGap);
  // A target the player picked is fought before whatever happens to stand closer.
  const chosen = p.ordered && p.task === Activity.Fighting && p.attackPerson < 0 ? this.creatureTarget(p.taskSite) : null;
  let foe: Monster | null = (chosen && chosen.health > 0 && !chosen.insideLair ? chosen : null) ?? engaged ?? nearest;
  let person: Person | null = null;
  if (foe && p.hunting && foe.id !== p.foe) p.hunting = false;
  if (!foe && p.ordered && p.task === Activity.Fighting) {
    if (p.attackPerson >= 0) person = this.person(p.attackPerson);
    else foe = this.creatureTarget(p.taskSite);
  }
  if (!foe && !person && p.hunting) foe = this.creatureTarget(p.foe);
  if (foe && (foe.health <= 0 || foe.insideLair)) foe = null;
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
  if (foe) this.strike(p,foe);
  else {
    this.engage(p);
    const damage = f(this.blowStrength(p) * .1 * (1 - armorProtection(person!)) / person!.vitalityMultiplier());
    person!.health = f(person!.health - damage);
    p.ready = this.time + 1;
    p.swingAt = this.time;
    this.blows.push({serial:this.nextBlow++,from:{...p.position},to:{...person!.position},damage:lround(damage*100),onPerson:true,ranged:shoots(p),at:this.time,person:person!.id,attacker:p.id,strike:StrikeKind.Single,primary:true});
    this.hurtGuest(person!,person!.health <= 0);
    if (person!.health <= 0) this.strikeDown(person!, 'Killed by ' + p.name, person!.name + ' was killed');
  }
}
export function releaseMonster(this: CombatTown, at: Point): void {
  let lair = -1;
  for (let d = 0; d < this.world.dungeons().length; ++d)
    if (
      gateActive(this, d) &&
      (lair < 0 ||
        distance(lairOf(this.world.dungeons()[d]), at) < distance(lairOf(this.world.dungeons()[lair]), at))
    )
      lair = d;
  if (lair < 0) return;
  const beast = new Monster(this.nextMonster++, lair, this.grid.nearestWalkable(at));
  const site = this.world.dungeons()[lair];
  beast.level = siegeMonsterLevel(this.days, distance(lairOf(site), this.world.camp()));
  beast.health = f(breedOf(site.kind).health * (1 + 0.18 * (beast.level - 1)));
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
  const breed = breedOf(this.world.dungeons()[beast.lair].kind),
    match = this.network.distance(beast.position),
    lane = match.id ?? -1;
  if (match.distance < f(0.6) && lane >= 0) {
    const road = this.network.road(lane);
    if (road && (!beast.raider || belongsToFaction(road)) && road.built >= 1 && road.wear < 1) {
      road.wear = Math.min(1, f(road.wear + f(f(dt) * (road.paved ? f(0.012) : f(0.025)))));
      if (road.wear >= 1) {
        this.notify(road.paved ? 'Monsters tore up a paved road' : 'Monsters tore up a road');
        this.roadChanged();
      }
    }
  }
  if (this.time < beast.ready) return;
  const seat = beast.raider ? raidSeat(this, beast.lair) : null;
  const target = beast.raider ? this.building(beast.prey) : null;
  // The building it came for is tried first, then whatever else it stands against.
  for (let i = target ? -1 : 0; i < this.placed.length; ++i) {
    const item = i < 0 ? target! : this.placed[i];
    if (i >= 0 && item === target) continue;
    const footprint = item.footprint();
    if (!withinWallReach(footprint, beast.position)) continue;
    const wall = footprint.closestPoint(beast.position);
    if (beast.raider && !inRaidedVillage(this, item, seat)) continue;
    this.engage(item);
    // Besieged, the founding seat can fall, and with it the game: each tier of it stands longer.
    const stake = beast.raider && canFall(this, item);
    if (stake && item.health <= 0) continue;
    const blow = f(breed.bite * beast.strength * f(stake ? siegeRaids.seatBlow[campTier(item.kind)] : 0.25) *
      (boon(this, Boon.Bulwark) ? boonRules.bulwarkBuildingDamage : 1));
    beast.ready = this.time + breed.pause;
    beast.swingAt = this.time;
    beast.swingHeading = sub(wall, beast.position);
    this.blows.push({
      serial: this.nextBlow++,
      from: { ...beast.position },
      to: wall,
      damage: Math.max(1, lround(f(blow * 100))),
      onPerson: true,
      ranged: false,
      at: this.time,
      person: -1,
      strike: StrikeKind.Single,
      primary: true,
    });
    if (!item.built()) {
      item.progress = f(item.progress - blow);
      if (item.progress <= 0) {
        this.notify('Monsters wrecked the ' + structureSpec(item.kind).name + ' site');
        this.raze(item.id);
      }
      return;
    }
    item.health = f(item.health - blow);
    if (stake) {
      if (item.health > 0) return;
      item.health = 0;
      this.notify(`Monsters destroyed the ${structureSpec(item.kind).name}. The settlement has fallen.`);
      ++this.changes;
    } else if (isSeat(item.kind) && item.health < f(0.1)) item.health = f(0.1);
    else if (item.health <= 0) {
      this.notify('Monsters destroyed the ' + structureSpec(item.kind).name);
      this.raze(item.id);
    }
    return;
  }
}
