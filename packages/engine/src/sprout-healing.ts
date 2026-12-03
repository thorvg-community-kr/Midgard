// The healer's mend (`kind-varieties.ts`). A tree child otherwise mends only by resting at its home or a campfire
// (`after-fight.ts`); a healer is the one exception the user asked for on 2026-12-03 ("a fire/lightning mage, a
// water/ice mage, and a healer"). On its own cooldown, between its faint bolts, it mends the most wounded near it (Odin a
// little), a few a cast, never while a foe stands at its side or it runs. Nothing is saved: a load forgets cooldowns.
import { CombatCue } from './combat-events';
import { combatItem } from './equipment';
import { sameFaction } from './faction';
import { creaturesNear, within, woundedNear } from './nearby-units';
import { f32 } from './numeric';
import { isOdin } from './odin-identity';
import { Activity, type Person } from './person';
import { isHealer } from './kind-varieties';
import { isTreeBorn, sproutCombatRules, sproutTier } from './sprout-rules';
import { beginSwing, swinging } from './swing';
import type { TownState } from './town-state';

const heal = sproutCombatRules.heal;
/** A foe this near the healer (tiles) keeps it from mending. */
const pressed = 0.9;
const readyAt = new WeakMap<Person, number>();
/** Health given back, for the studies. */
export const healTally = { mended: 0, casts: 0 };

const canMend = (town: TownState, caster: Person, ally: Person): boolean =>
  ally.health > 0 && ally.health < heal.below && ally.downedAt < 0 && !ally.inside && !ally.crossingDoorway() &&
  ally.activity !== Activity.Leaving && sameFaction(caster, ally) && (isTreeBorn(ally) || isOdin(ally)) &&
  within(caster.position, ally.position, heal.reach) && town.grid.clear(caster.position, ally.position, Infinity, true);

/** The wounded a healer would mend now, the most wounded first. */
function woundedFor(town: TownState, healer: Person): Person[] {
  return woundedNear(town, healer.position, heal.reach)
    .filter((ally) => canMend(town, healer, ally))
    .sort((a, b) => a.health - b.health || a.id - b.id);
}

/** A healer whose mend is ready begins it on the most wounded near it. True when it has begun. */
export function tryHealing(town: TownState, healer: Person): boolean {
  if (!isTreeBorn(healer) || healer.health <= 0 || healer.inside || healer.activity === Activity.Leaving ||
    town.time < healer.ready || swinging(healer, town.time) || (readyAt.get(healer) ?? -Infinity) > town.time ||
    town.band.called.includes(healer.id) || combatItem(healer)?.visual !== 'staff' || !isHealer(town, healer)) return false;
  // Not while it runs (a disengage, a call) or a foe stands at its side.
  if (healer.moving() && healer.activity === Activity.Fighting) return false;
  for (const m of creaturesNear(town, healer.position, pressed)) if (m.health > 0 && m.animal === null) return false;
  const first = woundedFor(town, healer)[0];
  if (!first) {
    readyAt.set(healer, town.time + 0.25);
    return false;
  }
  healer.path = [];
  beginSwing(town, healer, { ally: first }, false);
  readyAt.set(healer, town.time + heal.interval);
  return true;
}

/** A mend thrown from a healer to one it mends: it lands, and mends, a flight later (the user, 2026-12-03: "I'd like
 * them to be thrown/flown rather than falling from above"). */
export interface HealFlight {
  healer: number;
  ally: Person;
  from: { x: number; y: number };
  loosed: number;
  lands: number;
  share: number;
}
/** Tiles a second a mend flies. */
export const healSpeed = 7;
const flights = new WeakMap<TownState, HealFlight[]>();
/** The mends in flight, for the picture. */
export const healFlights = (town: TownState): readonly HealFlight[] => flights.get(town) ?? [];

/** The mend is thrown at the cast's contact: to the one it was cast at first, then the most wounded, a few a cast. */
export function landHeal(town: TownState, healer: Person, ally: Person | null): boolean {
  const trained = !!healer.unitStats?.heal,
    most = heal.most + (sproutTier(healer) - 1) + (trained ? 1 : 0),
    share = heal.share * (trained ? heal.trained : 1),
    rest = woundedFor(town, healer).filter((p) => p !== ally),
    mended = (ally && canMend(town, healer, ally) ? [ally, ...rest] : rest).slice(0, most);
  let list = flights.get(town);
  if (!list) flights.set(town, (list = []));
  for (const p of mended) {
    const flight = Math.max(2, Math.ceil((Math.hypot(p.position.x - healer.position.x, p.position.y - healer.position.y) / healSpeed) * 60)) / 60;
    list.push({ healer: healer.id, ally: p, from: { ...healer.position }, loosed: town.time, lands: town.time + flight, share });
  }
  if (mended.length) ++healTally.casts;
  return mended.length > 0;
}
/** Each tick: the mends whose flight is over mend the one they were thrown to, if it still stands. */
export function landHealFlights(town: TownState): void {
  const list = flights.get(town);
  if (!list?.length) return;
  let kept = 0;
  for (const f of list) {
    if (town.time < f.lands - 1e-6) {
      list[kept++] = f;
      continue;
    }
    const p = f.ally;
    if (p.health <= 0 || p.downedAt >= 0 || p.inside) continue;
    const before = p.health;
    p.health = f32(Math.min(1, before + f.share * (isOdin(p) ? heal.odin : 1)));
    healTally.mended += p.health - before;
    town.emit(CombatCue.SproutHeal, p.position, { person: p.id, amount: Math.round((p.health - before) * 100) });
  }
  list.length = kept;
}
