// The Combat Simulator: a field set up for one fight of the game as it is, tree children armed with the gear it deals
// against Ymir's thought, played by the real engine. Nothing here decides a blow: it only lays out the sides.
import { Structure } from '../../../../packages/engine/src/building-catalog';
import { MonsterRank } from '../../../../packages/engine/src/combat-events';
import { add, point, project, rotated, type Point } from '../../../../packages/engine/src/geometry';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { bandAttack, postBand, setShare } from '../../../../packages/engine/src/odin-band';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { ensureOdin } from '../../../../packages/engine/src/odin-player';
import { dealGear } from '../../../../packages/engine/src/sprout-gear';
import type { Monster } from '../../../../packages/engine/src/person';
import { siegeRaids } from '../../../../packages/engine/src/raid-progression';
import { siegeHordes } from '../../../../packages/engine/src/dungeon-siege';
import { makeSprout, TreeSpecies } from '../../../../packages/engine/src/sprouts';
import { Town } from '../../../../packages/engine/src/town';
import { Building } from '../../../../packages/engine/src/town-models';
import { planRaiderApproach } from '../../../../packages/engine/src/monster-navigation';
import { sendRanks } from '../../../../packages/engine/src/town-monsters';
import { WorldMap } from '../../../../packages/engine/src/world-map';
import { DungeonKind, Layer, makeTile, Terrain } from '../../../../packages/engine/src/world-types';
import type { GameRuntime } from './game-runtime';

/** Where the fight is: two lines meeting, a crowd surrounded, a group of the stream at a seat, a hostile place. */
export type CombatSetting = 'lines' | 'surrounded' | 'seat' | 'place';
export const combatSettings: readonly CombatSetting[] = ['lines', 'surrounded', 'seat', 'place'];
export const settingName: Record<CombatSetting, string> = {
  lines: 'Two lines', surrounded: 'Surrounded', seat: 'Raid on a seat', place: 'Hostile place',
};
/** The monsters a side can field outside a hostile place: the stream's own ranks. */
export type FoeRank = 'plain' | 'swarm' | 'brute' | 'spitter';
export const foeRanks: readonly FoeRank[] = ['plain', 'swarm', 'brute', 'spitter'];
export const foeRank: Record<FoeRank, MonsterRank> = {
  plain: MonsterRank.Grunt, swarm: MonsterRank.Swarmer, brute: MonsterRank.Brute, spitter: MonsterRank.Spitter,
};
export const foeRankName: Record<FoeRank, string> = { plain: 'Plain', swarm: 'Swarm', brute: 'Brutes', spitter: 'Spitters' };
/** The places a monster can come from; each is its own creature of the family. */
export const foeKinds: readonly DungeonKind[] = [DungeonKind.Cave, DungeonKind.Ruin, DungeonKind.Portal, DungeonKind.Crypt];
export const foeKindName = (kind: DungeonKind): string =>
  kind === DungeonKind.Cave ? 'Rime hounds' : kind === DungeonKind.Crypt ? 'Rime dead' : kind === DungeonKind.Portal ? 'Rime flitters' : 'Rime creepers';

/** The gear a side can be given, by class and make (wood, stone, iron): the catalog's own items. */
export type GearClass = 'sword' | 'mace' | 'spear' | 'bow' | 'staff' | 'axe' | 'shield' | 'armour';
export const gearClasses: readonly GearClass[] = ['sword', 'mace', 'spear', 'bow', 'staff', 'axe', 'shield', 'armour'];
export const gearClassName: Record<GearClass, string> = {
  sword: 'Swords', mace: 'Clubs and maces', spear: 'Spears', bow: 'Bows', staff: 'Staffs', axe: 'Axes (a tool)',
  shield: 'Shields', armour: 'Armour',
};
export const makeNames = ['Wood', 'Stone', 'Iron'] as const;
export const gearItems: Record<GearClass, readonly [string, string, string]> = {
  sword: ['wooden-sword', 'flint-sword', 'sword'],
  mace: ['wooden-club', 'mace', 'iron-mace'],
  spear: ['wooden-spear', 'flint-spear', 'spear'],
  bow: ['short-bow', 'bow', 'longbow'],
  staff: ['wooden-staff', 'staff', 'seer-staff'],
  axe: ['wooden-axe', 'stone-axe', 'axe'],
  shield: ['shield', 'reinforced-shield', 'iron-shield'],
  armour: ['wooden-armor', 'studded-armor', 'mail-armor'],
};

