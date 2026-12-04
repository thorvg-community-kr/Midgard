// Odin's choices as he grows. The user, 2026-11-29: "every time Odin levels up he chooses one (one of three, one can be
// swapped): strengthen units, or add the skill to make warriors, or add the skill to make mages, strengthen units, open
// a certain building ... And 'unit creation +1', so that making units gives more at once. And Odin's movement speed
// up, Odin's attack up, and so on."
// Every choice is one `perk:<id>` in `town.told`, in the order chosen (twice taken, twice there); a swap of the
// offer waiting is one `perk-swap:<card>` until the choice is made, and a rare card taken one `perk-twice:<id>` beside
// its `perk:<id>`. Nothing more is saved.
import { buildingSets, earlierSettlement, fireGiven, foundingSets, setMembers, setOpen } from './building-sets';
import { giveRoadShovel } from './equipment';
import { hash01 } from './numeric';
import { masteryRules } from './masteries';
import { runeLevel, runeRules, runes } from './odin-runes';
import { bossBoon } from './boss-raids';
import { experiment } from './experiments';
import { odinSkillRows } from './odin-skill-rows';
import { aesirDue, aesirOffer, takeAesir, type AesirCost } from './aesir';
import type { Town } from './town';
import { odinOf } from './odin-identity';
import type { Person } from './person';
import { isTreeBorn, rangeRules, sproutRules, type OdinBoost, type SproutStats } from './sprout-rules';
import { treeBornGame, treeGivesNotice } from './sprouts';
import type { TownState } from './town-state';
import { raiseGear, restoreBirthGear } from './sprout-gear';
import { mergeRules, riseUp, sproutTier } from './sprout-merge';
import { meleeUnitTypes, typeStats, unitType, unitTypeOf, unitTypes, type UnitType } from './unit-types';

export type PerkKind = 'type' | 'life' | 'units' | 'odin' | 'mana' | 'land' | 'set' | 'odinskill' | 'rune' | 'aesir';
export interface PerkSpec {
  id: string;
  kind: PerkKind;
  /** The card's name and its one line, in plain words. */
  name: string;
  line: string;
  /** How many times it can be chosen. */
  most: number;
  /** Other choices it waits for. */
  requires?: readonly string[];
  /** At least one of these choices must already be taken. */
  requiresAny?: readonly string[];
  /** On a card of an offer: a rare card, which counts as the row chosen twice. */
  rare?: boolean;
  /** A mastery: offered only once this row has been chosen `masteryRules.after` times (`masteries.ts`). */
  mastery?: string;
  /** A card of the Æsir (`aesir.ts`): what it costs from the stores. */
  cost?: AesirCost;
}
const perk = (id: string, name: string, line: string, most = 1, requires?: readonly string[]): PerkSpec => ({
  id,
  kind: id.slice(0, id.indexOf(':')) as PerkKind,
  name,
  line,
  most,
  requires,
});
const meleeTraining = meleeUnitTypes.map(type => 'type:' + type);
/** The breaker's rows (an older save's), and the warrior's row each now counts toward; `type:breaker` toward none, since
 * warriors are open from the start: it stands as a choice made. The user, 2026-12-03: "let the breaker go in as a
 * warrior too". */
