// Leaping strike, a level card of the melee warriors (`units:leap`). The user, 2026-12-05: "Add to the melee units'
// skill upgrade cards: first attack = jump then strike. (When attacking a unit that is far away, it runs up and does a
// jumping downward-smash attack as its first [blow].)" A warrior that takes up a foe from afar runs at it as ever
// (`sprout-run.ts`); come within `leapFrom` it leaps, and its first blow is a smash landing on touchdown. The leap is the
// unit's swing (`swing.ts`), played and moved by the merged skills' machinery (`recordOpener` in `kind-skills.ts`) and
// drawn with their `leap`/`slam` clips. Deterministic and kept in memory only: a load forgets who is armed.
import { catchable, nearestCatchable } from './blow-area';
import { combatItem, attackReach } from './equipment';
import { distance, type Point } from './geometry';
import { castOf, recordOpener, reachable, type KindCast } from './kind-skills';
import { guards, nightRules, slotOf } from './night-roles';
import { perkCount } from './odin-perks';
import { firstRingSpot, seatWhereLanded } from './fighter-ring';
import type { Monster, Person } from './person';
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
  leapFrom: 1.6,
  leapLeast: 1,
  /** Seconds of the crouch and the flight (the contact on touchdown); the follow-through is cut at the contact, so its
   * next blow is ready at once (`after` is only the picture's settling, never kept as the swing). */
  /** Tiles short of the foe's middle it lands; 0 for its first-ring place. */
  stand: 0,
  wind: 0.06,
  go: 0.35,
  after: 0.2,
  /** Least seconds between two leaps of one unit. */
  gap: 4,
  /** By the card's level: the mark takes `power` of a clean blow, the others in the round about the landing (`round`
   * tiles, `most` in all) `splash` of the blow; from level 2 what it strikes reels `reel` s and is knocked back. */
  power: [1.5, 1.75, 2],
  splash: [0.4, 0.5, 0.6],
  round: [0.9, 0.9, 1.1],
  most: [5, 5, 6],
  reel: 0.45,
  /** For `brace` s after touchdown the leaper takes `braced` of what strikes it. */
  brace: 1.5,
  /** Whether the landing is kept as its place at the foe. */
  seat: 1,
  braced: 0.5,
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
  splash: number;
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
    // In the air it follows its mark, so it lands beside it, not where it stood.
    const cast = p.swing?.skill === 'opener' ? castOf(town, p) : undefined;
    if (cast && now < cast.contact && cast.foe !== undefined) {
      const mark = town.creatureTarget(cast.foe);
      if (mark && catchable(mark)) {
        const to = reachable(town, cast.from, landingSpot(p, mark, cast.from));
        if (inBounds(town, to)) cast.to = to;
      }
    }
    if (swinging(p, now)) {
      // A blow of its own, or a merged skill, opened the fight: no leap for this one.
      if (p.swing?.skill !== 'opener') memory.armed = false;
      continue;
    }
    if (!memory.armed || !foe || now < p.ready || now - memory.last < r.gap || gap > r.leapFrom || gap < r.leapLeast) continue;
    const to = reachable(town, p.position, landingSpot(p, foe));
    if (distance(p.position, to) < 0.4 || !inBounds(town, to)) continue;
    // A placed unit leaps only within its guard of its place.
    const slot = guards(town, p) ? slotOf(town, p.id) : undefined;
    if (slot && distance(to, slot.at) > nightRules.guard) continue;
    memory.armed = false;
    memory.last = now;
    ++leapOpenerTally.leaps;
    recordOpener(town, p, r.wind + r.go, r.go, r.after, to, r.round[level - 1], level, foe.id);
  }
}

/** Where a leap at `m` lands: `stand` tiles short of it, or, with `stand` 0, its first-ring place. */
function landingSpot(p: Person, m: Monster, from: Point = p.position): Point {
  const r = leapOpenerRules;
  if (!r.stand) return firstRingSpot(m, attackReach(p), from);
  const gap = distance(from, m.position) || 1, k = Math.max(0, gap - r.stand) / gap;
  return { x: from.x + (m.position.x - from.x) * k, y: from.y + (m.position.y - from.y) * k };
}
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
  braced.set(p, town.time + r.brace);
  // Its landing is its place at the foe, and its next blow is ready at once: the follow-through is cut here.
  if (leapOpenerRules.seat) seatWhereLanded(p, foe, attackReach(p), town.time);
  if (p.swing) p.swing.end = town.time;
  cast.end = town.time + r.after;
  p.ready = town.time;
  town.strike(p, foe, p.position, {
    power: r.power[level - 1], splash: r.splash[level - 1], round: r.round[level - 1], most: r.most[level - 1], reel: level >= 2 ? r.reel : 0,
  });
}
const braced = new WeakMap<Person, number>();
/** What a blow on `p` comes through at: a leaper just landed braces (`leapOpenerRules.braced`), else 1. */
export const leapBrace = (p: Person, now: number): number => ((braced.get(p) ?? -1) > now ? leapOpenerRules.braced : 1);
