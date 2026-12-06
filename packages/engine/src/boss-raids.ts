// Bosses, an experiment behind the switch `bosses` (`experiments.ts`). The user, 2026-12-01: "Bosses appearing now and
// then (every 5 minutes?)". From minute 5, every 5 minutes, one boss walks in by the way in and goes for Odin, each
// stronger than the last, by turns of two figures that already exist: the Fragment of Ymir (the guardian, its
// rise-and-slam) and the Rime giant (the wide giant at full size). Each has patterns of its own the player answers by
// moving (`boss-patterns.ts`: marks that fill and then strike what is inside them), and the Rime giant also calls a
// swarm out of the ground round itself at two thirds and one third of its health. Felled, it
// gives Odin a level and makes every card of his next offer that can be taken again rare (`bossBoon`).
// A boss is a raider of the Guardian rank, its number kept in its saved level (`bossLevel` + its number), so it is
// still a boss after a load; its timers are transient.
import { CombatCue, MonsterRank } from './combat-events';
import { experiment } from './experiments';
import { point, rotated, add } from './geometry';
import { boundForOdin, huntOdin, planRaiderApproach } from './monster-navigation';
import { rankMonster } from './monster-ranks';
import { f32 as f, hash01 } from './numeric';
import { Monster, type Person } from './person';
import { bossPress } from './band-press';
import { gameMinutes, hardnessNow, outsideCap, siegeRaids } from './raid-progression';
import { sendRanks, type CombatTown } from './town-monsters';
import type { TownState } from './town-state';
import { isSurtr, stepBossHealth, stepBossWords, stepsOn, surtrLine } from './campaign-steps';
import { stepPatterns } from './boss-patterns';

export const bossRules = {
  /** The first boss sets out at minute `from`, then one every `every` minutes. */
  from: 5,
  every: 5,
  /** Its health at the first, and the factor for each boss after it. */
  health: 250,
  grow: 1.5,
  /** How much larger it stands than the guardian's own size among tree children, so it towers over Odin. */
  size: 1.5,
  /** Its bite against a plain raider's: 4 of the old raider's bite, kept as it was when the raiders' bite rose 7 times
   * (2026-12-06). */
  bite: 0.57,
  /** The slam: the mark's radius in tiles, how long it fills, the pause between slams and before the first, and how
   * far off it picks someone to slam. */
  slamRadius: 2.4,
  windup: 1.6,
  // At least five seconds between two patterns (the user, 2026-12-02: "the bosses use only their skills too much;
  // there must be at least 5 s before the next skill").
  pause: 7,
  first: 2.5,
  slamReach: 5,
  /** What a slam takes of Odin's health (more for each boss after the first, up to `odinMost`) and of a tree child's,
   * and how far it throws them. */
  odinShare: 0.3,
  odinGrow: 0.05,
  odinMost: 0.5,
  childShare: 0.12,
  throw: 1.6,
  /** The Rime giant calls a swarm at these shares of its health: `swarm` swarmers, `swarmGrow` more for each boss. */
  calls: [2 / 3, 1 / 3] as readonly number[],
  // A third of what it was (12 and 4) since each raider is worth about one tree child (2026-12-06).
  swarm: 4,
  swarmGrow: 1,
};
/** A boss's saved level is this plus its number, so a load knows it (stream raiders are 1, a champion 2). */
export const bossLevel = 10;
export const isBoss = (beast: Monster): boolean => beast.raider && beast.rank === MonsterRank.Guardian && beast.level >= bossLevel;
/** Which boss of the run `beast` is: 0 for the first. */
export const bossNumber = (beast: Monster): number => beast.level - bossLevel;
/** The boss due `minutes` into the game: 0 at `from`, one more every `every`; -1 before the first. */
export const bossSlot = (minutes: number): number =>
  minutes < bossRules.from ? -1 : Math.floor((minutes - bossRules.from) / bossRules.every);
/** Every second boss is the Rime giant, on any map: derived from its saved number, its figure the wide giant's of the
 * catalog (`lairKind`), never a hall's. */
