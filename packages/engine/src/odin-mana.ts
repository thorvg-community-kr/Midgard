// Odin's mana. The user, 2026-11-29: "And make Give life consume mana. Whenever mana is used, show a bar beside Odin
// so it shows how much has been used. Mana recovers when enemies are defeated (set the recovery small)." On 2026-11-30:
// "And make mana increase over time, and as an upgrade add something like mana +1 per second" ("per second, not per hour").
// Saved as what he has spent in his own `purse`, which nothing else of his reads (Odin is paid no wages): 0 is full,
// so a new game and a converted save begin full, and a larger maximum fills what it adds.
import { experiment } from './experiments';
import { runeLevel, runeRules } from './odin-runes';
import { odinDials } from './odin-dials';
import { odinOf } from './odin-identity';
import { perkCount } from './odin-perks';
import type { Person } from './person';
import type { TownState } from './town-state';

export const manaRules = {
  /** Odin's mana with no choices made. */
  most: 100,
  /** What one Give life costs, whatever the number of tree children it makes: five trees from full. */
  giveLife: 20,
  /** Given back for each enemy Odin kills, or a tree child kills within `sproutRules.odinLearns` of him. */
  perKill: 2,
  /** Given back each second of the game's clock. */
  perSecond: 1,
  /** What a "Deeper well" choice adds to the maximum, "Mana from the fallen" to each kill and "Welling mana" to each second. */
  mostPerk: 40,
  killPerk: 1,
  secondPerk: 1,
};
/** The numbers in play: the settings' dials over `manaRules`. */
// With the rounds on Give life is free (`battle-state.ts`): room, trees and the night's time limit it.
export const giveLifeCost = (): number => (experiment('rounds') ? 0 : odinDials().giveLife ?? manaRules.giveLife);
export const manaPerKill = (): number => odinDials().perKill ?? manaRules.perKill;
export const manaMost = (town: TownState): number =>
  (odinDials().most ?? manaRules.most) + manaRules.mostPerk * runeLevel(town, 'rune:mana');
export const manaPerSecond = (town: TownState): number =>
  (odinDials().perSecond ?? manaRules.perSecond) + manaRules.secondPerk * Math.min(runeRules.flowMost, runeLevel(town, 'rune:mana'));
const spent = (odin: Person): number => Math.max(0, odin.purse);
/** Odin's mana now. */
export function odinMana(town: TownState): number {
  const odin = odinOf(town);
  return odin ? Math.max(0, manaMost(town) - spent(odin)) : 0;
}
/** The last change, for the bar beside Odin: what he had, what he has and when. Not saved. */
export interface ManaChange {
  at: number;
  before: number;
  after: number;
}
const changes = new WeakMap<TownState, ManaChange>();
export const lastManaChange = (town: TownState): ManaChange | null => changes.get(town) ?? null;
function set(town: TownState, odin: Person, mana: number, shown = true): void {
  const most = manaMost(town),
    before = odinMana(town),
    after = Math.max(0, Math.min(most, Math.round(mana)));
  if (after === before) return;
  odin.purse = most - after;
  if (!shown) return;
  const last = changes.get(town);
  // Changes close together read as one: the bar keeps where it began.
  changes.set(town, { at: town.time, before: last && town.time - last.at < 1.5 ? last.before : before, after });
}
export const enoughMana = (town: TownState): boolean => odinMana(town) >= giveLifeCost();
/** Spends one Give life's mana; false, and nothing spent, without enough. */
export function spendGiveLife(town: TownState): boolean {
  const odin = odinOf(town);
  if (!odin || !enoughMana(town)) return false;
  set(town, odin, odinMana(town) - giveLifeCost());
  return true;
}
/** A level gained fills Odin's mana (the user, 2026-11-29: "When he levels up, fill the mana completely"). */
export function refillMana(town: TownState): void {
  const odin = odinOf(town);
  if (odin) set(town, odin, manaMost(town));
}
/** An enemy has fallen to Odin or near him: a little comes back. */
export function manaFromKill(town: TownState): void {
  // With the rounds on mana comes back only with time.
  if (experiment('rounds')) return;
  const odin = odinOf(town);
  if (odin) set(town, odin, odinMana(town) + manaPerKill() + manaRules.killPerk * runeLevel(town, 'rune:mana'));
}
/**
 * Mana comes back with the game's clock: a whole point each time a `manaPerSecond`th of a second passes between `from`
 * and `to`, counted from the clock itself so that nothing new is saved. Quiet, so the bar beside Odin does not stand there
 * all the time; it shows only when another Give life's worth has come back.
 */
export function regainMana(town: TownState, from: number, to: number): void {
  const odin = odinOf(town),
    rate = manaPerSecond(town);
  if (!odin || rate <= 0 || spent(odin) <= 0) return;
  const back = Math.floor(to * rate) - Math.floor(from * rate);
  if (back <= 0) return;
  const before = odinMana(town),
    after = Math.min(manaMost(town), before + back),
    cost = giveLifeCost();
  set(town, odin, after, cost > 0 && Math.floor(after / cost) > Math.floor(before / cost));
}
