import type { TownState } from './town-state';
import type { Person } from './person';
import { isOdin } from './odin-identity';
import { isTreeBorn } from './sprout-rules';
import { unitTypeOf, type UnitType } from './unit-types';

// What each of Odin's side has done: enemies felled and harm dealt, by unit and by kind, this day and in all, so the
// player can see what a unit or an upgrade is worth. Memory only, never saved: a load starts it at zero.

export type DeedKind = UnitType | 'odin' | 'other';
export interface Deeds {
  felled: number;
  damage: number;
}
export interface UnitDeeds {
  day: Deeds;
  all: Deeds;
}
/** One day's account as it stood when it was closed (`closeDay`) or as it stands now. */
export interface DayAccount {
  day: number;
  kinds: Map<DeedKind, Deeds>;
  /** The unit that felled most this day: its id and count. */
  best: { id: number; felled: number } | null;
  /** Living fighters (not workers, not Odin) at the day's end. */
  fighters: number;
}
/** Felled counts that earn a tree child's marks: one, two, three gilt chevrons. */
export const veteranRules = { marks: [5, 15, 40] as readonly number[] };
export const marksFor = (felled: number): number => veteranRules.marks.filter((n) => felled >= n).length;

interface Ledger {
  units: Map<number, UnitDeeds>;
  kinds: Map<DeedKind, Deeds>;
  day: number;
  last: DayAccount | null;
}
const ledgers = new WeakMap<TownState, Ledger>();
const ledger = (town: TownState): Ledger => {
  let l = ledgers.get(town);
  if (!l) ledgers.set(town, (l = { units: new Map(), kinds: new Map(), day: 0, last: null }));
  return l;
};
const blank = (): Deeds => ({ felled: 0, damage: 0 });

export const deedKind = (p: Person | null): DeedKind => (!p ? 'other' : isOdin(p) ? 'odin' : isTreeBorn(p) ? unitTypeOf(p) : 'other');

function entry(l: Ledger, id: number): UnitDeeds {
  let u = l.units.get(id);
  if (!u) l.units.set(id, (u = { day: blank(), all: blank() }));
  return u;
}
function kindRow(l: Ledger, kind: DeedKind): Deeds {
  let k = l.kinds.get(kind);
  if (!k) l.kinds.set(kind, (k = blank()));
  return k;
}
/** Harm `by` dealt an enemy (only what the enemy had left). */
export function noteHarm(town: TownState, by: Person | null, damage: number): void {
  if (!(damage > 0)) return;
  const l = ledger(town);
  kindRow(l, deedKind(by)).damage += damage;
  if (!by) return;
  const u = entry(l, by.id);
  u.day.damage += damage;
  u.all.damage += damage;
}
/** An enemy felled by `by`. */
export function noteFelled(town: TownState, by: Person | null): void {
  const l = ledger(town);
  ++kindRow(l, deedKind(by)).felled;
  if (!by) return;
  const u = entry(l, by.id);
  ++u.day.felled;
  ++u.all.felled;
}
/** A merge: the keeper takes on what the ones drawn into it did. */
export function foldDeeds(town: TownState, keeper: number, absorbed: readonly number[]): void {
  const l = ledger(town), k = entry(l, keeper);
  for (const id of absorbed) {
    const u = l.units.get(id);
    if (!u) continue;
    k.day.felled += u.day.felled;
    k.day.damage += u.day.damage;
    k.all.felled += u.all.felled;
    k.all.damage += u.all.damage;
    l.units.delete(id);
  }
}
export const deedsOf = (town: TownState, id: number): UnitDeeds | null => ledgers.get(town)?.units.get(id) ?? null;
export const kindDeeds = (town: TownState, kind: DeedKind): Deeds => ledgers.get(town)?.kinds.get(kind) ?? blank();

const livingFighters = (town: TownState): number =>
  town.people().filter((p) => p.health > 0 && isTreeBorn(p) && !isOdin(p) && unitTypeOf(p) !== 'worker').length;

/** The account of the day so far. */
export function dayAccount(town: TownState): DayAccount {
  const l = ledger(town);
  let best: DayAccount['best'] = null;
  for (const [id, u] of l.units) {
    if (u.day.felled <= 0 || (best && u.day.felled <= best.felled)) continue;
    const p = town.person(id);
    if (p && p.health > 0 && !isOdin(p)) best = { id, felled: u.day.felled };
  }
  return { day: l.day, kinds: new Map([...l.kinds].map(([k, d]) => [k, { ...d }])), best, fighters: livingFighters(town) };
}
/** The account of the last day closed, for comparing with the one being fought. */
export const lastDayAccount = (town: TownState): DayAccount | null => ledgers.get(town)?.last ?? null;
/** Closes the day at its dawn: the day's part is kept as the last account and starts again at zero. */
export function closeDay(town: TownState, day: number): void {
  const l = ledger(town);
  if (l.day > 0 || l.kinds.size > 0) l.last = dayAccount(town);
  l.kinds.clear();
  l.day = day;
  for (const [id, u] of l.units) {
    const p = town.person(id);
    if (!p || p.health <= 0) l.units.delete(id);
    else u.day = blank();
  }
}
