// Leaping strike, a level card of the melee warriors (`units:leap`). The user, 2026-12-05: "Add to the melee units'
// skill upgrade cards: first attack = jump then strike. (When attacking a unit that is far away, it runs up and does a
// jumping downward-smash attack as its first [blow].)" A warrior that takes up a foe from afar runs at it as ever
// (`sprout-run.ts`); come within `leapFrom` it leaps, and its first blow is a smash landing on touchdown. The leap is the
// unit's swing (`swing.ts`), played and moved by the merged skills' machinery (`recordOpener` in `kind-skills.ts`) and
// drawn with their `leap`/`slam` clips. Deterministic and kept in memory only: a load forgets who is armed.
import { catchable, nearestCatchable } from './blow-area';
import { combatItem, attackReach } from './equipment';
import { distance, type Point } from './geometry';
import { recordOpener, reachable, type KindCast } from './kind-skills';
import { guards, nightRules, slotOf } from './night-roles';
import { perkCount } from './odin-perks';
import type { Person } from './person';
import { inBounds } from './play-area';
import { isTreeBorn } from './sprout-rules';
import { swinging, swingRules } from './swing';
import type { CombatTown } from './town-monsters';
import { unitTypeOf } from './unit-types';

export const leapOpenerRules = {
  /** Tiles a foe stands off when taken up, or when taken up after `quiet` seconds without a blow, to arm the leap; a
   * new foe taken up within `fresh` seconds of a blow never arms it, so a melee is not left by leaps. */
  far: 2.5,
  quiet: 3,
  fresh: 1.5,
  /** It leaps once its foe is within `leapFrom` and still past `leapLeast`. */
  leapFrom: 2.1,
  leapLeast: 1,
  /** Tiles short of the foe's middle it lands. */
  stand: 0.55,
  /** Seconds of the crouch, the flight (the contact on touchdown) and the follow-through. */
  wind: 0.12,
  go: 0.35,
  after: 0.3,
  /** Least seconds between two leaps of one unit. */
  gap: 4,
  /** The smash against its plain blow, by the card's level. */
  power: [1.5, 2, 2.5],
  /** From level 2 what it strikes reels this long and is knocked back as a club's blow knocks. */
  reel: 0.45,
  /** At level 3 the smash is a round about the landing whatever the weapon. */
  round: 0.9,
  roundMost: 5,
};
const melee = new Set(['sword', 'axe', 'spear', 'mace']);
interface Memory {
  foe: number;
  armed: boolean;
  last: number;
}
const memories = new WeakMap<CombatTown, Map<number, Memory>>();
/** Leaps begun, smashes landed and leaps that found nobody; for the studies. */
export const leapOpenerTally = { leaps: 0, landed: 0, missed: 0 };
/** The blow a landing makes: its power against the plain blow, its round's radius (0 for the weapon's own area), its reel. */
export interface OpenerBlow {
  power: number;
  round: number;
  most: number;
  reel: number;
}

/** Each tick: warriors with the card arm a leap when they take up a far foe, and leap once it is near enough. */
export function stepLeapOpeners(town: CombatTown): void {
  const level = Math.min(3, perkCount(town, 'units:leap'));
  if (level <= 0) {
    memories.delete(town);
    return;
  }
  let all = memories.get(town);
  if (!all) memories.set(town, (all = new Map()));
  const r = leapOpenerRules, now = town.time;
  for (const p of town.folk) {
    if (p.health <= 0 || p.inside || p.downedAt >= 0 || p.faction !== town.controlFaction || !isTreeBorn(p) || unitTypeOf(p) !== 'warrior' ||
      !melee.has(combatItem(p)?.visual ?? '')) continue;
    let memory = all.get(p.id);
    if (!memory) all.set(p.id, (memory = { foe: -1, armed: false, last: -Infinity }));
    const foe = p.foe >= 0 ? town.creatureTarget(p.foe) : null,
      gap = foe && catchable(foe) ? distance(p.position, foe.position) : Infinity;
    if (p.foe !== memory.foe) {
      memory.foe = p.foe;
      memory.armed = gap >= r.far && gap < Infinity && now - p.swingAt >= r.fresh;
    } else if (!memory.armed && gap >= r.far && gap < Infinity && now - p.swingAt >= r.quiet) memory.armed = true;
    if (swinging(p, now)) {
      // A blow of its own, or a merged skill, opened the fight: no leap for this one.
      if (p.swing?.skill !== 'opener') memory.armed = false;
      continue;
    }
    if (!memory.armed || !foe || now < p.ready || now - memory.last < r.gap || gap > r.leapFrom || gap < r.leapLeast) continue;
    const to = reachable(town, p.position, toward(p.position, foe.position, gap - r.stand));
    if (distance(p.position, to) < r.leapLeast - r.stand || !inBounds(town, to)) continue;
    // A placed unit leaps only within its guard of its place.
    const slot = guards(town, p) ? slotOf(town, p.id) : undefined;
    if (slot && distance(to, slot.at) > nightRules.guard) continue;
    memory.armed = false;
    memory.last = now;
    ++leapOpenerTally.leaps;
    recordOpener(town, p, r.wind + r.go, r.go, r.after, to, level >= 3 ? r.round : 0, level, foe.id);
  }
}
const toward = (from: Point, to: Point, length: number): Point => {
  const gap = distance(from, to) || 1;
  return { x: from.x + ((to.x - from.x) / gap) * length, y: from.y + ((to.y - from.y) / gap) * length };
};

/** A leap's touchdown: the smash lands on its foe if still within reach, else on the nearest within reach; else nothing. */
export function landOpener(town: CombatTown, p: Person, cast: KindCast): void {
  const r = leapOpenerRules, level = cast.level ?? 1, reach = attackReach(p) + swingRules.margin + 0.4,
    first = cast.foe !== undefined ? town.creatureTarget(cast.foe) : null,
    foe = first && catchable(first) && distance(first.position, p.position) <= reach ? first : nearestCatchable(town, p.position, reach);
  if (!foe) {
    ++leapOpenerTally.missed;
    return;
  }
  ++leapOpenerTally.landed;
  cast.touched.push({ ...foe.position });
  town.strike(p, foe, p.position, {
    power: r.power[level - 1], round: level >= 3 ? r.round : 0, most: r.roundMost, reel: level >= 2 ? r.reel : 0,
  });
}
