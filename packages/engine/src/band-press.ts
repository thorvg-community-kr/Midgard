// The campaign's raiders follow the band's strength (2026-12-06): the outcome of a day was ruled by how strong the band
// stood at its dawn, which depends on the path taken (merged tree children take one place of room), so fixed numbers a
// day could not keep every day near the same danger. At a day's first muster the fighting tree children's strength is
// measured against what a band of that day is expected to hold, and the day's raiders (and, less, its boss) are made
// tougher or frailer by that ratio to a power under one, so that growing stronger is still felt. Derived and kept in
// memory for the day only; a load recomputes it from the state then.
import { roundReached } from './battle-state';
import { stepsOn } from './campaign-steps';
import { attackDamage } from './equipment';
import { odinOf } from './odin-identity';
import { swingInterval } from './swing';
import { isFighterType } from './unit-types';
import type { TownState } from './town-state';

export const bandPressRules = {
  /** Off since 2026-12-06 (the user: "however many units I add or upgrade, their effect cannot be seen"): raiders
   * that toughen with the band's strength cancel every unit made and every card taken, so the days keep their own
   * fixed numbers (`dayPress`) and a stronger band simply wins harder. */
  on: false,
  /** The expected band power at each day's dawn, day 1 first (`bandPower`: the geometric mean of the scripted player's dawns on seed 455 over four runs, Odin included). */
  expected: [13, 15, 18, 44, 60, 85, 160, 240, 270] as number[],
  /** Raiders' health goes as (power / expected) to this power, under one so that growing stronger is still felt; never their
   * bite past their own (`musterRanks`). */
  k: 0.8,
  /** A boss's health goes as the raiders' factor to this power. */
  boss: 0.5,
  /** A band that lost its fighters is eased, never below this. */
  least: 0.75,
  /** A band above the day's expectation meets more raiders at once: the day's floor afield goes as the root of the
   * press (never below the day's own), up to the cap (`siegeRaids.mostRaiders`). */
  fill: 0.5,
  most: 2.5,
};
/** The fighting tree children's and Odin's strength: the root of their blows a second times their health, so it grows as their count. */
export function bandPower(town: TownState): number {
  let dps = 0, health = 0;
  for (const p of town.folk) {
    if (p.health <= 0 || !isFighterType(p)) continue;
    dps += attackDamage(p) / swingInterval(p, town);
    health += p.vitalityMultiplier();
  }
  // Odin fights in it too: late his own level carries a thin band.
  const odin = odinOf(town);
  if (odin && odin.health > 0) {
    dps += attackDamage(odin) / swingInterval(odin, town);
    health += odin.vitalityMultiplier();
  }
  return Math.sqrt(dps * health);
}
/** (power / expected)^k clamped; 1 off the campaign or on the Combat Simulator's field. */
export function pressFor(power: number, day: number): number {
  const expected = bandPressRules.expected[Math.min(bandPressRules.expected.length, Math.max(1, day)) - 1];
  if (!(expected > 0) || !(power > 0)) return bandPressRules.least;
  return Math.min(bandPressRules.most, Math.max(bandPressRules.least, (power / expected) ** bandPressRules.k));
}
const kept = new WeakMap<TownState, { day: number; press: number }>();
/** The day's factor on its raiders' health, measured once a day (at its first muster). */
export function bandPress(town: TownState): number {
  if (!bandPressRules.on || !stepsOn() || town.combatField) return 1;
  const day = roundReached(town), was = kept.get(town);
  if (was && was.day === day) return was.press;
  const press = pressFor(bandPower(town), day);
  kept.set(town, { day, press });
  return press;
}
/** A boss's share of the day's factor. */
export const bossPress = (town: TownState): number => bandPress(town) ** bandPressRules.boss;
/** The share of the day's floor afield this band meets (`fillFor` in `raid-rounds.ts`). */
export const bandFill = (town: TownState): number => Math.max(1, bandPress(town)) ** bandPressRules.fill;
