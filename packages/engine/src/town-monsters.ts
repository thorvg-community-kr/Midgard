import { attackDungeon, dungeonLevelsPerTier, targetedDungeon } from './dungeon-siege';
import { belongsToFaction, sameFaction } from './faction';
import { sealProgress } from './gate-seals';
// Native town_monsters.cpp combat, raids, expeditions and damage. Native RNG order is retained.
import { TownState } from './town-state';
import { Person, Monster, Race, Role, Calling, Activity, experienceForLevel } from './person';
import { Building } from './town-models';
import { Structure, Resources, isSeat, structureSpec } from './building-catalog';
import { Dungeon, DungeonKind, impassable } from './world-types';
import { WorldMap } from './world-map';
import { Point, point, add, sub, rotated, distance, normalized } from './geometry';
import { f32 as f, lround } from './numeric';
import { animalSpec, huntsWildlife } from './wildlife';
import { withinWallReach } from './monster-engagement';
import { spreadFighter } from './person-navigation';
import { planRaiderApproach } from './monster-navigation';
import { besieged, campTier, dungeonThreat, gameMinutes, groupRanks, groupSize, raidMuster, raidRoom, siegeLevel, siegeMonsterLevel, siegeRaids } from './raid-progression';
import { canFall, firstRaidSent, gateActive, gateCenter, inRaidedVillage, raidSeat } from './gate-progression';
import { attackDamage, attackReach, combatItem, damageTakenMultiplier, raisedShield } from './equipment';
import { CombatCue, MonsterRank, combatRules } from './combat-events';
import { Boon, boon, boonRules } from './gate-boons';
import { inArea } from './realm-layout';
import { FirstSlam } from './first-slam';
import { hardenRaider, raidRewardHealth, rankMonster, rankPause, rankRules, rankWorth } from './monster-ranks';
import { StrikeKind, chainStrike, strikeOf, type StrikeSpec } from './strike-kind';
import { isOdin, odinOf } from './odin-identity';
import { odinLearnsFrom, treeBornGame } from './sprouts';
import { manaFromKill, refillMana } from './odin-mana';
import { creatureById, creaturesNear, creaturesOutward, peopleNear, raidAfoot } from './nearby-units';
import { isSprout } from './sprouts';
import { personNotice, personNoticeMost } from './fight-reach';
import { standToFight } from './fighter-ring';
import { flees } from './worker-flight';
import { keepsAway } from './settlement-defence';
import type { Town } from './town';
import { beginSwing, swingInterval } from './swing';
import { sproutCombatRules, sproutStats } from './sprout-rules';
import { pushAway } from './combat-shove';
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
  strike(p: Person, foe: Monster, from?: Point): void;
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
/** The kind of the place a monster belongs to; one of no place of this map (a test's, a scene's) is of a ruin. */
export const lairKind = (map: { dungeons(): readonly Dungeon[] }, beast: { lair: number }): DungeonKind =>
  map.dungeons()[beast.lair]?.kind ?? DungeonKind.Ruin;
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
/** A raid is on. Besieged, raiders are always somewhere on the way: it is on while one of them is near a seat. */
export function raiding(this: TownState): boolean {
  return raidAfoot(this);
}
/** What a raid weighs itself against: the residents at home, their arms and levels, watchtowers and walls. */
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
    if (isSeat(b.kind)) might += raidMuster.perTier * campTier(b.kind);
  }
  return might;
}
interface RaidSource {
  index: number;
  site: Dungeon;
  /** The seat it goes for; none before the camp stands, when it goes for Odin and his tree children. */
  seat: Building | null;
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
  beast.prey = source.seat?.id ?? -1;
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
  // Besieged, the stream comes before there is a camp: it goes for Odin and his people.
  return seat || besieged(town) ? [{ index, site: town.world.dungeons()[index], seat, routes: new Map<number, Point[]>() }] : [];
}
/** How many the stream's next group would bring, by the clock, the settlement's might and the places open now. */
export function nextGroupSize(town: TownState & { power(p: Person): number }): number {
  const open = town.world.dungeons().reduce((count, _, place) => count + Number(gateActive(town, place)), 0);
  return groupSize(gameMinutes(town), settlementMight(town), open, town.climate().night > 0.5, town.days);
}
/**
 * One group of the besieged game's stream sets out from an open place, unannounced: it is seen coming. The ramp follows
 * the game's saved clock (`gameMinutes`), so it carries across a save.
 */
