import { placeName } from './thought-names';
import { odinOf } from './odin-identity';
import { sproutRules } from './sprout-rules';
import { purifyDungeon } from './purified-land';
import type { TownState } from './town-state';
import { Activity, Monster, Person } from './person';
import { canControl } from './faction';
import { gateCenter, raidSeat } from './gate-progression';
import { placeTier } from './place-order';
import { gateSealed, sealable, sealFloors, sealProgress } from './gate-seals';
import { noteSpray } from './world-tree-bough';
import { Footprint, add, distance, point, rotated, type Point } from './geometry';
import { pushAway } from './combat-shove';
import { f32 } from './numeric';
import { CombatCue, MonsterRank } from './combat-events';
import { rankMonster, rankRules } from './monster-ranks';
import { lairBreed, monsterEntrance, monsterBite, reachOf, shoots, type BiteTown } from './town-monsters';
import { worldHoard } from './realm-layout';
import { StrikeKind } from './strike-kind';
import { type Resources } from './building-catalog';
import { World } from './world-types';
import { besieged } from './raid-progression';
import { atWallPlace, wallPlace } from './fighter-ring';
import { isSprout } from './sprouts';
import { beginSwing, swingRules } from './swing';

export interface DungeonSiege {
  health: number;
  summonAt: number;
  reviveAt: number;
  /** Every member of this particular challenge, including its guardian, carries this id as its brood. */
  guardian: number;
  village: number;
}
export const siegeRules = {
  summonSeconds: 3, reviveSeconds: 75, blastRadius: 4, knockback: 2.4,
  firstSlam: 3, slamRecovery: 1, slamPower: 0.9,
};
const finalWave = 4;
export const dungeonLevelsPerTier = 10;
interface AttackTown extends TownState {
  setOrder(p: Person, task: Activity, target?: number): void;
  walkTo(p: Person, to: Point): boolean;
  walk(p: Person, dt: number): void;
  reveal(x: number, y: number, radius: number): void;
  blowStrength(p: Person): number;
  settlementOf(p: Person): number;
}
interface RewardTown extends TownState {
  credit(prize: Resources, village: number): void;
  changeRenown(village: number, amount: number): void;
  rewardExperience(p: Person, amount: number, includeDowned?: boolean): void;
}
/** A place against the tree children, who have no levels: it is told in how many of them it asks, and answers
 * with numbers and ranks. */
export const siegeHordes = {
  /** Tree children the first place asks for, and how many more each tier after it. */
  children: 40,
  childrenPerTier: 15,
  /** What the structure withstands for each child it asks. */
  healthPerChild: 24,
  /** What its waves are counted from: as many as the children asked at the nearest place, growing more slowly
   * than they do farther out, since a larger battle favours the swarm. */
  hordePerTier: 9,
  /** The four waves as shares of that number; the last comes with the guardian. Two and a half times the number in all. */
  waves: [0.35, 0.5, 0.7, 0.95],
  /** From the second wave, one of every so many is a brute. */
  bruteEvery: 8,
  /** Defenders of one place alive at once. */
  mostDefenders: 200,
  /** Each tier makes its creatures this much tougher and fiercer; no wave is weaker than `leastPower` of the last. */
  perTier: 0.05,
  leastPower: 0.5,
  swarmer: { health: 1.8, bite: 0.004 },
  brute: { health: 9, bite: 0.02 },
  guardian: { healthPerChild: 6, bite: 0.05 },
  /** Seconds to clear a horde this large before the place rises again. */
  reviveSeconds: 110,
};
/** The place's tier orders the campaign (`placeTier`): 1 the first, 2 the two of the second tier, 3 the last. Days,
 * survivors and later camps cannot move a tier. `children` is how many tree children the place asks for in the
 * besieged game, where `level` is only its tier. */
