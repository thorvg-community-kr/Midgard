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
/** Odin's levels gained a day: what the scripted player's honest campaign gains (about five a day since a level asks
 * more, 2026-12-03, the bosses' and the founding buildings' among them; it was twelve;
 * `studies/foe-families/campaign.ts`). */
export const dayLevels = 5;
/** Odin's choices in the order the set-ups make them, as his levels come; past the list, the rows that never run out.
 * Since the breaker became the maul warrior (2026-12-03) its choices are the warrior's. */
const endless = ['units:health', 'units:warrior', 'units:archer', 'units:mage', 'units:warrior', 'rune:might'];
const choices = [
  // Every fighting kind is open from the start since 2026-12-03; the kinds' strength rows stand where their opening was.
  'units:warrior', 'set:roads', 'set:yards',
  'set:stores', 'units:archer', 'units:warrior',
  'set:homes', 'life:more', 'units:mage',
  'units:stone', 'rune:might', 'units:archer',
  'units:health', 'units:warrior', 'set:training',
  'units:warrior', 'units:iron', 'rune:healing',
  'units:mage', 'units:warrior', 'units:health',
  'rune:might', 'units:archer', 'units:warrior',
  'units:mage', 'units:health',
  ...Array.from({ length: 100 }, (_, i) => endless[i % endless.length]),
];
/** Day `day`'s dawn: what days 1 to `day` - 1 have given (Odin at level 1 + `dayLevels` a day held). */
const chosen = (day: number): readonly string[] => choices.slice(0, dayLevels * (day - 1));
/** The set-up of each day's dawn, 1 to 9: a tent a day, so the room (`sproutRoom`) is 3 more each day, and the tree
 * children about nine in ten of it. */
export const daySetups: readonly DaySetup[] = [
  { tents: 0, stores: 0, kids: {}, perks: chosen(1), wood: 0, stone: 0 },
  { tents: 1, stores: 0, kids: { worker: 3, warrior: 6 }, perks: chosen(2), wood: 60, stone: 20 },
  { tents: 2, stores: 1, kids: { worker: 3, warrior: 6, archer: 3 }, perks: chosen(3), wood: 120, stone: 60 },
  { tents: 3, stores: 1, kids: { worker: 4, warrior: 7, archer: 4 }, perks: chosen(4), wood: 180, stone: 80 },
  { tents: 4, stores: 1, kids: { worker: 4, warrior: 7, archer: 4, mage: 3 }, perks: chosen(5), wood: 240, stone: 120 },
  { tents: 5, stores: 2, kids: { worker: 4, warrior: 8, archer: 5, mage: 3 }, perks: chosen(6), wood: 300, stone: 160 },
  { tents: 6, stores: 2, kids: { worker: 5, warrior: 10, archer: 5, mage: 3 }, perks: chosen(7), wood: 360, stone: 200 },
  { tents: 7, stores: 2, kids: { worker: 5, warrior: 12, archer: 5, mage: 4 }, perks: chosen(8), wood: 420, stone: 240 },
  { tents: 8, stores: 3, kids: { worker: 5, warrior: 13, archer: 6, mage: 4 }, perks: chosen(9), wood: 480, stone: 280 },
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
