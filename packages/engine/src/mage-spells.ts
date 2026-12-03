// What a mage's spells leave on the enemies (the user, 2026-12-03: "Fire: damage over time (burning) / fireball"): a
// burn that hurts a little every beat for a few seconds, and a burning patch on the ground that sets alight what stands
// in it. Kept in memory only (a load puts every fire out) and deterministic: no roll, the beat is the clock's.
import { catchable } from './blow-area';
import { distance, type Point } from './geometry';
import { creaturesNear } from './nearby-units';
import { f32 as f } from './numeric';
import type { Monster, Person } from './person';
import type { CombatTown } from './town-monsters';

export const burnRules = {
  /** Seconds between two bites of a burn. */
  beat: 0.5,
  /** A burning patch sets alight what stands in it once a beat, at this share of the caster's blow a second. */
  patchBeat: 0.5,
};
interface Burn {
  /** Damage a second, the caster's (who is credited with a kill) and until when. */
  rate: number;
  by: Person;
  until: number;
  next: number;
}
interface Patch {
  at: Point;
  radius: number;
  rate: number;
  seconds: number;
  by: Person;
  from: number;
  until: number;
  next: number;
}
interface Fires {
  burns: Map<Monster, Burn>;
  patches: Patch[];
}
const fires = new WeakMap<CombatTown, Fires>();
function firesOf(town: CombatTown): Fires {
  let state = fires.get(town);
  if (!state) fires.set(town, (state = { burns: new Map(), patches: [] }));
  return state;
}
/**
 * Sets `m` burning: `rate` damage a second for `seconds`, credited to `by`. A burn already on it keeps the stronger rate
 * and the later end, so fire on fire refreshes rather than stacks.
 */
export function setBurning(town: CombatTown, m: Monster, rate: number, seconds: number, by: Person): void {
  if (rate <= 0 || seconds <= 0 || !catchable(m)) return;
  const state = firesOf(town), was = state.burns.get(m), until = town.time + seconds;
  if (was && was.until > town.time) {
    if (rate >= was.rate) {
      was.rate = rate;
      was.by = by;
    }
    was.until = Math.max(was.until, until);
    return;
  }
  state.burns.set(m, { rate, by, until, next: town.time + burnRules.beat });
}
/** Until when `m` burns (for the picture), or -1. */
export const burningUntil = (town: CombatTown, m: Monster): number => fires.get(town)?.burns.get(m)?.until ?? -1;
/** A patch of burning ground: what stands in it burns at `rate` a second for `seconds` after it steps out. */
export function lightPatch(town: CombatTown, at: Point, radius: number, lasts: number, rate: number, seconds: number, by: Person): void {
  firesOf(town).patches.push({ at: { ...at }, radius, rate, seconds, by, from: town.time, until: town.time + lasts, next: town.time });
}
/** The burning patches now, for the picture. */
export const burningPatches = (town: CombatTown): readonly Readonly<Patch>[] => fires.get(town)?.patches ?? [];
/** Spells' tally since the town was made, for the studies. */
export const spellTally = { burned: 0 };

/** Each tick: burns bite on their beat, patches set alight what stands in them, the spent ones go out. */
export function tickMageSpells(town: CombatTown): void {
  const state = fires.get(town);
  if (!state) return;
  if (state.patches.length) {
    for (const patch of state.patches) {
      if (town.time < patch.next) continue;
      patch.next = town.time + burnRules.patchBeat;
      for (const m of creaturesNear(town, patch.at, patch.radius))
        if (catchable(m) && (m.raider || m.angry) && distance(m.position, patch.at) <= patch.radius) setBurning(town, m, patch.rate, patch.seconds, patch.by);
    }
    state.patches = state.patches.filter((p) => p.until > town.time);
  }
  for (const [m, burn] of state.burns) {
    if (m.health <= 0 || !catchable(m)) {
      state.burns.delete(m);
      continue;
    }
    if (town.time >= burn.next - 1e-6) {
      burn.next += burnRules.beat;
      const bite = f(burn.rate * burnRules.beat);
      spellTally.burned += bite;
      town.hurtCreature(m, town.blowAgainst(m, bite), burn.by);
    }
    if (town.time >= burn.until - 1e-6) state.burns.delete(m);
  }
}