export function dungeonChallenge(town: TownState, gate: number): { tier: number; level: number; partySize: number; children?: number; horde?: number } {
  const tier = (placeTier(town.world, gate) ?? -1) + 1;
  if (besieged(town)) {
    const children = tier ? siegeHordes.children + siegeHordes.childrenPerTier * (tier - 1) : 0;
    return { tier, level: tier, partySize: children, children, horde: tier ? siegeHordes.children + siegeHordes.hordePerTier * (tier - 1) : 0 };
  }
  return { tier, level: Math.min(Person.maximumLevel, tier * dungeonLevelsPerTier), partySize: tier ? 9 + tier : 0 };
}
export function dungeonWeaponTier(tier: number): 'stone' | 'iron' | 'regional' {
  return tier <= 2 ? 'stone' : tier <= 4 ? 'iron' : 'regional';
}
type DungeonChallenge = ReturnType<typeof dungeonChallenge>;
function gateHealth({ partySize, level, children }: DungeonChallenge): number {
  return children ? children * siegeHordes.healthPerChild : Math.round(partySize * (48 + 2.4 * level));
}
/** Early defenders lead themselves until they join the guardian's brood. Raiders have no brood. */
export function siegeDefender(beast: Monster, gate: number, guardian: number): boolean {
  if (beast.lair !== gate) return false;
  return guardian >= 0 ? beast.brood === guardian : beast.brood === beast.id && beast.rank !== MonsterRank.Guardian;
}
export function dungeonStatus(town: TownState, gate: number) {
  const siege = town.sieges[gate], maxHealth = gateHealth(dungeonChallenge(town, gate));
  const phase = gateSealed(town, gate) ? 'sealed' : !siege || siege.health > 0 ? 'standing'
    : siege.guardian < 0 ? 'summoning' : 'defending';
  return {
    phase, health: phase === 'sealed' ? 0 : siege?.health ?? maxHealth, maxHealth,
    remaining: siege && siege.health === 0 ? Math.max(0, (phase === 'summoning' ? siege.summonAt : siege.reviveAt) - town.time) : 0,
    creatures: phase === 'defending' && siege ? town.beasts.filter(b => b.health > 0 && siegeDefender(b, gate, siege.guardian)).length : 0,
  } as const;
}
export function dungeonAttackProblem(town: TownState, gate: number): string {
  const site = town.world.dungeons()[gate];
  if (!site?.discovered) return 'No known dungeon there';
  if (!sealable(site)) return 'A neutral giant dwelling';
  if (gateSealed(town, gate)) return 'This dungeon is purified.';
  if (town.sieges[gate]?.health === 0) return 'Defeat the guardian and its horde.';
  return '';
}
/** Negative fighting targets below the no-target sentinel encode a structure, keeping ordinary orders saveable. */
export function targetedDungeon(p: Person): number {
  return p.ordered && p.task === Activity.Fighting && p.attackPerson < 0 && p.taskSite <= -2 ? -p.taskSite - 2 : -1;
}
export function orderAttackDungeon(this: AttackTown, ids: number[], gate: number): boolean {
  if (dungeonAttackProblem(this, gate)) return false;
  let ordered = false;
  for (const p of this.folk) {
    if (ids.includes(p.id) && canControl(p, this.controlFaction) && aimAtDungeon(this, p, gate)) ordered = true;
  }
  return ordered;
}
export function aimAtDungeon(town: AttackTown, person: Person, gate: number): boolean {
  if (dungeonAttackProblem(town, gate)) return false;
  const entrance = town.grid.nearestWalkable(monsterEntrance(town.world.dungeons()[gate]));
  if (!town.walkTo(person, entrance)) return false;
  town.setOrder(person, Activity.Fighting, -gate-2);
  person.holding = false;
  person.goal = entrance;
  person.activity = Activity.Fighting;
  return true;
}