export const breakerRows: Readonly<Record<string, string | null>> = {
  'type:breaker': null,
  'units:breaker': 'units:warrior',
  'units:skill-breaker': 'units:skill-warrior',
  'units:tough-breaker': 'units:tough-warrior',
  'units:pace-breaker': 'units:pace-warrior',
  'units:quick-breaker': 'units:quick-warrior',
};
/** The breaker's row that counts toward `id`, if any. */
const breakerOf = (id: string): string | undefined => Object.keys(breakerRows).find((old) => breakerRows[old] === id);
/** A strengthening row can be chosen again and again: Odin levels every few seconds all game (the user, 2026-11-30). */
const endless = Infinity;
/** The rows that do not come from the building sets. */
export const perkCatalog: readonly PerkSpec[] = [
  perk('type:warrior', 'Warriors', 'Tree children can be born as warriors with a sword, an axe, a spear or a maul.'),
  perk('type:archer', 'Archers', 'Tree children can be born as archers with a bow. They shoot from behind the others.'),
  perk('type:mage', 'Mages', 'Tree children can be born as mages with a staff. Its bolts burst among the foes.'),
  perk('life:more', 'One more from each tree', 'Every tree Odin gives life gives one more tree child.', sproutRules.mostPerTree - 1),
  // Bought only at the training ground (`training-ground.ts`), never on a card.
  perk('units:health', 'Health', 'Every tree child can take more blows.', endless),
  perk('units:blow', 'Attack', 'Every tree child strikes harder.', endless),
  perk('units:pace', 'Speed', 'Every tree child walks and runs faster.', endless),
  perk('units:work', 'Busy workers', 'Workers fell, mine, build and lay roads faster.', endless),
  perk('units:warrior', 'Stronger warriors', 'Warriors take more blows and strike harder.', endless, ['type:warrior']),
  perk('units:archer', 'Stronger archers', 'Archers take more blows and shoot harder.', endless, ['type:archer']),
  perk('units:mage', 'Stronger mages', 'Mages take more blows and their bolts strike harder.', endless, ['type:mage']),
  { ...perk('units:shields', 'Shield training', 'Warriors raise shields that halve damage from hits that get through.'), requiresAny: meleeTraining },
  { ...perk('units:sweeps', 'Wider sweeps', "Swords, axes and clubs catch more of the enemies round the blow.", 3), requiresAny: meleeTraining },
  // The user, 2026-12-05: "first attack = jump then strike" (`leap-opener.ts`).
  { ...perk('units:leap', 'Leaping strike', 'Warriors open a fight by leaping onto a far enemy and smashing down.', 3), requiresAny: meleeTraining },
  perk('units:thrust', 'Longer thrusts', 'A spear runs through more of the enemies behind its first.', 2, ['type:warrior']),
  perk('units:burst', 'Wider bursts', "Mages' bolts burst over more of the enemies round them.", 2, ['type:mage']),
  perk('units:arrows', 'Scattering arrows', "Archers' arrows catch more of the enemies where they land.", 2, ['type:archer']),
  // The user, 2026-12-05: "our ranged units, through a range upgrade card, after upgrading to level 3, equal to the enemy".
  { ...perk('units:reach', 'Longer reach', 'Archers and mages shoot from farther away.', rangeRules.levels), requiresAny: ['type:archer', 'type:mage'] },
  perk('units:chain', 'Forked bolts', 'Mages can send a bolt jumping to two enemies outside the blast.', 1, ['type:mage']),
  // A common spell of every mage (`kind-skills.ts`): the user, 2026-12-03, "I'd like there to be common spells too."
  perk('units:ward', 'Rune ward', 'Mages throw a rune to a hurt ally in a fight; it takes the worst of the next blow.', 3, ['type:mage']),
  perk('units:healing', 'Mending light', 'Healers mend more, and one more of the wounded at a time.', 1, ['type:mage']),
  // Born tiers (`bornTier` in `sprouts.ts`): the user, 2026-12-02, "+10% chance a unit is born at size step 2 ... +5%
  // chance a unit is born at size step 3".
  perk('units:born-2', 'Stout births', 'Now and then a tree child is born already merged once.', 5),
  perk('units:born-3', 'Mighty births', 'Now and then a tree child is born already merged twice.', 3),
  // Disengage (`ranged-disengage.ts`): the user, 2026-12-02, "Ranged units: when they are attacked in melee, have them
  // open distance, by running. Make this a skill, and make it appear on the cards".
  // The user, 2026-12-02: "Level-up → strengthen 10% of the current units → size up." (`riseUp` in `sprout-merge.ts`)
  perk('units:rise', 'Rise up', 'A tenth of your tree children grow a size.', endless),
  perk('units:disengage-archer', 'Disengage', 'Archers struck up close run back a way and shoot again.', 5, ['type:archer']),
  perk('units:disengage-mage', 'Disengage', 'Mages struck up close run back a way and cast again.', 5, ['type:mage']),
  // Self-defence for workers (`worker-self-defence.ts`): the user, 2026-12-04.
  perk('units:workers-fight', 'Workers fight back', 'Workers strike foes that come near them, lightly, and go back to work.'),
  perk('units:stone', 'Stone gear', 'Tree children are born with stone weapons and tools, and those living now get them too.'),
  perk('units:iron', 'Iron gear', 'Tree children are born with iron weapons and tools, and those living now get them too.', 1, ['units:stone']),
  // Drills of the merged tree children's skills (`kind-skills.ts`): cards while merging and the kind skills are on.
  perk('units:skill-worker', "Workers' drill", "Merged workers' skills come more often and work harder.", 5),
  perk('units:skill-warrior', "Warriors' drill", "Merged warriors' skills come more often and strike harder.", 5, ['type:warrior']),
  perk('units:skill-archer', "Archers' drill", "Merged archers' skills come more often and strike harder.", 5, ['type:archer']),
  perk('units:skill-mage', "Mages' drill", "Merged mages' skills come more often and strike harder.", 5, ['type:mage']),
  // Odin's own upgrades are runes (the user, 2026-12-02; `odin-runes.ts`): the plain `odin:` and `mana:` rows of before
  // are their members, still counted from older saves.
  ...runes.map((rune) => perk(rune.id, rune.name, rune.line, rune.most)),
  // The rows the runes took over: never offered any more, kept so a choice of them (an older save's) still reads.
  perk('odin:pace', 'Swift Odin', 'Odin walks faster.', 3),
  perk('odin:blow', "Odin's might", "Odin's spear strikes harder.", endless),
  perk('odin:health', "Odin's endurance", 'Odin can take more blows.', endless),
  perk('odin:work', "Odin's hands", 'Odin fells, mines and builds faster.', 2),
  perk('odin:reach', "Odin's eye", "Odin's Act finds work and foes farther off.", 2),
  perk('odin:spear', "Gungnir's reach", "Odin's spear reaches farther and runs through more enemies.", 2),
  perk('odin:pull', "Odin's pull", 'Odin draws in resources from farther away.', 6),
  perk('mana:most', 'Deeper well', 'Odin can hold more mana.', endless),
  perk('mana:kill', 'Mana from the fallen', 'Every enemy that falls near Odin gives back more mana.', endless),
  perk('mana:flow', 'Welling mana', 'One more mana comes back to Odin every second.', 3),
  // The user, 2026-11-30: "Add to the upgrade items → resource generation speed increase." (`shoreRenewal`)
  perk('land:renew', 'Quickening land', 'Trees and rocks grow back faster.', endless),
  // Masteries (`masteries.ts`): each changes how a kind fights, once its strength has been chosen a few times.
  { ...perk('units:master-warrior', 'Shield wall', "A warrior's shield turns the first blow of every fight.", 1, ['type:warrior', 'units:shields']), mastery: 'units:warrior' },
  { ...perk('units:master-archer', 'Twin arrows', 'Archers loose two arrows at a time, at two marks.', 1, ['type:archer']), mastery: 'units:archer' },
  { ...perk('units:master-mage', 'Frost bolts', "What a mage's bolt strikes is chilled: an ice mage's deeply, the others' lightly.", 1, ['type:mage']), mastery: 'units:mage' },
  // The maul warrior's mastery keeps the breaker's id, so an older save's choice of it still counts (`masteries.ts`).
  { ...perk('units:master-breaker', 'Crushing blows', "A maul warrior's blow knocks enemies farther back and keeps them reeling longer.", 1, ['type:warrior']), mastery: 'units:warrior' },
  // Odin's own skills, an experiment behind `odinSkills` (`odin-skills.ts`): each casts by itself.
  ...odinSkillRows.map(([id, name, line, most]) => perk(id, name, line, most)),
  // Endless rows of each kind, so a late offer has many to draw from (the user, 2026-12-02: "Let's increase the number
  // of possible cards to choose from in the late game.").
  ...unitTypes.flatMap(({ id, name }) => {
    const needs = id === 'worker' ? undefined : ['type:' + id];
    return [
      perk('units:tough-' + id, `Tough ${name.toLowerCase()}s`, `${name}s can take more blows.`, endless, needs),
      perk('units:pace-' + id, `Fleet ${name.toLowerCase()}s`, `${name}s walk and run faster.`, endless, needs),
      ...(id === 'worker' ? [] : [perk('units:quick-' + id, `Quick ${name.toLowerCase()}s`, `${name}s strike more often.`, endless, needs)]),
    ];
  }),
  // The breaker's rows, kept only so an older save's choices of them read: never offered or taken, and each counts as
  // a level of the warrior's row it became (`breakerRows`).
  ...Object.keys(breakerRows).map((id) => perk(id, 'Breakers', 'Breakers are maul warriors now.', endless)),
];
/** Rows bought only at the training ground (the user, 2026-12-02: "Training ground → just make it separate
 * attack/health upgrades, simply."; 2026-12-03, "add upgrading the units' movement speed"). */