export interface CombatSetup {
  seed: number;
  ground: 'grass' | 'snow';
  setting: CombatSetting;
  /** Tree children, 1 to `simulatorLimits.children`. */
  children: number;
  /** The gear dealt to the tree children before the fight, by item id, beside the wooden tools they are born with. */
  gear: Record<string, number>;
  /** Odin on the field, acting on his own; without him the band holds its line and he stands apart. */
  odin: boolean;
  /** The band holds where it stands instead of following Odin. */
  posted: boolean;
  kind: DungeonKind;
  /** Monsters by rank; a hostile place sends its own horde instead. */
  foes: Record<FoeRank, number>;
  /** A hostile place: begin at its collapse, with its guardian and last wave, instead of at its structure. */
  guardian: boolean;
}
/** The largest sides: the share's room, and the game's largest fight (the rule book: up to 160 small units against
 * 150 to 250 monsters; a raid stream keeps at most `siegeRaids.mostRaiders` afield). */
export const simulatorLimits = { children: 160, foes: Math.max(250, siegeRaids.mostRaiders) };

const none: Record<FoeRank, number> = { plain: 0, swarm: 0, brute: 0, spitter: 0 };
const base: CombatSetup = {
  seed: 11, ground: 'grass', setting: 'lines', children: 6, gear: {}, odin: true, posted: false,
  kind: DungeonKind.Cave, foes: none, guardian: false,
};
/** A stone kit as the nearest place asks for (`dungeonWeaponTier(1)`). */
const stoneKit = (n: number): Record<string, number> => ({
  'flint-sword': Math.round(n * 0.4), mace: Math.round(n * 0.15), 'flint-spear': Math.round(n * 0.2), bow: Math.round(n * 0.25),
  'reinforced-shield': Math.round(n * 0.4), 'studded-armor': Math.round(n * 0.5),
});
/** Moments of the game, each with its seed. */
export const combatPresets = [
  { id: 'first-one', label: 'First raider', setup: { ...base, seed: 11, children: 3, gear: { 'wooden-sword': 1, 'short-bow': 1 }, foes: { ...none, plain: 1 } } },
  { id: 'first-two', label: 'Two raiders', setup: { ...base, seed: 12, children: 5, gear: { 'wooden-sword': 1, 'short-bow': 1 }, foes: { ...none, plain: 2 } } },
  { id: 'first-three', label: 'Three raiders', setup: { ...base, seed: 13, children: 8, gear: { 'wooden-sword': 1, 'short-bow': 1 }, foes: { ...none, plain: 3 } } },
  {
    id: 'group-five', label: 'A group of five',
    setup: { ...base, seed: 21, setting: 'seat', children: 12, gear: { 'flint-sword': 3, 'wooden-spear': 2, 'short-bow': 3, shield: 3, 'wooden-armor': 6 },
      foes: { ...none, swarm: 3, brute: 1, spitter: 1 } },
  },
  {
    id: 'nearest-place', label: 'The nearest place',
    setup: { ...base, seed: 31, setting: 'place', children: siegeHordes.children, gear: stoneKit(siegeHordes.children) },
  },
  {
    id: 'guardian', label: 'Its guardian',
    setup: { ...base, seed: 32, setting: 'place', children: siegeHordes.children, gear: stoneKit(siegeHordes.children), guardian: true },
  },
  {
    id: 'crowd', label: '160 against 250',
    setup: { ...base, seed: 41, children: 160, gear: { sword: 60, 'iron-mace': 25, spear: 30, longbow: 45, 'iron-shield': 85, 'mail-armor': 160, helmet: 80 },
      foes: { ...none, swarm: 180, brute: 30, spitter: 40 } },
  },
] as const satisfies readonly { id: string; label: string; setup: CombatSetup }[];
export type CombatPreset = (typeof combatPresets)[number]['id'];
/** Old launch values map to the nearest moment of the new game. */
const legacy: Record<string, CombatPreset> = { duel: 'first-one', skirmish: 'first-three', horde: 'crowd' };
export function presetOf(id: string | undefined): (typeof combatPresets)[number] {
  const wanted = (id && legacy[id]) || id;
  return combatPresets.find((p) => p.id === wanted) ?? combatPresets[0];
}
export function presetSetup(id: string | undefined): CombatSetup {
  const { setup } = presetOf(id);
  return { ...setup, gear: { ...setup.gear }, foes: { ...setup.foes } };
}
/** The preset this setup still is, if it has not been changed. */
export function matchingPreset(setup: CombatSetup): CombatPreset | null {
  const same = (a: object, b: object) => JSON.stringify(Object.entries(a).filter(([, v]) => v).sort()) ===
    JSON.stringify(Object.entries(b).filter(([, v]) => v).sort());
  for (const { id, setup: p } of combatPresets)
    if (same({ ...p, gear: 0, foes: 0 }, { ...setup, gear: 0, foes: 0 }) && same(p.gear, setup.gear) && same(p.foes, setup.foes)) return id;
  return null;
}
export const foeCount = (setup: CombatSetup): number => foeRanks.reduce((n, r) => n + setup.foes[r], 0);