function pushFrom(town: TownState, unit: Person | Monster, center: Point) {
  if (distance(unit.position, center) > siegeRules.blastRadius) return false;
  pushAway(town, unit, center, siegeRules.knockback);
  return true;
}
function collapse(town: AttackTown, gate: number, siege: DungeonSiege) {
  const site = town.world.dungeons()[gate], center = monsterEntrance(site);
  siege.summonAt = town.time + siegeRules.summonSeconds;
  siege.reviveAt = siege.summonAt + (besieged(town) ? siegeHordes.reviveSeconds : siegeRules.reviveSeconds);
  let fighters = 0;
  for (const p of town.folk) {
    const wasAttacking = targetedDungeon(p) === gate;
    const destination = p.path.at(-1);
    if (!p.inside && !p.crossingDoorway() && p.health > 0 && pushFrom(town, p, center) && !wasAttacking && destination)
      town.walkTo(p, destination);
    if (!wasAttacking) continue;
    ++fighters;
    // The attack becomes an attack-move to the breach. Late arrivals can still help their companions.
    p.task = Activity.Moving;
    p.taskSite = p.target = p.foe = -1;
    p.activity = Activity.Moving;
    p.goal = town.grid.nearestWalkable(center);
    p.aggressive = true;
    town.walkTo(p, p.goal);
  }
  for (const group of [town.beasts, town.animals])
    for (const m of group) if (m.health > 0 && !m.insideLair) pushFrom(town, m, center);
  ++town.chronicle.partiesLed;
  town.chronicle.largestParty = Math.max(town.chronicle.largestParty, fighters);
  town.emit(CombatCue.Slam, center, { gate, radius: siegeRules.blastRadius });
  town.notify(`${placeName(town, gate)} has collapsed.`);
  ++town.changes;
}
export function attackDungeon(town: AttackTown, p: Person, gate: number, dt: number): void {
  if (dungeonAttackProblem(town, gate)) {
    p.path = [];
    p.ordered = false;
    p.task = p.activity = Activity.Idle;
    p.taskSite = p.target = -1;
    return;
  }
  p.activity = Activity.Fighting;
  const site = town.world.dungeons()[gate], square = new Footprint(gateCenter(site), 1);
  // A tree child takes its own place round the stones (`fighter-ring.ts`), so that a band does not stand in a heap.
  const own = !p.inside && isSprout(p) && distance(p.position, square.center) < 6
    ? wallPlace(town, p, gate, square, reachOf(p), shoots(p), (q) => targetedDungeon(q) === gate) : null;
  if (own && !atWallPlace(town, p, gate)) {
    if (town.grid.clear(p.position, own.at, Infinity, true)) p.path = [own.at];
    else if (!p.path.length && !town.walkTo(p, own.at)) return;
    town.walk(p, dt);
    return;
  }
  const at = own?.at ?? p.goal;
  const wall = square.closestPoint(p.position);
  if (own && !own.strikes) {
    p.path = [];
    return;
  }
  if (p.inside || distance(p.position, wall) > reachOf(p)) {
    if (!p.path.length && !town.walkTo(p, at)) return;
    town.walk(p, dt);
    if (!town.world.revealedWithin(p.position, 3.5)) town.reveal(p.position.x, p.position.y, 7.5);
    return;
  }
  p.path = [];
  if (town.time < p.ready) return town.engage(p);
  town.engage(p);
  beginSwing(town, p, { gate }, shoots(p));
}
/** The hostile places that may be attacked whose stones lie within `reach` of `at`, nearest first, with the nearest stone. */
export function stonesAround(town: TownState, at: Point, reach: number): { gate: number; wall: Point }[] {
  const found: { gate: number; wall: Point; gap: number }[] = [];
  town.world.dungeons().forEach((site, gate) => {
    const wall = new Footprint(gateCenter(site), 1).closestPoint(at),
      gap = distance(wall, at);
    if (gap <= reach && !dungeonAttackProblem(town, gate)) found.push({ gate, wall, gap });
  });
  return found.sort((a, b) => a.gap - b.gap || a.gate - b.gate).map(({ gate, wall }) => ({ gate, wall }));
}
/** The nearest of `stonesAround`, or null. */
export const stonesWithin = (town: TownState, at: Point, reach: number): { gate: number; wall: Point } | null =>
  stonesAround(town, at, reach)[0] ?? null;