export const trainedRows: readonly string[] = ['units:blow', 'units:health', 'units:pace'];
/** The kind of tree child a row strengthens, for its card's label and picture; null for a row of every kind. */
export function perkUnit(row: PerkSpec): UnitType | null {
  if (row.kind !== 'units') return null;
  const id = row.id.slice('units:'.length), tail = id.slice(id.indexOf('-') + 1) as UnitType;
  if (unitTypes.some(type => type.id === tail)) return tail;
  switch (id) {
    case 'work': case 'workers-fight': return 'worker';
    case 'shields': case 'sweeps': case 'thrust': case 'leap': case 'master-breaker': return 'warrior';
    case 'arrows': case 'reach': return 'archer';
    case 'burst': case 'chain': case 'healing': return 'mage';
    default: return null;
  }
}
/** The numbers behind the rows: factors on a unit's or Odin's own, for each time chosen. */
export const perkRules = {
  unitHealth: 0.25,
  unitBlow: 0.2,
  /** A level's choice is rarer since 2026-12-03 (a level every 45 to 75 s of battle, the user: "each choice precious,
   * but never starved"), so each card counts about twice what it did. */
  /** Busy workers: work rises toward this much more, each level closing `close` of what is left (it was half again a
   * level, without end). */
  workerWork: 0.6,
  typeHealth: 0.4,
  typeBlow: 0.4,
  odinPace: 0.12,
  odinBlow: 0.5,
  odinHealth: 0.5,
  odinWork: 0.5,
  /** Tiles added to his own acts' ground. */
  odinReach: 3,
  /** What each choice adds to a blow's area (`blow-area.ts`): radians to a blade's arc, tiles to its radius, to a
   * club's round, to a spear's line, to a shot's landing and a bolt's burst; each also lets the blow take one more. */
  sweepAngle: (15 * Math.PI) / 180,
  sweepReach: 0.2,
  crushRadius: 0.15,
  thrustLine: 0.5,
  landingRadius: 0.25,
  burstRadius: 0.3,
  /** Tiles added to Odin's spear. */
  odinSpear: 0.4,
  /** A kind's own health a level; its pace and its blows' quickness rise toward `paceMost` and `quickMost` more, each
   * level closing `close` of what is left, so the endless rows never run away. */
  kindHealth: 0.5,
  paceMost: 0.3,
  quickMost: 0.4,
  close: 0.45,
  /** The training ground's Speed (`units:pace`): every tree child's pace rises toward `unitPaceMost` more, each level
   * closing `unitPaceClose` of what is left (8% at the first level, about 25% at the fourth, never past half again). */
  unitPaceMost: 0.5,
  unitPaceClose: 0.16,
  /** Once Homes is taken, the second card is a building set only every `setEvery` choices and one of anything else, so
   * a set the player passes over does not hold a card of every offer (it did: Workshops stood in nearly every offer
   * from the fourth minute on). */
  setEvery: 3,
  /** Chance a level that a tree child is born at the second tier (`units:born-2`) and at the third (`units:born-3`). */
  bornStout: 0.15,
  bornMighty: 0.08,
  /** The share of offers whose third card, a row that can be chosen without end, comes rare: it counts twice. */
  rareChance: 0.15,
};
/** Every row: the catalog and one a building set, with the set's name. */
let rows: readonly PerkSpec[] | undefined;
export function perkRows(): readonly PerkSpec[] {
  if (rows) return rows;
  const sets = buildingSets.map((set) =>
    perk(
      'set:' + set.id,
      set.name,
      set.line ?? ('Can now be built: ' + setMembers(set).join(', ') + '.'),
      1,
      set.requires?.map((id) => 'set:' + id),
    ),
  );
  rows = [...perkCatalog, ...sets];
  return rows;
}
export const perkSpec = (id: string): PerkSpec | null => perkRows().find((row) => row.id === id) ?? null;