const fieldSize = 56;
const middle = point(28, 28);
/** Where Odin stands when he takes no part: a patch of ground of its own across the water, far from the fight. */
const apart = point(4.5, 4.5);

function field(setup: CombatSetup): WorldMap {
  const map = new WorldMap();
  map.columns = map.rows = fieldSize;
  map.mapSeed = setup.seed;
  map.laidOut = false;
  map.origin = point(middle.x - 12, middle.y);
  const ground = setup.ground === 'snow' ? Terrain.Frost : Terrain.Grass;
  map.tiles = Array.from({ length: fieldSize * fieldSize }, () => ({ ...makeTile(), terrain: ground }));
  for (let y = 2; y <= 7; ++y)
    for (let x = 2; x <= 7; ++x) if (x === 2 || x === 7 || y === 2 || y === 7) map.at(x, y).terrain = Terrain.Water;
  const samples = (WorldMap.resolution * fieldSize + 1) ** 2;
  map.layers = Array.from({ length: Layer.Count }, () => new Float32Array(samples).fill(0.45));
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  // Grass is living meadow from edge to edge: a country of its own, made by hand.
  if (setup.ground === 'grass') map.restoredSoil = [{ gate: -1, x: middle.x, y: middle.y, radius: fieldSize * 2 }];
  const mouth = mouthOf(setup);
  map.sites.push({ name: 'The Hollow', kind: setup.kind, origin: mouth, discovered: true });
  for (let y = mouth.y; y < mouth.y + 2; ++y) for (let x = mouth.x; x < mouth.x + 2; ++x) map.at(x, y).dungeon = 0;
  map.reveal(fieldSize / 2, fieldSize / 2, fieldSize);
  return map;
}
/** The place the monsters come from: behind them, across the field from the seat, or the place under attack. */
function mouthOf(setup: CombatSetup): Point {
  if (setup.setting === 'seat') return point(43, 27);
  if (setup.setting === 'place') return point(36, 27);
  if (setup.setting === 'surrounded') return point(48, 8);
  return point(50, 27);
}
/** Spots in a loose disc round `at`, the first in the middle: a crowd, never rows. */
const disc = (at: Point, i: number, spacing: number): Point => add(at, rotated(point(spacing * Math.sqrt(i), 0), i * 2.39996));
const discReach = (count: number, spacing: number): number => spacing * Math.sqrt(Math.max(0, count - 1));
const childSpacing = 0.5,
  foeSpacing = 0.52;