export function sendPack(this: CombatTown, gate: number): number {
  if (!gateActive(this, gate) || !raidSource(this, gate).length) return 0;
  const sent = sendRanks(this, gate, groupRanks(nextGroupSize(this)).slice(0, raidRoom(this)));
  ++this.raidCount;
  firstRaidSent(this, gate);
  return sent.length;
}
/** Raiders of the stream's make, of these ranks, out of the mouth of `gate`: a group as `sendPack` sends it. */
export function sendRanks(town: CombatTown, gate: number, ranks: readonly MonsterRank[]): Monster[] {
  const [source] = raidSource(town, gate);
  if (!source) return [];
  const level = siegeLevel(sealProgress(town).sealed),
    pressure = dungeonThreat(town.days, lairOf(source.site), town.placed, level);
  return ranks.map((rank, i) =>
    sendRaider(town, source, i, { rank, level, health: pressure.health, strength: pressure.damage, leaderHealth: 1, leaderStrength: 1, scale: true }));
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
  town.engage(prey);
  beast.ready = town.time + breed.pause * rankPause(beast);
  beast.swingAt = town.time;
  beast.swingHeading = blowHeading(beast, prey);
  const shield = raisedShield(prey);
  if (!slam && shield && town.roll() < shield.block) {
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
  const soak = damageTakenMultiplier(prey, slam ? 0.5 : 1, shield),
    bite = f(breed.bite * beast.strength * power * soak);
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
export function rewardExperience(this: TownState, p: Person, points: number, includeDowned = false): void {
  if (boon(this, Boon.Lore)) points = Math.round(points * boonRules.loreExperience);
  if (p.gainExperience(points, includeDowned) > 0) {
    this.notify(p.name + ' reached level ' + p.level + '!');
    this.emit(CombatCue.LevelUp, p.position, { person: p.id, amount: p.level });
    if (isOdin(p)) refillMana(this);
  }
}
/** The weapon and its wielder's attributes set the blow before songs, rally, Valor and crits. */
export function blowStrength(this: CombatTown, p: Person): number {
  return f(
    blowOf(p) * (boon(this, Boon.Valor) ? boonRules.valorAttack : 1),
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
  // An enemy that falls to Odin or near him gives a little of his mana back.
  if (treeBornGame(this) && odinLearnsFrom(odinOf(this), by, foe.position)) manaFromKill(this);
  const weight = rankWorth(foe), remains = new Resources();
  // A swarm leaves scraps: one bone for every few small ones.
  remains.bones = foe.giant() ? 6 : weight >= 1 ? 2 : foe.id % 3 === 0 ? 1 : 0;
  if (foe.rank === MonsterRank.Brute || foe.giant()) remains.hides = 1;
  if (this.realmGate >= 0 && inArea(this.realmArea, foe.home)) this.realmLoot.add(remains);
  else if (!remains.empty()) this.store(remains, this.settlementOf(by));
  const ordinary = foe.raider && foe.vigor > 0 ? Math.max(1, Math.round(raidRewardHealth(foe) * 1.33)) :
    lround(f(lairBreed(this.world, foe).health * weight));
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
const canCatch = (m: Monster): boolean =>
  m.animal === null && m.health > 0 && !m.insideLair && (!m.giant() || m.angry);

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
/** A trained mage follows openings beyond the ordinary splash. Each hop starts at the last target. */
function chainTargets(town: CombatTown, first: Monster, splashReach: number): Monster[] {
  const targets: Monster[] = [];
  let from = first;
  for (let hop = 1; hop < chainStrike.most; ++hop) {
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
/** Resolve a blow on its contact (`swing.ts`), or a shot as it lands; `from` is where a shot was loosed. */
export function strike(this: CombatTown, p: Person, foe: Monster, from: Point = p.position): void {
  if (foe.health <= 0 || foe.insideLair) return;
  const stats = sproutStats(p), visual = combatItem(p)?.visual;
  const critChance = stats ? (visual === 'axe' ? sproutCombatRules.axeCritChance : 0)
    : combatRules.critChance * (p.calling === Calling.Ranger ? 2 : 1) + (boon(this, Boon.Ember) ? boonRules.emberCrit : 0);
  const crit = critChance > 0 && this.roll() < critChance;
  const power = f(this.blowStrength(p) * (crit ? (stats ? sproutCombatRules.axeCritDamage : combatRules.critDamage) : 1));
  const blow = this.blowAgainst(foe, power), base = strikeOf(visual, stats?.sweep);
  const around = base.most > 1 ? nearbyStrikeTargets(this, from, foe, base) : [];
  const chain = stats?.chain && visual === 'staff' ? chainTargets(this, foe, base.reach) : [];
  const jumping = chain.length > 0 && chain.length >= around.length;
  const spec = jumping ? chainStrike : base;
  const ranged = visual === 'bow' || visual === 'staff';
  const others = jumping ? chain : around;
  const impact = { ...foe.position };
  p.swingAt = this.time;
  this.hurtCreature(foe, blow, p);
  if (!stats && spec.stagger > 0 && foe.health > 0) foe.ready = Math.max(foe.ready, this.time) + spec.stagger;
  let hopFrom = impact;
  for (const other of others) {
    const share = this.blowAgainst(other, f(power * spec.share));
    this.hurtCreature(other, share, p);
    if (!other.raider) other.angry = true;
    if (other.giant()) other.provokedBy = p.id;
    this.blows.push({
      serial: this.nextBlow++,
      from: { ...(jumping ? hopFrom : from) },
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
    hopFrom = other.position;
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
  if (stats && spec.stagger > 0 && foe.health > 0) {
    foe.ready = Math.max(foe.ready, this.time + spec.stagger);
    if (foe.rank !== MonsterRank.Den) {
      const heavy = foe.giant() || foe.rank === MonsterRank.Guardian || foe.rank === MonsterRank.Brute;
      pushAway(this, foe, from, sproutCombatRules.clubPush * (heavy ? 0.5 : 1));
    }
  }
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
    strike: spec.kind,
    primary: true,
    ...(crit ? { crit: true } : {}),
  });
  if (crit) this.emit(CombatCue.Crit, impact, { person: p.id, creature: foe.id, amount: lround(f(blow * 10)) });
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
  if (town.time >= p.ready) beginSwing(town, p, { foe }, shoots(p));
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
  const dungeon = targetedDungeon(p);
  if (dungeon >= 0) return attackDungeon(this, p, dungeon, dt);
  // A tree child at work runs to the band rather than fight alone (`worker-flight.ts`).
  if (flees(this as unknown as Town, p)) return;
  // A worker at the base never takes up a fight alone: it keeps away, and runs when struck.
  if (keepsAway(this as unknown as Town, p) && targetedDungeon(p) < 0 && !(p.ordered && p.task === Activity.Fighting)) {
    if (p.activity === Activity.Fighting) { p.activity = Activity.Idle; p.foe = -1; p.path = []; }
    return;
  }
  // A foe is noticed only within reach (`fight-reach.ts`).
  const notice = personNoticeMost(p);
  // Only who stands near is asked: the one already being fought, else the nearest threat.
  const threatens = (m: Monster, gap: number, engaged = false): boolean =>
    gap <= personNotice(p, m, engaged) && (m.raider || m.angry || gap < 2.5) && this.world.revealed(m.position);
  const fought = creatureById(this, p.foe),
    engaged = fought && threat(fought) && threatens(fought, distance(fought.position, p.position), true) ? fought : null;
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
  // A tree child takes its own place round the foe (`fighter-ring.ts`): blades at its body, bows and staves at range.
  if (foe && isSprout(p) && foe.animal === null) {
    const stand = standToFight(this, p, foe, reach, shoots(p), dt, !chosen, (m) => threat(m) && threatens(m, distance(m.position, p.position)));
    if (stand) {
      if (stand.strikes && this.time >= p.ready && distance(stand.foe.position, p.position) <= reach) beginSwing(this, p, { foe: stand.foe }, shoots(p));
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
  if (foe) beginSwing(this, p, { foe }, shoots(p));
  else {
    this.engage(p);
    const damage = f(this.blowStrength(p) * .1 * damageTakenMultiplier(person!) / person!.vitalityMultiplier());
    person!.health = f(person!.health - damage);
    p.ready = this.time + swingInterval(p);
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
  const breed = lairBreed(this.world, beast),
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
