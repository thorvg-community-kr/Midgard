// Bosses, an experiment behind the switch `bosses` (`experiments.ts`). The user, 2026-12-01: "Bosses appearing now and
// then (every 5 minutes?)". From minute 5, every 5 minutes, one boss walks in by the way in and goes for Odin, each
// stronger than the last, by turns of two figures that already exist: the Fragment of Ymir (the guardian, its
// rise-and-slam) and the Rime giant (the wide giant at full size). It has a pattern the player answers by moving: a
// slam, a danger mark under its target that fills and then throws back and hurts everyone of Odin's inside it, and the
// Rime giant also calls a swarm out of the ground round itself at two thirds and one third of its health. Felled, it
// gives Odin a level and makes every card of his next offer that can be taken again rare (`bossBoon`).
// A boss is a raider of the Guardian rank, its number kept in its saved level (`bossLevel` + its number), so it is
// still a boss after a load; its timers are transient.
import { CombatCue, MonsterRank } from './combat-events';
import { pushAway } from './combat-shove';
import { StrikeKind } from './strike-kind';
import { experiment } from './experiments';
import { belongsToFaction } from './faction';
import { distance, point, rotated, add, type Point } from './geometry';
import { boundForOdin, huntOdin, planRaiderApproach } from './monster-navigation';
import { rankMonster } from './monster-ranks';
import { f32 as f, hash01 } from './numeric';
import { odinOf } from './odin-identity';
import { bounded, inPlay } from './play-area';
import { Monster, type Person } from './person';
import { gameMinutes, hardnessNow, raidRoom, siegeRaids } from './raid-progression';
import { sendRanks, type CombatTown } from './town-monsters';
import type { TownState } from './town-state';
import { DungeonKind } from './world-types';
import { FoeBody, foeLook, isSurtr, stepBossHealth, stepBossWords, stepsOn, strikeWithFamily, surtrLine } from './campaign-steps';

export const bossRules = {
  /** The first boss sets out at minute `from`, then one every `every` minutes. */
  from: 5,
  every: 5,
  /** Its health at the first, and the factor for each boss after it. */
  health: 150,
  grow: 1.5,
  /** How much larger it stands than the guardian's own size among tree children, so it towers over Odin. */
  size: 1.5,
  /** Its bite against a plain raider's. */
  bite: 4,
  /** The slam: the mark's radius in tiles, how long it fills, the pause between slams and before the first, and how
   * far off it picks someone to slam. */
  slamRadius: 2.4,
  windup: 1.6,
  pause: 4,
  first: 2.5,
  slamReach: 5,
  /** What a slam takes of Odin's health (more for each boss after the first, up to `odinMost`) and of a tree child's,
   * and how far it throws them. */
  odinShare: 0.3,
  odinGrow: 0.05,
  odinMost: 0.5,
  childShare: 0.25,
  throw: 1.6,
  /** The Rime giant calls a swarm at these shares of its health: `swarm` swarmers, `swarmGrow` more for each boss. */
  calls: [2 / 3, 1 / 3] as readonly number[],
  swarm: 12,
  swarmGrow: 4,
  /** The weakened echo of a step's first boss that comes with its second (`sendBossEcho`): its share of the health it
   * would have; it slams but never calls a swarm. */
  echo: 0.5,
};
/** A boss's saved level is this plus its number, so a load knows it (stream raiders are 1, a champion 2). */
export const bossLevel = 10;
export const isBoss = (beast: Monster): boolean => beast.raider && beast.rank === MonsterRank.Guardian && beast.level >= bossLevel;
/** Which boss of the run `beast` is: 0 for the first. */
export const bossNumber = (beast: Monster): number => beast.level - bossLevel;
/** The boss due `minutes` into the game: 0 at `from`, one more every `every`; -1 before the first. */
export const bossSlot = (minutes: number): number =>
  minutes < bossRules.from ? -1 : Math.floor((minutes - bossRules.from) / bossRules.every);
/** A giant's hall of this map, whose figure is the Rime giant's; -1 when the map has none. */
const giantHall = (town: TownState): number => town.world.dungeons().findIndex((site) => site.kind === DungeonKind.GiantHall);
/** Every second boss is the Rime giant where the map has a giant's hall to lend its figure. */
const giantTurn = (town: TownState, slot: number): boolean =>
  slot % 2 === 1 && giantHall(town) >= 0 && !(stepsOn() && slot >= 2);
export const isRimeGiant = (town: TownState, beast: Monster): boolean =>
  town.world.dungeons()[beast.lair]?.kind === DungeonKind.GiantHall;