/** Where the tree children stand at the start. */
function crowdAt(setup: CombatSetup): Point {
  if (setup.setting === 'seat') return point(22, 28);
  // After a collapse the attackers stand at the breach; before it they come up to the structure.
  if (setup.setting === 'place') return setup.guardian ? point(32, 29.5) : point(25.5, 28);
  if (setup.setting === 'surrounded') return middle;
  return point(middle.x - 4 - discReach(setup.children, childSpacing) / 2, middle.y);
}
/** The sides on the field, armed and ready; the engine fights it out from here. */
export function createCombatTown(setup: CombatSetup = presetSetup(undefined)): Town {
  const town = new Town(field(setup), fieldSize);
  town.combatField = true;
  town.wildlifeDay = town.days;
  town.editHour(12);
  const crowd = crowdAt(setup),
    odin = ensureOdin(town)!;
  odin.position = town.grid.nearestWalkable(add(crowd, point(-0.6, 0)));
  const children = Math.max(1, Math.min(simulatorLimits.children, Math.round(setup.children)));
  const styles = setup.ground === 'snow' ? [TreeSpecies.SnowTree] : [TreeSpecies.GreenFir, TreeSpecies.RussetFir];
  for (let i = 0; i < children; ++i) {
    const style = styles[Math.floor(hash01(setup.seed, i, 3, 71) * styles.length)];
    makeSprout(town, style, town.grid.nearestWalkable(disc(crowd, i + 1, childSpacing)));
  }
  dealGear(town.folk.filter((p) => p !== odin), setup.gear);
  if (setup.setting === 'seat') raiseSeat(town, crowd);
  setShare(town, 1);
  const place = setup.setting === 'place';
  // At a hostile place the band goes with Odin to its structure, or without him is sent there; after its collapse
  // it holds at the breach like any line without him.
  if ((!place || setup.guardian) && (setup.posted || !setup.odin)) postBand(town);
  if (place) beginPlace(town, setup);
  else sendFoes(town, setup, crowd);
  if (!setup.odin) odin.position = { ...apart };
  // As if the player had just let Odin be: he takes up the fight on his own, and his band with him.
  town.behaviour.playedAt = town.time - 1;
  return town;
}
/** A finished camp with a watchtower beside it: the seat the stream's raiders go for. */
function raiseSeat(town: Town, crowd: Point): void {
  const camp = new Building(town.nextId++, Structure.Camp, town.grid.nearestWalkable(add(crowd, point(-4, 0))), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.foundSettlement(camp.id);
  const tower = new Building(town.nextId++, Structure.Watchtower, town.grid.nearestWalkable(add(crowd, point(-1.5, -4))), 0, 0);
  tower.village = 0;
  town.placed.push(tower);
  ++town.changes;
  town.tick(0);
}
function foeList(setup: CombatSetup): MonsterRank[] {
  const out: MonsterRank[] = [];
  // Brutes lead, then the plain or the swarm, the spitters last, as a group of the stream sets out.
  for (const rank of ['brute', 'plain', 'swarm', 'spitter'] as const)
    for (let i = 0; i < setup.foes[rank]; ++i) out.push(foeRank[rank]);
  return out.slice(0, simulatorLimits.foes);
}
/** Raiders of the stream's own make. At a seat they come out of the place's mouth; elsewhere they stand opposite. */
function sendFoes(town: Town, setup: CombatSetup, crowd: Point): void {
  town.open[0] = 1;
  const foes = sendRanks(town, 0, foeList(setup));
  if (setup.setting === 'seat') return;
  const front = discReach(foes.length, foeSpacing),
    across = point(crowd.x + discReach(setup.children, childSpacing) + 5 + front, crowd.y),
    ring = discReach(setup.children, childSpacing) + 5,
    perRing = Math.max(8, Math.floor((2 * Math.PI * ring) / foeSpacing));
  foes.forEach((beast, i) => {
    const at = setup.setting === 'surrounded'
      ? add(crowd, rotated(point(ring + foeSpacing * Math.floor(i / perRing), 0), i * 2.39996))
      : disc(across, i, foeSpacing);
    standAt(town, beast, at);
  });
}
function standAt(town: Town, beast: Monster, at: Point): void {
  beast.position = town.grid.nearestWalkable(at);
  beast.home = { ...beast.position };
  beast.path = [];
  planRaiderApproach(town, beast);
}
/** A hostile place: the band strikes its structure, or it has already collapsed and its guardian comes. */
function beginPlace(town: Town, setup: CombatSetup): void {
  town.open[0] = 1;
  if (setup.guardian) {
    town.sieges[0] = { health: 0, summonAt: town.time + 1, reviveAt: town.time + 1 + siegeHordes.reviveSeconds, guardian: -1, village: -1 };
    return;
  }
  if (setup.odin) bandAttack(town, 'dungeon', 0);
  else town.orderAttackDungeon(town.band.members, 0);
}
interface Area { x: number; y: number; w: number; h: number }
/** Frames everyone on the field inside `free`, the screen left clear by the controls, zoomed no wider than `widest`. */
export function frameCombat(game: Pick<GameRuntime, 'state' | 'setView'>, width: number, height: number,
  free: Area = { x: 0, y: 0, w: width, h: height }, widest = 0.9): void {
  const town = game.state(), margin = 12;
  const usableWidth = free.w - 2 * margin, usableHeight = free.h - 2 * margin;
  const odin = odinOf(town);
  const units: Point[] = [
    ...town.people().filter((p) => p !== odin || p.position.x > 10 || p.position.y > 10).map((p) => p.position),
    ...town.monsters().map((m) => m.position),
    ...town.buildings().map((b) => b.center),
  ];
  if (town.sieges[0] !== undefined || town.monsters().length === 0) {
    const site = town.world.dungeons()[0];
    // The place and the ground its horde pours out over.
    if (site) for (const [dx, dy] of [[-3, -3], [5, -3], [-3, 5], [5, 5]]) units.push(point(site.origin.x + dx, site.origin.y + dy));
  }
  if (!units.length || usableWidth <= 0 || usableHeight <= 0) return;
  const feet = units.map(({ x, y }) => project(x, y));
  const xs = feet.map((p) => p.x), ys = feet.map((p) => p.y);
  // The weapon, crown of the head and shadow all extend beyond the projected feet.
  const left = Math.min(...xs) - 22, right = Math.max(...xs) + 22;
  const top = Math.min(...ys) - 40, bottom = Math.max(...ys) + 8;
  const zoom = Math.max(widest, Math.min(2.5, usableWidth / (right - left), usableHeight / (bottom - top)));
  const cx = free.x + free.w / 2 - width / 2, cy = free.y + free.h / 2 - height / 2;
  game.setView({ x: (left + right) / 2 - cx / zoom, y: (top + bottom) / 2 - cy / zoom, zoom });
}