const mark = 'perk:',
  swapMark = 'perk-swap:',
  /** A rare card's second count: beside its `perk:<id>`, never counted among the choices made. */
  twiceMark = 'perk-twice:';
export function perksOf(town: TownState): string[] {
  const out: string[] = [];
  for (const entry of town.told) if (entry.startsWith(mark)) out.push(entry.slice(mark.length));
  return out;
}
/** Rows every game holds from the start. Never offered: they are taken as often as they can be. Since 2026-12-03 every
 * fighting kind is open from the start (the user: remove the cards that open kinds; a fighter is drawn among all
 * three, `fighter-births.ts`). An older save's `perk:type:*` entries count as choices made and do nothing more. */
export const givenPerks: readonly string[] = ['type:warrior', 'type:archer', 'type:mage'];
const given = (town: TownState, id: string): boolean => givenPerks.includes(id);
export function perkCount(town: TownState, id: string): number {
  let count = given(town, id) ? 1 : 0;
  const entry = mark + id,
    twice = twiceMark + id,
    trained = trainMark + id,
    old = breakerOf(id);
  for (const told of town.told) if (told === entry || told === twice || told === trained) ++count;
  if (old) for (const told of town.told) if (told === mark + old || told === twiceMark + old || told === trainMark + old) ++count;
  return count;
}
/** A level bought at the training ground (`training-ground.ts`): one `train:<row>` entry, read as the row's level. */
export const trainMark = 'train:';
export const hasPerk = (town: TownState, id: string): boolean =>
  given(town, id) || town.told.includes(mark + id) || town.told.includes(trainMark + id) ||
  (!!breakerOf(id) && perkCount(town, id) > 0);