const giantTurn = (slot: number): boolean => slot % 2 === 1 && !(stepsOn() && slot >= 2);
export const isRimeGiant = (beast: Monster): boolean => isBoss(beast) && giantTurn(bossNumber(beast));
export const bossName = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[0] ?? (isRimeGiant(beast) ? 'Rime giant' : 'Fragment of Ymir');
export const bossComes = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[1] ?? (isRimeGiant(beast) ? 'A rime giant comes.' : 'A fragment of Ymir comes.');
export const bossFalls = (town: TownState, beast: Monster): string =>
  stepBossWords(bossNumber(beast))?.[2] ??
  (isRimeGiant(beast) ? 'The rime giant has fallen. Odin grows stronger.' : 'The fragment of Ymir has fallen. Odin grows stronger.');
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
  // A boss stands outside the cap (`raidRoom`).
  if (slot < 0 || sent.get(town)! >= slot || bossAfield(town)) return false;
  const [boss] = sendRanks(town, gate, [MonsterRank.Guardian], true);
  if (!boss) return false;
  boss.brood = boss.id;
  // It walks in from out of every view: the guardian's figure has no climbing out of the ground.
  boss.bornAt = -1;
  boss.level = bossLevel + slot;
  // Later is harder for a boss as for every raider that sets out (`hardness`), besides its own growth.
  const grown = Math.pow(bossRules.grow, slot) * (town.combatField ? 1 : hardnessNow(town));
  // The campaign's later bosses are tougher by their step (`campaign-steps.ts`).
  boss.health = boss.vigor = f(bossRules.health * grown * stepBossHealth(slot) * (town.combatField ? 1 : bossPress(town)));
  boss.strength = f(siegeRaids.strength * bossRules.bite * grown);
  planRaiderApproach(town, boss);
  sent.set(town, slot);
  ++town.raidCount;
  town.notify(bossComes(town, boss));
  return true;
}

interface BossState {
  /** How many of its calls it has made. */
  called: number;
}
const states = new WeakMap<Monster, BossState>();
function stateOf(beast: Monster): BossState {
  let state = states.get(beast);
  if (!state) {
    // After a load it has made the calls its wounds have passed already.
    const share = beast.health / Math.max(1e-6, beast.vigor);
    states.set(beast, (state = { called: bossRules.calls.filter((at) => share <= at).length }));
  }
  return state;
}
interface BossTown extends CombatTown {
  strikeDown(p: Person, cause: string, notice?: string): void;
}
/** The Rime giant's call: a swarm climbs out of the ground round it and goes for Odin. */
function call(town: BossTown, beast: Monster): void {
  // What a boss calls stands outside the cap with it (`outsideCap`).
  const count = bossRules.swarm + bossRules.swarmGrow * bossNumber(beast);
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
    m.health = siegeRaids.health * siegeRaids.minionHealth;
    m.strength = siegeRaids.strength;
    m.bornAt = town.time;
    rankMonster(m, MonsterRank.Swarmer);
    outsideCap(m);
    town.beasts.push(m);
    swarm.push(m);
  }
  huntOdin(town, swarm);
  for (const m of swarm) planRaiderApproach(town, m);
  town.emit(CombatCue.Slam, beast.position, { creature: -1, radius: 1.4 });
}
/**
 * One tick of a boss's own patterns (`boss-patterns.ts`), before it walks or bites. True while a pattern holds it rooted
 * (winding up or charging), so the tick goes on to the next creature.
 */
export function bossStep(town: BossTown, beast: Monster): boolean {
  if (!experiment('bosses')) return false;
  const state = stateOf(beast);
  // After a load it is a raider like any other until it is told to hunt Odin again.
  if (!boundForOdin(beast)) huntOdin(town, [beast]);
  const share = beast.health / Math.max(1e-6, beast.vigor);
  // The Rime giant calls a swarm at its wounds; the skeleton king raises his dead as a pattern of his own.
  if (isRimeGiant(beast) && state.called < bossRules.calls.length && share <= bossRules.calls[state.called]) {
    ++state.called;
    call(town, beast);
  }
  // Surtr's line of fire keeps its own clock beside his patterns (`campaign-steps.ts`).
  if (isSurtr(beast)) surtrLine(town, beast);
  return stepPatterns(town, beast);
}

/** A boss felled makes every card of the next offer that can be taken again rare: one `boss-boon` in `town.told`,
 * spent by that choice (`odin-perks.ts`). */
export const bossBoon = 'boss-boon';