/** One of a posted line strikes a hostile place's stones within its reach where it stands. True while there are any. */
export function strikeStonesInReach(town: AttackTown, p: Person): boolean {
  const near = stonesWithin(town, p.position, reachOf(p));
  if (!near) return false;
  if (!p.swing && town.time >= p.ready) {
    town.engage(p);
    beginSwing(town, p, { gate: near.gate }, shoots(p));
  }
  return true;
}
/** A swing at a hostile place's stones lands on its contact if they are still within reach (`swing.ts`). */
export function landOnDungeon(town: AttackTown, p: Person, gate: number): boolean {
  const site = town.world.dungeons()[gate];
  if (!site || dungeonAttackProblem(town, gate)) return false;
  const wall = new Footprint(gateCenter(site), 1).closestPoint(p.position);
  if (distance(p.position, wall) > reachOf(p) + swingRules.margin) return false;
  p.swingAt = town.time;
  strikeDungeon(town, p, gate, town.blowStrength(p), wall, shoots(p));
  return true;
}
/** One blow of `damage` on a hostile dungeon's structure at `wall`: its waves and its collapse follow from it. */
export function strikeDungeon(town: AttackTown, p: Person, gate: number, damage: number, wall: Point, ranged: boolean, strike = StrikeKind.Single): void {
  if (dungeonAttackProblem(town, gate)) return;
  town.engage(p);
  const challenge = dungeonChallenge(town, gate), maxHealth = gateHealth(challenge);
  const siege = town.sieges[gate] ??= { health: maxHealth, summonAt: -1, reviveAt: -1, guardian: -1, village: town.settlementOf(p) };
  if (!town.opened(gate)) town.open[gate] = 1;
  const before = siege.health;
  siege.health = Math.max(0, f32(before - damage));
  town.blows.push({ serial: town.nextBlow++, from: { ...p.position }, to: wall, creature: -1, damage: Math.round(damage * 10),
    ranged, onPerson: false, person: p.id, attacker: p.id, at: town.time, strike, primary: true });
  for (let wave = 1; wave < finalWave; ++wave) {
    const threshold = maxHealth * (finalWave - wave) / finalWave;
    if (before > threshold && siege.health <= threshold) summon(town, gate, siege, challenge, wave);
  }
  if (siege.health === 0) collapse(town, gate, siege);
}
/** The guardian can weather the opening volley. Most of its brood fall to a single armed blow. */
function prepareDefender(town: TownState, monster: Monster, rank: MonsterRank, challenge: DungeonChallenge, wave: number) {
  const { tier, level, partySize, children, horde } = challenge;
  const guardian = rank === MonsterRank.Guardian, brute = rank === MonsterRank.Brute;
  if (children) {
    // Against units without levels a creature has the strength of its rank, its place's tier and its wave.
    const power = (1 + siegeHordes.perTier * (tier - 1)) * (guardian ? 1 : Math.max(siegeHordes.leastPower, wave / finalWave)),
      make = guardian ? siegeHordes.guardian : brute ? siegeHordes.brute : siegeHordes.swarmer;
    monster.level = tier;
    monster.health = f32(power * (guardian ? horde! * siegeHordes.guardian.healthPerChild : (make as typeof siegeHordes.brute).health));
    // The same harm a second whatever the breed's bite and pause.
    const breed = lairBreed(town.world, monster);
    monster.strength = f32(power * make.bite * breed.pause / breed.bite);
    return rankMonster(monster, rank, false);
  }
  const power = wave / finalWave;
  monster.level = Math.max(1, Math.round((guardian || brute ? level : level - 2) * power));
  const bite = guardian ? 0.035 + level * 0.013 : (brute ? 0.026 : 0.010) * (1 + level * 0.08);
  const guardianHealth = partySize * (64 + level * 3.2) * (1 + (tier - 1) * 0.08);
  monster.health = f32(power * (guardian ? Math.round(guardianHealth) : brute ? 8 + 1.3 * level : 1.8 + 0.07 * level));
  monster.strength = f32(power * bite / lairBreed(town.world, monster).bite);
  return rankMonster(monster, rank, false);
}
/** Earlier outdoor sieges used distance alone. Carry damage already dealt into the fixed campaign tiers. */
export function migrateSiegeStrength(town: TownState, gate: number, siege: DungeonSiege, version: number) {
  const far = distance(gateCenter(town.world.dungeons()[gate]), town.world.camp());
  const oldHealth = (32 + Math.min(96, Math.round(far))) * (version === 25 ? 1 : 5);
  const challenge = dungeonChallenge(town, gate);
  siege.health = f32(gateHealth(challenge) * Math.min(1, siege.health / oldHealth));
  if (siege.guardian < 0) return;
  for (const monster of town.beasts) {
    if (monster.lair !== gate || monster.brood !== siege.guardian || monster.health <= 0) continue;
    const fraction = monster.vigor > 0 ? Math.min(1, monster.health / monster.vigor) : 1;
    prepareDefender(town, monster, monster.rank, challenge, finalWave);
    monster.health = f32(monster.vigor * fraction);
  }
}
function summon(town: TownState, gate: number, siege: DungeonSiege, challenge: DungeonChallenge, wave: number) {
  const site = town.world.dungeons()[gate], at = town.grid.nearestWalkable(monsterEntrance(site));
  const last = wave === finalWave;
  const flat = !!challenge.children;
  const hordeSize = flat ? Math.ceil(challenge.horde! * siegeHordes.waves[wave - 1])
    : Math.ceil((challenge.partySize + challenge.tier) * 2 * wave / finalWave);
  // The guardian always comes; its horde is cut to the room the place has left.
  const room = flat ? Math.max(0, siegeHordes.mostDefenders - town.beasts.reduce((n, b) => n + Number(b.health > 0 && b.lair === gate && !b.raider), 0)) : Infinity;
  const count = Math.min(hordeSize, room) + Number(last);
  if (last) {
    siege.guardian = town.nextMonster;
    for (const beast of town.beasts)
      if (siegeDefender(beast, gate, -1)) beast.brood = siege.guardian;
  }
  for (let i = 0; i < count; ++i) {
    // A large horde fills rings round the mouth instead of standing in one heap.
    const slot = add(at, rotated(point(0.65 + (i % 4) * 0.34 + (flat ? 0.3 * Math.floor(i / 24) : 0), 0), (i + wave) * 2.39996));
    const position = i && town.grid.walkable(slot) && town.grid.clear(at, slot, Infinity) ? slot : { ...at };
    const monster = new Monster(town.nextMonster++, gate, position);
    const brute = flat ? wave >= 2 && i > 0 && i % siegeHordes.bruteEvery === 0
      : wave >= finalWave - 1 && i > 0 && i % (last ? 10 : 15) === 0;
    const rank = last && i === 0 ? MonsterRank.Guardian : brute ? MonsterRank.Brute : MonsterRank.Swarmer;
    monster.brood = last ? siege.guardian : monster.id;
    monster.home = { ...at };
    monster.bornAt = town.time;
    monster.angry = true;
    town.beasts.push(prepareDefender(town, monster, rank, challenge, wave));
  }
  if (last) {
    town.emit(CombatCue.SiegeHorde, at, { gate, creature: siege.guardian, amount: count });
    town.notify(`A guardian has emerged from ${placeName(town, gate)}.`);
  } else {
    town.notify(`Defenders pour out of ${placeName(town, gate)}.`);
  }
  ++town.changes;
}
function seal(town: RewardTown, gate: number, siege: DungeonSiege) {
  const site = town.world.dungeons()[gate], world = town.world.destination(site);
  while (town.depth.length <= gate) town.depth.push(0);
  town.depth[gate] = sealFloors;
  purifyDungeon(town.world, gate);
  const hoard = worldHoard(world, 0, 4);
  hoard.gold += 150;
  hoard.ironOre += 4;
  if (world === World.Niflheim || world === World.Jotunheim) hoard.frostwood += 6;
  if (world === World.Muspelheim) hoard.cinderOre += 6;
  const village = town.villages.some(v => v.camp === siege.village) ? siege.village : raidSeat(town, gate)?.id ?? -1;
  town.credit(hoard, village);
  town.changeRenown(village, 15);
  // Among the tree-born only Odin learns, and a place purified is a large step for him wherever he stands.
  const odin = odinOf(town);
  if (odin) town.rewardExperience(odin, odin.experienceForLevels(odin.level, sproutRules.purifiedLevels) - odin.experience, true);
  const { sealed, total } = sealProgress(town);
  town.notify(`${placeName(town, gate)} purified (${sealed}/${total})`);
  town.notify(`The land around ${placeName(town, gate)} is purified.`);
  noteSpray(town, sealed, total);
}
export function advanceSieges(town: RewardTown) {
  for (let gate = 0; gate < town.sieges.length; ++gate) {
    const siege = town.sieges[gate];
    if (!siege || siege.health > 0) continue;
    if (siege.guardian < 0) {
      if (town.time >= siege.summonAt) summon(town, gate, siege, dungeonChallenge(town, gate), finalWave);
      continue;
    }
    const defender = (b: Monster) => siegeDefender(b, gate, siege.guardian);
    if (!town.beasts.some(b => b.health > 0 && defender(b))) seal(town, gate, siege);
    else if (town.time < siege.reviveAt) continue;
    else {
      town.beasts = town.beasts.filter(b => {
        if (!defender(b)) return true;
        town.combatState.forgetCreature(b.id);
        return false;
      });
      town.notify(`${placeName(town, gate)} has risen again.`);
    }
    town.sieges[gate] = null;
    ++town.changes;
  }
  while (town.sieges.length && !town.sieges.at(-1)) town.sieges.pop();
}
/** The guardian stays rooted through the wind-up so a resident can move out of its circle. */
export function guardianSlam(town: BiteTown, beast: Monster, prey?: Person): boolean {
  if (beast.rank !== MonsterRank.Guardian || beast.brood !== beast.id) return false;
  if (beast.windupUntil >= 0) {
    if (town.time >= beast.windupUntil) {
      if (prey && distance(prey.position, beast.position) <= rankRules.slamRadius)
        monsterBite(town, beast, prey, lairBreed(town.world, beast), rankRules.slamPower * siegeRules.slamPower, true);
      town.emit(CombatCue.Slam, beast.position, { creature: beast.id, radius: rankRules.slamRadius });
      beast.windupUntil = -1;
      town.combatState.slamAt.set(beast.id, town.time + siegeRules.slamRecovery + rankRules.slamPause);
    }
    return true;
  }
  // The guardian stays rooted briefly after its ground strike.
  const due = town.combatState.slamAt.get(beast.id);
  if (due !== undefined && due - town.time > rankRules.slamPause) return true;
  if (!prey || distance(prey.position, beast.position) > rankRules.slamRadius) return false;
  if (due === undefined) town.combatState.slamAt.set(beast.id, town.time + siegeRules.firstSlam);
  else if (town.time >= due) {
    town.engage(prey);
    beast.path = [];
    beast.windupUntil = town.time + rankRules.slamWindup;
    town.emit(CombatCue.Telegraph, beast.position, { creature: beast.id, radius: rankRules.slamRadius, duration: rankRules.slamWindup });
    return true;
  }
  return false;
}