/** Whether a row can be chosen now: not yet chosen as often as it can be, and what it waits for chosen. */
/** Odin's skills no longer offered; an older save's levels of them do nothing (`skillLevel`). */
export const retiredSkills: readonly string[] = ['odinskill:spear', 'odinskill:roots', 'odinskill:call', 'odinskill:mend', 'odinskill:first', 'odinskill:valkyrie'];
export function canTake(town: TownState, row: PerkSpec): boolean {
  if (row.id in breakerRows) return false;
  if (row.kind === 'odinskill' && !experiment('odinSkills')) return false;
  // Odin's skills are chain lightning, the ravens and the wolves (with his runes): the user, 2026-12-02, "take out
  // Gungnir, lightning [the area ones], all of them... runes / ravens / wolves is enough", and "take out the Valkyrie".
  if (retiredSkills.includes(row.id)) return false;
  // Mana is spent on nothing: its rows and the Rune of Mana are not offered.
  if (row.id.startsWith('mana:') || row.id === 'rune:mana') return false;
  // Attack and health of every tree child are the training ground's (the user, 2026-12-02: "Training ground → just make
  // it separate attack/health upgrades, simply. And skill-related upgrades, shield upgrades and so on → as individual
  // kind upgrade cards.").
  if (trainedRows.includes(row.id)) return false;
  // The skill drills sharpen merged units' tier skills: with merging or the kind skills off there are none to sharpen.
  if (row.id.startsWith('units:skill-') && !((experiment('merge') || hasPerk(town, 'units:born-2') || hasPerk(town, 'units:born-3') || hasPerk(town, 'units:rise')) && experiment('kindUpgrades'))) return false;
  // Rise up needs a living tree child that can still grow.
  if (row.id === 'units:rise' && !town.folk.some((p) => isTreeBorn(p) && p.health > 0 && sproutTier(p) < mergeRules.most)) return false;
  // Odin's own rows are runes now (`odin-runes.ts`).
  if (row.kind === 'odin' || row.kind === 'mana') return false;
  if (row.kind === 'set' && setOpen(town, buildingSets.find(set => 'set:' + set.id === row.id)!)) return false;
  return rowOpen(town, row);
}
/** A row whose level can still rise: not yet as often as it can, what it waits for taken, a mastery within reach. */
function rowOpen(town: TownState, row: PerkSpec): boolean {
  if (row.mastery && perkCount(town, row.mastery) < masteryRules.after) return false;
  return perkCount(town, row.id) < row.most && (row.requires ?? []).every((id) => hasPerk(town, id)) &&
    (row.requiresAny?.some((id) => hasPerk(town, id)) ?? true);
}
/** Whether the training ground can raise `row` now (`training-ground.ts`). */
export const canTrain = (town: TownState, row: PerkSpec): boolean => trainedRows.includes(row.id) && rowOpen(town, row);
const takeable = (town: TownState): PerkSpec[] => perkRows().filter((row) => canTake(town, row));
/** The unit types Odin can give life to now: workers from the start, the others by a choice. */
export const openTypes = (town: TownState): UnitType[] =>
  unitTypes.filter((type) => type.id === 'worker' || hasPerk(town, 'type:' + type.id)).map((type) => type.id);
/** One tree gives one, and one more for every "One more from each tree". */
export const treeGives = (town: TownState): number => Math.min(sproutRules.mostPerTree, 1 + perkCount(town, 'life:more'));
/** Makes of birth gear: 0 wood, 1 stone, 2 iron. */
export const birthMake = (town: TownState): number => (hasPerk(town, 'units:iron') ? 2 : hasPerk(town, 'units:stone') ? 1 : 0);

/** Levels' choices waiting: one a level Odin has gained beyond the first, less those made (the opening choice is no
 * level's). None outside a tree-born game. */
function levelsWaiting(town: TownState): number {
  const odin = odinOf(town);
  if (!odin || !treeBornGame(town)) return 0;
  const waiting = Math.max(0, odin.level - 1 - levelChoices(town));
  return waiting && perkRows().some(row => canTake(town, row)) ? waiting : 0;
}
/** The choices made at levels: every `perk:<id>` but the opening choice's. The offers are drawn by this count, so a game
 * draws the same cards at a level whichever opening it chose. */
const levelChoices = (town: TownState): number => perksOf(town).length - Number(town.told.includes(openingMark));
/** Choices waiting: the levels', the opening's and an offer of the Æsir (`aesir.ts`). */
export function pendingPerks(town: TownState): number {
  const levels = levelsWaiting(town);
  if (!odinOf(town) || !treeBornGame(town)) return 0;
  return levels + Number(openingDue(town)) + Number(aesirDue(town));
}
/**
 * The opening choice (the user, 2026-12-03: "Right at the very start of the game, after the opening presentation → a
 * choice of cards (tutorial-like: Roads | a random unit kind | worker stats boost)."): a new game (Odin's fire given)
 * with nothing chosen yet offers Roads, one fighting kind's strength drawn from the world's seed (every kind is open since 2026-12-03) and Busy workers. Taken, it is one
 * `perk:<id>` beside `perk-opening`, and no level's choice is spent on it.
 */