export const bossName = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[0] ?? (isRimeGiant(town, beast) ? 'Rime giant' : 'Fragment of Ymir');
export const bossComes = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[1] ?? (isRimeGiant(town, beast) ? 'A rime giant comes.' : 'A fragment of Ymir comes.');
export const bossFalls = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[2] ??
  (isRimeGiant(town, beast) ? 'The rime giant has fallen. Odin grows stronger.' : 'The fragment of Ymir has fallen. Odin grows stronger.');
/** The boss afield, if one is. */
export const bossAfield = (town: TownState): Monster | undefined => town.beasts.find((m) => m.health > 0 && isBoss(m));

/** The last boss sent, by town; not saved, so a load sends none that was due before it. */
const sent = new WeakMap<TownState, number>();
/** Sends the boss that is due, once, through the way in of `gate`. True when one set out. With the rounds on
 * (`raid-rounds.ts`) `daySlot` is the boss of a boss day, in place of the clock's. */
export function sendBoss(town: CombatTown, gate: number, daySlot?: number): boolean {
  const minutes = gameMinutes(town), slot = daySlot ?? bossSlot(minutes);
  if (daySlot !== undefined && !sent.has(town)) sent.set(town, slot - 1);
  if (!sent.has(town)) {
    const fresh = minutes - bossRules.from - slot * bossRules.every < 0.25;
    sent.set(town, fresh ? slot - 1 : slot);
  }
  if (slot < 0 || sent.get(town)! >= slot || (raidRoom(town) < 1 && daySlot === undefined) || bossAfield(town)) return false;
  const [boss] = sendRanks(town, gate, [MonsterRank.Guardian], true);
  if (!boss) return false;
  if (giantTurn(town, slot)) boss.lair = giantHall(town);
  boss.brood = boss.id;
  // It walks in from out of every view: the guardian's figure has no climbing out of the ground.
  boss.bornAt = -1;
  boss.level = bossLevel + slot;
  // Later is harder for a boss as for every raider that sets out (`hardness`), besides its own growth.
  const grown = Math.pow(bossRules.grow, slot) * (town.combatField ? 1 : hardnessNow(town));
  // The campaign's later bosses are tougher by their step (`campaign-steps.ts`).
  boss.health = boss.vigor = f(bossRules.health * grown * stepBossHealth(slot));
  boss.strength = f(siegeRaids.strength * bossRules.bite * grown);
  planRaiderApproach(town, boss);
  sent.set(town, slot);
  ++town.raidCount;
  town.notify(bossComes(town, boss));
  return true;
}

/** The weakened echoes afield; not saved, so a loaded one is a boss like any other. */
const echoes = new WeakSet<Monster>();
export const isEcho = (beast: Monster): boolean => echoes.has(beast);
/**
 * The campaign's fifth day of a step (the user, 2026-12-01: "especially at 5 it would be good to have a weakened version
 * of the boss of 3 come out too."): a weakened echo of boss `slot` sets out with the day's own boss, whatever else is
 * afield. True when it set out.
 */
export function sendBossEcho(town: CombatTown, gate: number, slot: number): boolean {
  const [boss] = sendRanks(town, gate, [MonsterRank.Guardian], true);
  if (!boss) return false;
  if (giantTurn(town, slot)) boss.lair = giantHall(town);
  boss.brood = boss.id;
  boss.bornAt = -1;
  boss.level = bossLevel + slot;
  const grown = Math.pow(bossRules.grow, slot) * (town.combatField ? 1 : hardnessNow(town));
  boss.health = boss.vigor = f(bossRules.health * grown * stepBossHealth(slot) * bossRules.echo);
  boss.strength = f(siegeRaids.strength * bossRules.bite * grown);
  echoes.add(boss);
  planRaiderApproach(town, boss);
  ++town.raidCount;
  return true;
}
interface BossState {
  /** When it may next begin a slam. */
  slamAt: number;
  /** Where the slam it winds up will land. */
  center: Point | null;
  /** How many of its calls it has made. */
  called: number;
}
const states = new WeakMap<Monster, BossState>();
function stateOf(town: TownState, beast: Monster): BossState {
  let state = states.get(beast);
  if (!state) {
    // After a load it has made the calls its wounds have passed already.
    const share = beast.health / Math.max(1e-6, beast.vigor);
    states.set(beast, (state = { slamAt: town.time + bossRules.first, center: null, called: bossRules.calls.filter((at) => share <= at).length }));
  }
  return state;
}
interface BossTown extends CombatTown {
  strikeDown(p: Person, cause: string, notice?: string): void;
}
const hittable = (p: Person): boolean => !p.inside && p.health > 0 && p.downedAt < 0 && belongsToFaction(p);
/** Whom it means to slam: Odin, while he is within its reach. The slam is his to answer by moving; the tree children
 * caught beside him are hurt, but it never singles them out (they cannot step aside). */
