// A debug start at the dawn of any day of the campaign (the user, 2026-12-02: "Minimise the tests. For gameplay, use
// small tests: since there are 9 rounds, make Debug mode → a starting point for each round, so testing goes faster.").
// One fixed set-up a day from a small table: the homes, a campfire and a store about the founding shore, the tree
// children of each kind, Odin's choices (his level is one more than they are, so no choice waits) and the stores. The
// same for the debug menu, the `?day=N` launch, the scripted players and the tests. Deterministic: no roll is made.
import { Structure } from './building-catalog';
import { point } from './geometry';
import { odinOf } from './odin-identity';
import { choosePerk } from './odin-perks';
import { makeSprout, TreeSpecies } from './sprouts';
import type { Town } from './town';
import type { UnitType } from './unit-types';

interface DaySetup {
  tents: number;
  stores: number;
  kids: Partial<Record<UnitType, number>>;
  /** Odin's choices made by this dawn, in order. */
  perks: readonly string[];
  wood: number;
  stone: number;
}
const opening = ['set:campfire', 'set:roads', 'set:yards', 'set:stores'];
/** The set-up of each day's dawn, 1 to 9. */
export const daySetups: readonly DaySetup[] = [
  { tents: 0, stores: 0, kids: {}, perks: [], wood: 0, stone: 0 },
  { tents: 1, stores: 0, kids: { worker: 5, warrior: 4 }, perks: opening.slice(0, 2), wood: 30, stone: 10 },
  { tents: 2, stores: 1, kids: { worker: 6, warrior: 6, archer: 3 }, perks: [...opening, 'type:archer'], wood: 60, stone: 30 },
  { tents: 3, stores: 1, kids: { worker: 6, warrior: 8, archer: 5 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more'], wood: 90, stone: 40 },
  { tents: 4, stores: 1, kids: { worker: 7, warrior: 9, archer: 6, mage: 3 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone'], wood: 120, stone: 60 },
  { tents: 5, stores: 2, kids: { worker: 7, warrior: 10, archer: 7, mage: 4 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone', 'units:archer', 'units:health'], wood: 150, stone: 80 },
  { tents: 6, stores: 2, kids: { worker: 8, warrior: 11, archer: 8, mage: 5, breaker: 3 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone', 'units:archer', 'units:health', 'type:breaker', 'units:warrior'], wood: 180, stone: 100 },
  { tents: 7, stores: 2, kids: { worker: 8, warrior: 12, archer: 9, mage: 6, breaker: 4 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone', 'units:archer', 'units:health', 'type:breaker', 'units:warrior', 'units:iron', 'units:mage'], wood: 210, stone: 120 },
  { tents: 8, stores: 3, kids: { worker: 9, warrior: 13, archer: 10, mage: 7, breaker: 5 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone', 'units:archer', 'units:health', 'type:breaker', 'units:warrior', 'units:iron', 'units:mage', 'units:breaker', 'units:health'], wood: 240, stone: 140 },
  { tents: 9, stores: 3, kids: { worker: 9, warrior: 14, archer: 11, mage: 8, breaker: 6 }, perks: [...opening, 'type:archer', 'units:warrior', 'life:more', 'type:mage', 'units:stone', 'units:archer', 'units:health', 'type:breaker', 'units:warrior', 'units:iron', 'units:mage', 'units:breaker', 'units:health', 'units:archer', 'units:warrior'], wood: 270, stone: 160 },
];
/** Stakes `kind` built and whole on the first free ground round the founding shore. */
function raise(town: Town, kind: Structure): boolean {
  const camp = town.world.camp();
  for (let r = 3; r < 16; ++r)
    for (let a = 0; a < 16; ++a) {
      const at = point(camp.x + Math.cos((a * Math.PI) / 8 + r) * r, camp.y + Math.sin((a * Math.PI) / 8 + r) * r * 0.8),
        { spot, check } = town.buildingSite(kind, at, 0);
      if (!check.ok || !town.place(kind, spot.center, spot.angle)) continue;
      const b = town.placed.at(-1)!;
      b.progress = 1;
      b.health = 1;
      return true;
    }
  return false;
}
/**
 * A new game turned into the dawn of day `day` (1 to 9): the set-up of that dawn, then the placement waits as at any
 * dawn (day 1: the first night's preparation). False for a day out of range or a town that is not new.
 */
export function startAtDay(town: Town, day: number): boolean {
  const setup = daySetups[day - 1], odin = odinOf(town);
  if (!setup || !odin || town.told.some((entry) => entry.startsWith('round:'))) return false;
  const made = setup.perks.filter((id) => choosePerk(town, id, false)).length;
  odin.level = 1 + made;
  odin.experience = 0;
  for (let i = 0; i < setup.tents; ++i) raise(town, Structure.Tent);
  if (day > 1) raise(town, Structure.Campfire);
  for (let i = 0; i < setup.stores; ++i) raise(town, Structure.Storehouse);
  town.completeConstruction();
  const at = odin.position;
  let n = 0;
  for (const [kind, count] of Object.entries(setup.kids) as [UnitType, number][])
    for (let i = 0; i < count; ++i, ++n)
      makeSprout(town, n % 2 ? TreeSpecies.RussetFir : TreeSpecies.GreenFir,
        town.grid.nearestWalkable(point(at.x + 1 + (n % 6) * 0.6, at.y + 1 + Math.floor(n / 6) * 0.6)), kind);
  const stock = town.stock();
  stock.wood += setup.wood;
  stock.stone += setup.stone;
  if (day > 1) town.told.push(`round:${day - 1}`);
  return true;
}