const openingMark = 'perk-opening';
const openingDue = (town: TownState): boolean =>
  town.told.includes(fireGiven) && !town.told.includes(openingMark) && perksOf(town).length === 0;
function openingCards(town: TownState): PerkSpec[] {
  // Every kind is open, so the unit's card is one kind's strength, which also tilts the fighters' births toward it.
  const kinds = ['warrior', 'archer', 'mage'], kind = kinds[Math.floor(hash01(town.world.seed(), 0, 0, 0x0be1) * kinds.length)];
  return ['set:roads', 'units:' + kind, 'units:work'].map(perkSpec).filter((row): row is PerkSpec => !!row && canTake(town, row));
}
const unitKinds: readonly PerkKind[] = ['type', 'life', 'units'];
/** The kinds with a living tree child: their rows are drawn more often. */
function kindsLiving(town: TownState): Set<UnitType> {
  const out = new Set<UnitType>();
  for (const p of town.folk) if (isTreeBorn(p) && p.health > 0) out.add(unitTypeOf(p));
  return out;
}
/** How likely a row is drawn: new kinds of unit first while few are open, the rows of kinds the player has before others. */
function weight(town: TownState, row: PerkSpec, living: Set<UnitType>): number {
  switch (row.kind) {
    case 'type':
      return openTypes(town).length < 3 ? 4 : 2;
    case 'life':
      return 2.5;
    case 'set':
      return 2;
    case 'units':
      // A mastery that has come within reach is offered soon.
      if (row.mastery) return 5;
      {
        const unit = perkUnit(row);
        return unit && living.has(unit) ? 2 : 1;
      }
    case 'odinskill':
      return perkCount(town, row.id) ? 1.5 : 2.5;
    default:
      return 1;
  }
}
/** One row of `pool` by lot, by `roll` in 0..1. */
function draw(town: TownState, pool: PerkSpec[], roll: number): PerkSpec | null {
  const living = kindsLiving(town), total = pool.reduce((sum, row) => sum + weight(town, row, living), 0);
  let at = roll * total;
  for (const row of pool) if ((at -= weight(town, row, living)) < 0) return row;
  return pool[pool.length - 1] ?? null;
}
/**
 * The three cards of the choice waiting, drawn from the world's seed and the number of choices made: one for the
 * units (a new kind of unit while none is open), Homes until taken and then a building set every `setEvery` choices
 * while any can be opened (else one of anything), one of anything. The same
 * seed and the same choices give the same cards.
 */
function rolled(town: TownState, pool: PerkSpec[]): PerkSpec[] {
  const seed = town.world.seed(),
    n = levelChoices(town),
    cards: PerkSpec[] = [],
    left = () => pool.filter((row) => !cards.some((card) => card.id === row.id)),
    pick = (rows: PerkSpec[], slot: number) => {
      const row = draw(town, rows, hash01(seed, n, slot, 0x9e4c));
      if (row) cards.push(row);
    };
  const onlyWorkers = openTypes(town).length === 1,
    units = left().filter((row) => (onlyWorkers ? row.kind === 'type' : unitKinds.includes(row.kind)));
  pick(units.length ? units : left(), 0);
  // Homes first: with none, room stays at twelve, which Odin fills within a minute.
  const sets = left().filter((row) => row.kind === 'set'),
    // The training ground is where the tree children grow stronger, so it stands in every offer after Homes until taken.
    homes = sets.find((row) => row.id === 'set:training');
  if (homes) cards.push(homes);
  else pick(sets.length && n % perkRules.setEvery === 0 ? sets : left(), 1);
  pick(left(), 2);
  return cards;
}
export interface PerkOffer {
  cards: PerkSpec[];
  /** A level's choice, the opening choice of a new game, or an offer of the Æsir (`aesir.ts`). */
  kind?: 'level' | 'opening' | 'aesir';
  /** The card swapped for another, or -1 while the swap is still to be used. */
  swapped: number;
  /** False: every offer is drawn now, the founding chain's too (kept for the studies that read it). */
  fixed: boolean;
  canSwap: boolean;
}
/** The founding chain's card waiting (Campfire, Roads, Resource yards, Stores in turn), or null once it is over. */
function foundingCard(town: TownState): PerkSpec | null {
  if (earlierSettlement(town)) return null;
  const next = foundingSets.find(set => !setOpen(town, set)), row = next ? perkSpec('set:' + next.id) : null;
  return row && canTake(town, row) ? row : null;
}
/** The choice waiting, or null. Always three cards (the user, 2026-12-02: "And the level-up choices always 3."): while
 * the founding chain runs its card comes first and two drawn cards stand beside it, so it is never forced. */