function slamTarget(town: TownState, beast: Monster): Person | null {
  const odin = odinOf(town);
  // Only from the living shore itself, where it stands in the open and is seen winding up, not from a pass's rocks.
  if (bounded(town) && !inPlay(town.world, beast.position)) return null;
  return odin && hittable(odin) && distance(odin.position, beast.position) <= bossRules.slamReach ? odin : null;
}
/** The slam lands at `center`: everyone of Odin's inside is hurt and thrown back. */
function land(town: BossTown, beast: Monster, center: Point): void {
  const number = bossNumber(beast), odinShare = Math.min(bossRules.odinMost, bossRules.odinShare + bossRules.odinGrow * number);
  for (const p of town.folk) {
    if (!hittable(p) || distance(p.position, center) > bossRules.slamRadius) continue;
    const odin = p === odinOf(town), share = odin ? odinShare : bossRules.childShare / Math.max(1, p.vitalityMultiplier());
    town.engage(p);
    p.health = f(p.health - share);
    // The campaign's bosses: a frost slam chills, a fire slam burns (`campaign-steps.ts`).
    strikeWithFamily(town, beast, p, share);
    town.blows.push({
      serial: town.nextBlow++, from: { ...beast.position }, to: { ...p.position }, damage: Math.max(1, Math.round(share * 100)),
      onPerson: true, ranged: false, at: town.time, person: p.id, strike: StrikeKind.Single, primary: true,
    });
    if (p.health <= 0) town.strikeDown(p, 'Killed by the guardian', p.name + ' was killed by the guardian');
    else pushAway(town, p, center, bossRules.throw);
  }
  town.emit(CombatCue.Slam, center, { creature: beast.id, radius: bossRules.slamRadius });
}
/** The Rime giant's call: a swarm climbs out of the ground round it and goes for Odin. */
function call(town: BossTown, beast: Monster): void {
  const count = Math.min(raidRoom(town), bossRules.swarm + bossRules.swarmGrow * bossNumber(beast));
  if (count < 1) return;
  const lair = town.beasts.find((m) => m.raider && m.health > 0 && !isBoss(m))?.lair ?? 0,
    swarm: Monster[] = [];
  for (let i = 0; i < count; ++i) {
    const a = hash01(town.world.seed(), beast.id, i, 0xb055) * Math.PI * 2,
      at = town.grid.nearestWalkable(add(beast.position, rotated(point(1.2 + 0.25 * Math.sqrt(i), 0), a)));
    const m = new Monster(town.nextMonster++, lair, at);
    m.raider = true;
    m.home = { ...at };
    m.prey = -1;
    m.health = siegeRaids.health;
    m.strength = siegeRaids.strength;
    m.bornAt = town.time;
    rankMonster(m, MonsterRank.Swarmer);
    town.beasts.push(m);
    swarm.push(m);
  }
  huntOdin(town, swarm);
  for (const m of swarm) planRaiderApproach(town, m);
  town.emit(CombatCue.Slam, beast.position, { creature: -1, radius: 1.4 });
}
/**
 * One tick of a boss's own pattern, before it walks or bites. True while the pattern holds it rooted (winding up a
 * slam), so the tick goes on to the next creature.
 */
export function bossStep(town: BossTown, beast: Monster): boolean {
  if (!experiment('bosses')) return false;
  const state = stateOf(town, beast);
  // After a load it is a raider like any other until it is told to hunt Odin again.
  if (!boundForOdin(beast)) huntOdin(town, [beast]);
  const share = beast.health / Math.max(1e-6, beast.vigor);
  // The skeleton king of the campaign calls the dead out of the ground as the Rime giant does.
  const calls = isRimeGiant(town, beast) || (stepsOn() && foeLook(town, beast).body === FoeBody.King);
  if (calls && !echoes.has(beast) && state.called < bossRules.calls.length && share <= bossRules.calls[state.called]) {
    ++state.called;
    call(town, beast);
  }
  // Surtr's own pattern beside the slam: a line of fire along the ground (`campaign-steps.ts`).
  if (isSurtr(beast)) surtrLine(town, beast);
  if (beast.windupUntil >= 0) {
    if (town.time < beast.windupUntil) return true;
    land(town, beast, state.center ?? beast.position);
    beast.windupUntil = -1;
    state.center = null;
    state.slamAt = town.time + bossRules.pause;
    return true;
  }
  if (town.time < state.slamAt) return false;
  const target = slamTarget(town, beast);
  if (!target) return false;
  state.center = { ...target.position };
  beast.path = [];
  beast.windupUntil = town.time + bossRules.windup;
  town.emit(CombatCue.Telegraph, state.center, { creature: beast.id, radius: bossRules.slamRadius, duration: bossRules.windup });
  return true;
}

/** A boss felled makes every card of the next offer that can be taken again rare: one `boss-boon` in `town.told`,
 * spent by that choice (`odin-perks.ts`). */
export const bossBoon = 'boss-boon';