export function perkOffer(town: TownState): PerkOffer | null {
  if (!odinOf(town) || !treeBornGame(town)) return null;
  if (openingDue(town)) return { cards: openingCards(town), swapped: -1, fixed: true, canSwap: false, kind: 'opening' };
  if (!levelsWaiting(town)) {
    const aesir = aesirOffer(town);
    return aesir ? {
      cards: aesir.map((c) => ({ id: c.id, kind: 'aesir', name: c.name, line: c.line, most: 1, cost: c.cost })),
      swapped: -1, fixed: true, canSwap: false, kind: 'aesir',
    } : null;
  }
  const lesson = foundingCard(town),
    // While the chain runs its later sets wait for their turn.
    pool = takeable(town).filter(row => !lesson || !(row.kind === 'set' && foundingSets.some(set => 'set:' + set.id === row.id))),
    cards = lesson ? [lesson, ...rolled(town, pool).slice(0, 2)] : rolled(town, pool),
    swap = town.told.find((entry) => entry.startsWith(swapMark)),
    swapped = swap ? Number(swap.slice(swapMark.length)) : -1;
  // Fewer rows to draw from than three: the rows chosen without end fill the offer.
  for (const row of takeable(town)) if (cards.length < 3 && row.most === endless && !cards.some(card => card.id === row.id)) cards.push(row);
  if (swapped >= 0 && swapped < cards.length) {
    const others = pool.filter((row) => !cards.some((card) => card.id === row.id)),
      other = draw(town, others, hash01(town.world.seed(), levelChoices(town), 7, 0x5a3b));
    if (other) cards[swapped] = other;
  }
  // The third card is now and then rare, if it is a row that can be chosen without end: it counts twice.
  const third = cards[2];
  if (third?.most === endless && hash01(town.world.seed(), levelChoices(town), 3, 0x7a11) < perkRules.rareChance)
    cards[2] = { ...third, rare: true };
  // A boss felled (`boss-raids.ts`): every card that can be chosen again is rare, the third one such a row. A
  // mastery can be chosen once only, so it is never one of them.
  if (town.told.includes(bossBoon)) {
    const again = pool.filter((row) => row.most === endless && !cards.some((card) => card.id === row.id));
    if (cards[2] && cards[2].most !== endless && again.length) cards[2] = again[Math.floor(hash01(town.world.seed(), levelChoices(town), 0xb0) * again.length)];
    for (let i = 0; i < cards.length; ++i) if (cards[i].most === endless) cards[i] = { ...cards[i], rare: true };
  }
  return { cards, swapped, fixed: false, kind: 'level', canSwap: swapped < 0 && pool.filter(row => !cards.some(card => card.id === row.id)).length > 0 };
}
/** Swaps one card of the offer for another, once an offer. */
export function swapPerk(town: TownState, card: number): boolean {
  const offer = perkOffer(town);
  if (!offer?.canSwap || !offer.cards[card]) return false;
  town.told.push(swapMark + card);
  return true;
}
/** Told once, when the first choice is made. */
export const firstPerkDeed = 'perk-first';
/** Takes a choice: one `perk:<id>`, and what it does at once. False when it cannot be taken. */
export function choosePerk(town: TownState, id: string, twice = false): boolean {
  const row = perkSpec(id);
  // A row no card offers any more (a tree child's strengthening, Odin's old rows) can still be taken here, as an older
  // save's choice was: what it does is the same.
  if (!row || row.id in breakerRows || !(canTake(town, row) || ((row.kind === 'units' || row.kind === 'odin' || row.kind === 'mana') && rowOpen(town, row)))) return false;
  town.told = town.told.filter((entry) => !entry.startsWith(swapMark));
  town.told.push(mark + id);
  if (twice && row.most === endless) town.told.push(twiceMark + id);
  if (!town.told.includes(firstPerkDeed)) town.told.push(firstPerkDeed);
  const odin = odinOf(town);
  if (id === 'set:roads' && odin) giveRoadShovel(odin);
  if (row.kind === 'life') town.notify(treeGivesNotice(treeGives(town)));
  else if (row.kind === 'type') town.notify(`${row.name} can now be born.`);
  if (id === 'units:stone' || id === 'units:iron')
    for (const p of town.folk) if (isTreeBorn(p) && p.health > 0) raiseGear(p, birthMake(town));
  if (id === 'units:shields') restoreBirthGear(town);
  if (id === 'units:rise') for (let i = twice && row.most === endless ? 2 : 1; i > 0; --i) riseUp(town, perksOf(town).length * 2 + i);
  refreshPerks(town);
  return true;
}
/** Takes card `card` of the offer waiting. */
export function takeOffered(town: TownState, card: number): boolean {
  const offer = perkOffer(town), row = offer?.cards[card];
  if (offer?.kind === 'aesir') return !!row && takeAesir(town as Town, row.id);
  if (!row || !choosePerk(town, row.id, row.rare)) return false;
  if (offer?.kind === 'opening') town.told.push(openingMark);
  // A boss's boon is spent by the drawn offer it made rare.
  const boon = offer!.fixed ? -1 : town.told.indexOf(bossBoon);
  if (boon >= 0) town.told.splice(boon, 1);
  return true;
}

/** A unit's numbers by its type and Odin's choices. */
export function unitStatsFor(town: TownState, type: UnitType, tier = 1): SproutStats {
  const stats = typeStats(type),
    own = type === 'worker' ? 0 : perkCount(town, 'units:' + type),
    health = 1 + perkRules.unitHealth * perkCount(town, 'units:health') + perkRules.typeHealth * own,
    blow = 1 + perkRules.unitBlow * perkCount(town, 'units:blow') + perkRules.typeBlow * own,
    workTraining = type === 'worker' ? perkCount(town, 'units:work') : 0,
    work = 1 + perkRules.workerWork * (1 - (1 - perkRules.close) ** workTraining),
    tough = perkCount(town, 'units:tough-' + type), fleet = perkCount(town, 'units:pace-' + type),
    quickened = type === 'worker' ? 0 : perkCount(town, 'units:quick-' + type),
    toward = (most: number, n: number) => 1 + most * (1 - (1 - perkRules.close) ** n);
  const melee = meleeUnitTypes.includes(type),
    sweep = melee && hasPerk(town, 'units:sweeps'),
    chain = type === 'mage' && hasPerk(town, 'units:chain'),
    heal = type === 'mage' && hasPerk(town, 'units:healing'),
    ranged = type === 'archer' || type === 'mage',
    reach = ranged ? 1 + (rangeRules.enemyOver - 1) * Math.min(rangeRules.levels, perkCount(town, 'units:reach')) / rangeRules.levels : 1,
    trained = own > 0 || workTraining > 0 || tough > 0 || fleet > 0 || quickened > 0 || sweep || chain || heal || (melee && hasPerk(town, 'units:shields'));
  const merged = {
    health: mergeRules.health[tier] ?? 1, blow: mergeRules.blow[tier] ?? 1, work: mergeRules.work[tier] ?? 1,
  };
  return {
    ...stats, health: stats.health * health * (1 + perkRules.kindHealth * tough) * merged.health,
    pace: stats.pace * toward(perkRules.paceMost, fleet) *
      (1 + perkRules.unitPaceMost * (1 - (1 - perkRules.unitPaceClose) ** perkCount(town, 'units:pace'))),
    ...(quickened ? { quick: toward(perkRules.quickMost, quickened) } : {}), blow: stats.blow * blow * merged.blow, gear: stats.gear * blow * merged.blow,
    work: stats.work * work * merged.work, tools: stats.tools * work * merged.work,
    sweep, chain, heal, trained, ...(reach !== 1 ? { reach } : {}),
    ...(tier > 1 ? { pack: mergeRules.carries[tier] ?? 1 } : {}),
  };
}
function odinBoost(town: TownState): OdinBoost | null {
  const level = (id: string) => runeLevel(town, 'rune:' + id),
    healing = level('healing'), might = level('might'), quick = Math.min(5, level('quick')), swift = Math.min(3, level('swift')),
    gather = level('gather');
  return healing || might || quick || swift || gather
    ? {
        pace: 1 + perkRules.odinPace * swift,
        blow: 1 + perkRules.odinBlow * might,
        health: 1 + perkRules.odinHealth * healing,
        work: 1 + perkRules.odinWork * Math.min(runeRules.workMost, gather),
        reach: perkRules.odinReach * Math.min(runeRules.reachMost, gather),
        spear: perkRules.odinSpear * Math.min(runeRules.spearMost, might),
        quick: 1 + runeRules.quick * quick,
      }
    : null;
}
/** One tree child's numbers, set when it is made or loaded. */
export function settleUnitStats(town: TownState, p: Person): void {
  if (isTreeBorn(p)) p.unitStats = unitStatsFor(town, unitTypeOf(p), sproutTier(p));
}
/** After a choice and after a load: every unit's and Odin's numbers as the choices make them. */
export function refreshPerks(town: TownState): void {
  const byType = new Map<string, SproutStats>();
  for (const p of town.folk) {
    if (!isTreeBorn(p)) continue;
    const type = unitTypeOf(p),
      tier = sproutTier(p),
      key = `${type}:${tier}`;
    let stats = byType.get(key);
    if (!stats) byType.set(key, (stats = unitStatsFor(town, type, tier)));
    p.unitStats = stats;
  }
  const odin = odinOf(town);
  if (odin) odin.boost = odinBoost(town);
}
export const unitTypeName = (id: UnitType): string => unitType(id).name;
