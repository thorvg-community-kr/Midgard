import { gatherOldStores } from './odin-pouch';
import { loadsOnGround } from './ground-loads';
import { restoreSprouts, treeBornGame } from './sprouts';
import { purifyDungeon } from './purified-land';
import { isOdin, odinOf, odinPast } from './odin-identity';
import { restoreBand } from './odin-band';
import { restoreBirthGear } from './sprout-gear';
// Translated from src/game/save_game.cpp. Browser storage is owned by the host.
import { CombatCue, MonsterRank, type Fallen } from './combat-events';
import { FirstSlam, realmPlan, retireExpeditions } from './realm-retirement';
import type { Town } from './town';
import { markPassage } from './realm-passage';
import { coverDeposits, coverRoadDeposits, deposit } from './mining';
import { harvestProduct } from './harvest-material';
import { harvestDuration, minedSeconds } from './work-timing';
import { preparePassage } from './realm-layout';
import { migrateSiegeStrength, targetedDungeon, type DungeonSiege } from './dungeon-siege';
import { gateSealed, sealable, sealFloors } from './gate-seals';
import { hostileKind, settlePlaces } from './place-order';
import { rebuildGround } from './play-area';
import { beyond } from './gate-progression';
import { applyMonsterBalance, choosePrey, hardenRaider, rankRules } from './monster-ranks';
import {
  SaveArchive,
  sealSave,
  readFloats,
  writeFloats,
  raw,
  numeric,
  record,
  vector,
  optional,
  boolean,
  string,
  u8,
  i32,
  u32,
  u64,
  f32,
  f64,
  digest,
  nativeAppearanceSize,
  nativeClimateSize,
  type Codec,
} from './save-archive';
import { TownState } from './town-state';
import { CheckpointArchive } from './checkpoint-archive';
import { parseCheckpoint, type PlayerCheckpoint } from './checkpoint-json';
import { captureShore, restoreShore } from './saved-shore';
import { restoreRoundBoundary, type RoundBoundary } from './raid-rounds';
import { livestockRecipe, pastureRules, produceCapacity } from './pasture-geometry';
import { WorldMap } from './world-map';
import {
  Layer,
  Terrain,
  Giant,
  Volcano,
  DungeonKind,
  Region,
  type Tile,
  type Dungeon,
  type River,
} from './world-types';
import { Building, Field, walkingObstacles } from './town-models';
import { Road, RoadNetwork, type RoadAnchor } from './road-network';
import { Climate, Sky } from './climate';
import { Resources, Product, Structure, craftMaterialKeys, isSeat, structureSpec, type Stage } from './building-catalog';
import { ConstructionMaterials } from './construction-materials';
import {
  Person,
  experienceForLevel,
  Monster,
  Role,
  Calling,
  Activity,
  Race,
  AnimalKind,
  TreeWorkKind,
  type Expedition,
  type Hit,
  type TreeWorkEvent,
} from './person';
import { CampEconomy, Ledger } from './camp-economy';
import { area, distance, point, selfIntersects } from './geometry';
import { defaultAppearance } from './person-look';
import { NeutralSettlement } from './neutral-state';
import { backpackSize, equipmentSlots, itemSpec, validInventory, type ItemStack } from './equipment';
import { craftOrder, orderItem, orderSeconds } from './craft-orders';
import { levelVariant } from './craft-stations';
/** The most an altar offering could add to a newborn's strength and vitality; saves from then carry it. */
const maxOfferingBonus = 3;
export interface SaveTown extends TownState {
  camp(id?: number): Building | null;
  settlement(id: number): CampEconomy;
  migrateSettlements(): void;
  recount(): void;
}
export const maxSaveBytes = 96 * 1024 * 1024;
const pointCodec = raw('Point', () => point()),
  coordCodec = raw('TileCoord', () => ({ x: 0, y: 0 }));
const legacyResourcesCodec = raw('Resources', () => new Resources());
const materialFields = Object.fromEntries(craftMaterialKeys.map((key) => [key, i32]));
const resourcesCodec: Codec<Resources> = {
  read(a) {
    const value = legacyResourcesCodec.read(a);
    if (a.formatVersion >= 9) a.fields(value, { planks: i32, cutStone: i32 });
    if (a.formatVersion >= 12) a.fields(value, { bones: i32 });
    if (a.formatVersion >= 21) a.fields(value, materialFields);
    return value;
  },
  write(a, value) {
    legacyResourcesCodec.write(a, value);
    if (a.formatVersion >= 9) a.fields(value as Resources, { planks: i32, cutStone: i32 });
    if (a.formatVersion >= 12) a.fields(value as Resources, { bones: i32 });
    if (a.formatVersion >= 21) a.fields(value as Resources, materialFields);
  },
};
const ledgerCodec = raw('CampEconomy::Ledger', () => new Ledger());
const appearanceCodec = raw('Appearance', defaultAppearance),
  climateCodec = raw('Climate', () => new Climate());
const stageCodec = raw<Stage>('Stage', () => ({ kind: Structure.Camp, variant: 0, dx: 0, dy: 0 }));
const sightCodec = raw('Sight', () => ({ center: point(), radius: 0 }));
const anchorCodec = raw<RoadAnchor>('RoadAnchor', () => ({ point: point(), in: point(), out: point() }));
const giantCodec = raw('Giant', () => new Giant({ x: 0, y: 0 })),
  volcanoCodec = raw('Volcano', () => new Volcano({ x: 0, y: 0 }));
const hitCodec = raw<Hit>('Hit', () => ({
  serial: 0n,
  from: point(),
  to: point(),
  damage: 0,
  onPerson: false,
  ranged: false,
  at: 0,
  person: -1,
}));
const treeEventCodec = raw<TreeWorkEvent>('TreeWorkEvent', () => ({
  serial: 0n,
  kind: TreeWorkKind.Chop,
  person: 0,
  cell: 0,
  index: 0,
  worker: point(),
  at: 0,
}));
const dungeonCodec = record<Dungeon>(
  () => ({ name: '', kind: DungeonKind.Cave, origin: { x: 0, y: 0 }, discovered: false }),
  { name: string, kind: u8, origin: coordCodec, discovered: boolean },
  (v) => {
    if (v.kind > DungeonKind.Return) throw new Error('Invalid dungeon kind');
  },
);
const riverCodec = record((): River => ({ path: [], width: [] }), {
  path: vector(pointCodec),
  width: vector(f32),
});
const minedStoneCodec = record(() => ({ cell: 0, stage: 0 }), { cell: u32, stage: u8 });
/** Native Tile is seven consecutive bytes. A whole map uses one buffer view for the run. */
function mapTiles(a: SaveArchive, map: WorldMap): void {
  const count = a.value(u32, map.tiles.length);
  if (count !== map.columns * map.rows) throw new Error('Invalid world data');
  const bytes = a.take(count * 7);
  if (a.reading) {
    const tiles: Tile[] = [];
    const signed = new Int8Array(bytes.buffer, bytes.byteOffset, bytes.length);
    for (let at = 0; at < bytes.length; at += 7) {
      tiles.push({
        terrain: bytes[at],
        shade: bytes[at + 1],
        trees: bytes[at + 2],
        wild: bytes[at + 3],
        revealed: bytes[at + 4] !== 0,
        dungeon: signed[at + 5],
        quarried: bytes[at + 6] !== 0,
      });
    }
    map.tiles = tiles;
  } else {
    let at = 0;
    for (const tile of map.tiles) {
      if (typeof tile.revealed !== 'boolean' || typeof tile.quarried !== 'boolean')
        throw new Error('Invalid boolean save field');
      bytes[at++] = numeric(tile.terrain);
      bytes[at++] = numeric(tile.shade);
      bytes[at++] = numeric(tile.trees);
      bytes[at++] = numeric(tile.wild);
      bytes[at++] = Number(tile.revealed);
      bytes[at++] = numeric(tile.dungeon);
      bytes[at++] = Number(tile.quarried);
    }
  }
}
function worldFields(a: SaveArchive, v: WorldMap): void {
  a.fields(v, { columns: i32, rows: i32, mapSeed: u32, origin: coordCodec });
  if (v.columns < 32 || v.columns > 256 || v.rows < 32 || v.rows > 256)
    throw new Error('Invalid world dimensions');
  mapTiles(a, v);
  const layerLength = (v.columns * 2 + 1) * (v.rows * 2 + 1);
  for (let i = 0; i < Layer.Count; ++i) {
    if (a.reading) v.layers[i] = readFloats(a, layerLength);
    else {
      if (v.layers[i].length !== layerLength) throw new Error('Invalid world layers');
      writeFloats(a, v.layers[i]);
    }
  }
  a.fields(v, {
    stream: riverCodec,
    seen: vector(sightCodec),
    sites: vector(dungeonCodec),
    ymir: optional(giantCodec),
    fire: optional(volcanoCodec),
    laidOut: boolean,
  });
  if (v.stream.path.length !== v.stream.width.length) throw new Error('Invalid world data');
  if (a.reading) settlePlaces(v);
  if (a.formatVersion >= 31) {
    const boulders: { cell: number; stage: number }[] = [];
    if (!a.reading) v.tiles.forEach((tile, cell) => {
      if (tile.miningStage) boulders.push({ cell, stage: tile.miningStage });
    });
    const entries = a.value(vector(minedStoneCodec, v.tiles.length), boulders);
    if (a.reading) for (const { cell, stage } of entries) {
      const tile = v.tiles[cell];
      if (!tile || tile.quarried || tile.miningStage || tile.terrain !== Terrain.Rock || stage < 1 || stage > 3)
        throw new Error('Invalid boulder stage');
      v.setMiningStage(cell, stage);
      const x = cell % v.width(), y = Math.floor(cell / v.width());
      if (!deposit(v, x, y) || harvestProduct(v, x, y, true) !== Product.Stone)
        throw new Error('Invalid boulder deposit');
    }
  }
}
const worldCodec: Codec<WorldMap> = {
  read(a) {
    const v = new WorldMap();
    worldFields(a, v);
    return v;
  },
  write(a, value) {
    if (!(value instanceof WorldMap)) throw new Error('Invalid world data');
    worldFields(a, value);
  },
};
/** A map alone, as a save writes it: a world made on another thread comes back this way (`unpackWorld`). */
export function packWorld(map: WorldMap): Uint8Array {
  const a = new SaveArchive(false, new Uint8Array(1 << 22));
  a.formatVersion = 34;
  worldCodec.write(a, map);
  return a.buffer();
}
export function unpackWorld(bytes: Uint8Array): WorldMap {
  const a = new SaveArchive(true, bytes);
  a.formatVersion = 34;
  return worldCodec.read(a);
}
const skyCodec: Codec<Sky> = {
  read(a) {
    const sky = new Sky(0),
      state = sky.snapshot();
    a.fields(state, { climate: climateCodec, timer: f32, state: u32, peak: f32, span: f32, breeze: f32 });
    sky.restore(state);
    return sky;
  },
  write(a, value) {
    if (!(value instanceof Sky)) throw new Error('Invalid sky');
    a.fields(value.snapshot(), {
      climate: climateCodec,
      timer: f32,
      state: u32,
      peak: f32,
      span: f32,
      breeze: f32,
    });
  },
};
const roadCodec = record(() => new Road(0, [], []), {
  id: i32,
  path: vector(anchorCodec),
  line: vector(pointCodec),
  built: f32,
  paved: boolean,
  paving: f32,
  wear: f32,
  constructionStart: f32,
  parent: i32,
  parentAt: f32,
});
const networkCodec = record(() => new RoadNetwork(), { list: vector(roadCodec), nextId: i32 });
// V25–27 stored a stake bed (later a wooden wall) or stone barricade in these two slots.
const retiredWallCosts = new Map<number, readonly ['wood' | 'stone', number]>([
  [41, ['wood', 2]],
  [42, ['stone', 3]],
]);
const buildingCodec = record(
  () => new Building(0, Structure.Camp, point(), 0, 0),
  {
    id: i32,
    kind: u8,
    center: pointCodec,
    angle: f32,
    variant: u32,
    workers: i32,
    wanted: i32,
    growth: i32,
    version: u32,
    replaced: vector(stageCodec),
    progress: f32,
    workedSeconds: f32,
    attendance: f32,
    earned: i32,
    registered: i32,
    faith: u8,
    owner: i32,
    health: f32,
  },
);
const fieldCodec = record(() => new Field(0, []), { id: i32, outline: vector(pointCodec) });
// The third field held the native return time; it now carries the chosen floor.
const fallenCodec = record<Fallen>(
  () => ({
    id: 0,
    name: '',
    past: '',
    look: 0,
    calling: 0,
    race: 0,
    level: 1,
    days: 0,
    kills: 0,
    cause: '',
    place: '',
    day: 0,
    at: 0,
    position: point(),
  }),
  {
    id: i32,
    name: string,
    past: string,
    look: u32,
    calling: u8,
    race: u8,
    level: i32,
    days: i32,
    kills: i32,
    cause: string,
    place: string,
    day: i32,
    at: f64,
    position: pointCodec,
  },
);
const expeditionCodec = record<Expedition>(() => ({ dungeon: 0, members: [], floor: 0 }), {
  dungeon: i32,
  members: vector(i32),
  floor: f64,
});
function monsterFields(a: SaveArchive, v: Monster): void {
  a.fields(v, {
    id: i32,
    lair: i32,
    position: pointCodec,
    path: vector(pointCodec),
    health: f32,
    raider: boolean,
    angry: boolean,
    ready: f64,
    home: pointCodec,
    prey: i32,
  });
  if (a.formatVersion >= 4) a.fields(v, { race: optional(u8), insideLair: boolean, provokedBy: i32 });
  if (a.legacyV6MonsterTags) a.fields(v, { animal: optional(u8) });
  if (a.formatVersion >= 9) {
    a.fields(v, { strength: f32 });
    if (!Number.isFinite(v.strength) || v.strength <= 0) throw new Error('Invalid monster strength');
  }
  if (a.formatVersion >= 15) {
    a.fields(v, { rank: u8, vigor: f32, windupUntil: f64 });
    const most = a.formatVersion >= 16 ? MonsterRank.Den : MonsterRank.Guardian;
    if (a.reading && (v.rank > most || !Number.isFinite(v.vigor) || v.vigor < 0))
      throw new Error('Invalid monster rank');
  }
  // Version 16: swarms. A monster's den; the den's brood is found again by this link after a load.
  if (a.formatVersion >= 16) {
    a.fields(v, { brood: i32 });
    if (a.reading && v.brood < -1) throw new Error('Invalid monster brood');
  }
  if (a.formatVersion >= 26) {
    a.fields(v, { level: u8 });
    if (v.level < 1) throw new Error('Invalid monster level');
  }
  if (v.race !== null && v.race >= 3) throw new Error('Invalid creature race');
}
const monsterCodec: Codec<Monster> = {
  read(a) {
    const v = new Monster(0, 0, point());
    monsterFields(a, v);
    return v;
  },
  write(a, value) {
    if (!(value instanceof Monster)) throw new Error('Invalid creature');
    monsterFields(a, value);
  },
};
function livestockFields(a: SaveArchive, animal: Monster): void {
  if (a.formatVersion >= 23) a.fields(animal, { pen: i32 });
  if (a.reading && a.formatVersion >= 24 && a.formatVersion < 29 && animal.pen >= 0 &&
      (animal.animal === AnimalKind.Cow || animal.animal === AnimalKind.Pig)) {
    const born = f64.read(a);
    if (!Number.isFinite(born) || (born < 0 && born !== -1)) throw new Error('Invalid livestock birth time');
  }
}
const wildlifeCodec: Codec<Monster[]> = {
  read(a) {
    const count = u32.read(a);
    if (count > 128) throw new Error('Too many animals');
    return Array.from({ length: count }, () => {
      const animal = monsterCodec.read(a);
      if (!a.legacyV6MonsterTags) a.fields(animal, { animal: optional(u8) });
      livestockFields(a, animal);
      if (animal.animal === null || animal.animal >= AnimalKind.Count) throw new Error('Invalid animal kind');
      return animal;
    });
  },
  write(a, animals) {
    if (!Array.isArray(animals)) throw new Error('Invalid wildlife');
    u32.write(a, animals.length);
    if (animals.length > 128) throw new Error('Too many animals');
    for (const animal of animals) {
      if (!(animal instanceof Monster)) throw new Error('Invalid wildlife');
      monsterCodec.write(a, animal);
      a.fields(animal, { animal: optional(u8) });
      livestockFields(a, animal);
      if (animal.animal === null || animal.animal >= AnimalKind.Count) throw new Error('Invalid animal kind');
    }
  },
};
/** More slots than the catalog has items. */
const stockSlots = 240;
const inventoryItemCodec = record<ItemStack>(() => ({ item: '', quantity: 0 }), { item: string, quantity: i32 });
// Preserve the original two floats when an old save is opened and immediately written back.
const archivedRest = new WeakMap<Person, { rest: number; strain: number; combined: number }>();
function personFields(a: SaveArchive, v: Person): void {
  a.fields(v, {
    id: i32,
    name: string,
    role: u8,
    calling: u8,
    race: u8,
    look: u32,
    position: pointCodec,
    path: vector(pointCodec),
    activity: u8,
    target: i32,
    until: f64,
    inside: boolean,
    ordered: boolean,
    task: u8,
    taskSite: i32,
    food: f32,
  });
  // Old saves tracked rest and strain separately. Carry forward the more pressing need.
  const old = v.hasFatigue ? archivedRest.get(v) : undefined, unchanged = old?.combined === v.rest;
  const rest = a.value(f32, unchanged ? old.rest : v.rest), strain = a.value(f32, unchanged ? old.strain : v.stress);
  if (a.reading && v.hasFatigue) {
    v.rest = Math.fround(Math.min(rest, 1 - strain));
    archivedRest.set(v, { rest, strain, combined: v.rest });
  }
  a.fields(v, {
    health: f32,
    home: i32,
    job: i32,
    bed: i32,
    autoMode: boolean,
    ready: f64,
    foe: i32,
    tree: i32,
    carrying: i32,
    carriedProduct: u8,
    aggressive: boolean,
    approachingOrder: boolean,
    goal: pointCodec,
    days: i32,
    loot: i32,
    relaxedAt: f64,
    prayedAt: f64,
    load: f32,
    breaking: f32,
    gear: i32,
    purse: i32,
    worked: f32,
    unpaid: boolean,
    sleptOutside: boolean,
    customLook: optional(appearanceCodec),
    lookRevision: u64,
    entrance: pointCodec,
    threshold: pointCodec,
    doorway: f32,
    faith: u8,
    past: string,
  });
  if (a.formatVersion >= 23) {
    a.fields(v, { herdAnimal: i32, refining: u8, refineProgress: f64 });
    if (![Product.None, Product.IronIngot, Product.BoundFrostwood, Product.Embersteel].includes(v.refining) ||
        !Number.isFinite(v.refineProgress) || v.refineProgress < 0 || v.refineProgress > 10)
      throw new Error('Invalid foundry progress');
  }
  if (a.formatVersion >= 3) a.fields(v, { level: i32, experience: i32 });
  // Original v8 values 0/1 remain unchanged; bit 2 adds health recovery.
  // Earlier v8 readers reject health bits rather than silently losing that state.
  if (a.formatVersion >= 8) {
    if (a.reading) {
      const flags = u8.read(a);
      if (flags > 3) throw new Error('Invalid recovery flags');
      v.recoveringRest = (flags & 1) !== 0;
      v.recoveringHealth = (flags & 2) !== 0;
    } else {
      if (typeof v.recoveringRest !== 'boolean' || typeof v.recoveringHealth !== 'boolean')
        throw new Error('Invalid recovery flags');
      u8.write(a, (v.recoveringRest ? 1 : 0) | (v.recoveringHealth ? 2 : 0));
    }
  }
  if (a.formatVersion >= 9) {
    a.fields(v, { hydration: f32, hunting: boolean, attackPerson: i32, workField: i32 });
    if (a.reading && (!Number.isFinite(v.hydration) || v.hydration < 0 || v.hydration > 1))
      throw new Error('Invalid hydration');
  }
  if (a.formatVersion >= 10) {
    a.fields(v, {
      faction: i32,
      stressRecovery: boolean,
      lastBreakdownAt: f64,
      trained: boolean,
      trainingCalling: i32,
    });
    if (
      a.reading &&
      (v.faction < 0 ||
        !Number.isFinite(v.lastBreakdownAt) ||
        v.lastBreakdownAt < -1 ||
        v.trainingCalling < -1 ||
        v.trainingCalling > Calling.Bard)
    )
      throw new Error('Invalid resident allegiance');
  }
  if (a.formatVersion >= 11) {
    // Past the pack's slots lies Odin's stock, one stack an item: only his inventory is ever longer.
    v.inventory = a.value(vector(optional(inventoryItemCodec), backpackSize + stockSlots), v.inventory);
    for (const slot of equipmentSlots) v.equipment[slot] = a.value(i32, v.equipment[slot]);
    a.fields(v, { craftItem: optional(string), craftWorkshop: i32, craftProgress: f64 });
    const order = craftOrder(v.craftItem);
    if (!validInventory(v) || !Number.isFinite(v.craftProgress) || v.craftProgress < 0 ||
        v.craftWorkshop < -1 || (v.craftItem !== null && (!order || v.craftWorkshop < 0 || v.craftProgress > orderSeconds(order, null) + .25)) ||
        (v.craftItem === null && (v.craftWorkshop !== -1 || v.craftProgress !== 0)))
      throw new Error('Invalid inventory or crafting state');
  }
  if (a.formatVersion >= 15) {
    a.fields(v, {
      downedAt: f64,
      kills: i32,
      abilityReadyAt: f64,
      abilityUntil: f64,
      abilityAuto: i32,
      woundDays: i32,
    });
    if (
      a.reading &&
      (!Number.isFinite(v.downedAt) ||
        v.downedAt < -1 ||
        v.kills < 0 ||
        v.woundDays < 0 ||
        v.abilityAuto < -1 ||
        v.abilityAuto > 1)
    )
      throw new Error('Invalid combat record');
  }
  if (a.formatVersion >= 16) {
    a.fields(v, { abilityReadyAt2: f64, abilityUntil2: f64, abilityAuto2: i32, holding: boolean });
    if (
      a.reading &&
      (!Number.isFinite(v.abilityReadyAt2) || !Number.isFinite(v.abilityUntil2) || v.abilityAuto2 < -1 || v.abilityAuto2 > 1)
    )
      throw new Error('Invalid second skill');
  }
  if (a.formatVersion >= 20) {
    a.fields(v, { birthStrength: u8, birthVitality: u8 });
    if (![v.birthStrength, v.birthVitality].every((points) => Number.isInteger(points) && points >= 0) ||
        v.birthStrength + v.birthVitality > 1 + maxOfferingBonus)
      throw new Error('Invalid resident aptitudes');
  }
  if (
    a.reading &&
    (v.level < 1 ||
      v.level > v.levelCap() ||
      v.experience < 0 ||
      // Odin takes a level his experience already holds on load (`settleLevel`).
      (v.race !== Race.God && (v.level === Person.maximumLevel ? v.experience !== 0 : v.experience >= experienceForLevel(v.level))))
  )
    throw new Error('Invalid character progression');
}
const personCodec: Codec<Person> = {
  read(a) {
    const v = new Person(0, '', Role.Resident, Calling.Settler, Race.Human, 0, point());
    personFields(a, v);
    if (!v.hasFatigue) v.clearFatigue();
    return v;
  },
  write(a, value) {
    if (!(value instanceof Person)) throw new Error('Invalid character');
    personFields(a, value);
  },
};
const campCodec: Codec<CampEconomy> = {
  read(a) {
    const value = new CampEconomy();
    campFields(a, value);
    return value;
  },
  write(a, value) {
    if (!(value instanceof CampEconomy)) throw new Error('Invalid camp economy');
    campFields(a, value);
  },
};
function campFields(a: SaveArchive, v: CampEconomy): void {
  a.fields(v, {
    camp: i32,
    stock: resourcesCodec,
    renown: f32,
    today: ledgerCodec,
    yesterday: ledgerCodec,
    growingTended: f32,
    growingDays: i32,
  });
  const dry = a.value(u8, v.parched ? 1 : 0);
  a.fields(v, { spoiledDay: i32, arrivalTimer: f64, bardDue: f64 });
  if (a.formatVersion >= 10) a.fields(v, { faction: i32 });
  if (a.reading) {
    if (
      dry > 1 ||
      !Number.isFinite(v.renown) ||
      v.renown < 0 ||
      v.renown > 100 ||
      !Number.isFinite(v.arrivalTimer) ||
      !Number.isFinite(v.bardDue) ||
      !Number.isFinite(v.growingTended) ||
      !v.stock.covers(new Resources()) ||
      v.faction < 0
    )
      throw new Error('Invalid camp economy');
    v.parched = dry !== 0;
  }
}
const neutralCodec = record(
  () => new NeutralSettlement(),
  {
    faction: i32,
    founder: i32,
    destination: pointCodec,
    camp: i32,
    stock: resourcesCodec,
    planAt: f64,
    builder: i32,
    foodUntil: f64,
    dice: u32,
  },
  (v) => {
    if (
      v.faction <= 0 ||
      v.founder < 0 ||
      v.camp < -1 ||
      v.builder < -1 ||
      ![v.destination.x, v.destination.y, v.planAt, v.foodUntil].every(Number.isFinite) ||
      !v.stock.covers(new Resources())
    )
      throw new Error('Invalid neutral settlement');
  },
);
function townFields(a: SaveArchive, v: SaveTown, includeWorld = true): void {
  const legacy = a.reading ? new CampEconomy() : v.settlement(v.camp()?.id ?? -1);
  const mayContainWalls = a.reading && a.formatVersion >= 25 && a.formatVersion <= 27;
  if (includeWorld) a.fields(v, { world: worldCodec });
  a.fields(v, {
    network: networkCodec,
    placed: vector(buildingCodec),
    farmland: vector(fieldCodec),
    folk: vector(personCodec),
    sky: skyCodec,
  });
  for (const b of v.placed)
    if (b.kind >= (a.formatVersion < 29 ? Structure.Cowshed : a.formatVersion < 33 ? Structure.Campfire : a.formatVersion < 34 ? Structure.Wall : Structure.Count) && !(mayContainWalls && retiredWallCosts.has(b.kind)))
      throw new Error('Invalid building kind');
  if (a.reading) v.open = new Uint8Array(vector(u8).read(a));
  else vector(u8).write(a, v.open);
  a.fields(v, {
    depth: vector(i32),
    beasts: vector(monsterCodec),
    parties: vector(expeditionCodec),
    nextMonster: i32,
    raidedDay: i32,
    raidCount: i32,
    raidKills: i32,
    raidBounty: i32,
  });
  // Archives which carry a maximum health can convert a wounded monster without healing it.
  // In earlier archives its authored health is the only record of the encounter.
  if (a.reading && a.formatVersion < 28)
    for (const beast of v.beasts) if (beast.vigor > 0) applyMonsterBalance(beast);
  if (a.reading && a.formatVersion < 32)
    for (const beast of v.beasts) if (beast.raider) hardenRaider(beast);
  a.fields(legacy, { renown: f32, today: ledgerCodec, yesterday: ledgerCodec });
  a.fields(v, {
    blows: vector(hitCodec),
    nextBlow: u64,
    timberEvents: vector(treeEventCodec),
    nextTreeEvent: u64,
  });
  a.fields(legacy, {
    growingTended: f32,
    growingDays: i32,
    stock: resourcesCodec,
    parched: boolean,
    spoiledDay: i32,
  });
  a.fields(v, { nextId: i32, nextPerson: i32, time: f64, days: i32 });
  a.fields(legacy, { arrivalTimer: f64, bardDue: f64 });
  a.fields(v, { dice: u32, notices: vector(string, 10000) });
  if (a.formatVersion >= 4) a.fields(v, { giantDay: i32 });
  if (a.formatVersion >= 5) {
    const start = a.cursor;
    let owners = a.reading
      ? []
      : [
          ...v.placed.map((b) => b.village),
          ...v.network.list.map((r) => r.village),
          ...v.farmland.map((field) => field.village),
          ...v.folk.map((p) => p.village),
        ];
    a.fields(v, { provisions: campCodec, villages: vector(campCodec) });
    owners = a.value(vector(i32), owners);
    if (a.formatVersion >= 6) a.fields(v, { animals: wildlifeCodec, wildlifeDay: i32 });
    if (a.formatVersion >= 7) {
      const material = (m: ConstructionMaterials) => {
        a.fields(m, { required: resourcesCodec, delivered: resourcesCodec });
        if (a.reading && (!m.required.covers(new Resources()) || !m.delivered.covers(new Resources())))
          throw new Error('Invalid construction materials');
      };
      for (const building of v.placed) material(building.materials);
      for (const road of v.network.list) material(road.materials);
      for (const person of v.folk) {
        a.fields(person, { supplyTarget: i32 });
        const road = a.value(u8, person.supplyRoad ? 1 : 0);
        if (a.reading) {
          if (road > 1) throw new Error('Invalid construction delivery');
          person.supplyRoad = road !== 0;
        }
      }
    }
    if (a.formatVersion >= 9) {
      for (const building of v.placed) {
        a.fields(building, { productionProgress: f64, repairCredit: f64, repairPending: boolean });
        if (
          !Number.isFinite(building.productionProgress) ||
          building.productionProgress < 0 ||
          building.productionProgress > 30
        )
          throw new Error('Invalid production progress');
        if (a.formatVersion >= 29) {
          const recipe = livestockRecipe(building.kind);
          if (recipe) {
            if (a.formatVersion >= 30) {
              // Cutting a notch for the shelter can add a few corners to the original drawing.
              a.fields(building, { pasture: vector(pointCodec, pastureRules.maxCorners + 6) });
              if (building.pasture.length) {
                const grass = area(building.pasture);
                if (building.pasture.length < 3 || building.pasture.some(p => !v.world.inside(p)) ||
                    selfIntersects(building.pasture) || grass < pastureRules.minimum || grass > pastureRules.maximum)
                  throw new Error('Invalid livestock pasture');
              }
            }
            a.fields(building, { storedProduce: u8 });
            if (building.storedProduce > produceCapacity(building)) throw new Error('Invalid livestock produce');
          }
        } else if (a.reading && building.kind === Structure.ChickenCoop) {
          if (a.formatVersion >= 24) {
            const old = { eggs: 0, pigBreeding: 0, cowBreeding: 0 };
            a.fields(old, { eggs: u8, pigBreeding: f64, cowBreeding: f64 });
            if (old.eggs > 12 || building.productionProgress >= 1 ||
                ![old.pigBreeding, old.cowBreeding].every(t => Number.isFinite(t) && t >= 0 && t <= TownState.secondsPerDay))
              throw new Error('Invalid ranch production');
            building.storedProduce = old.eggs;
          }
          building.productionProgress = 0;
        }
        if (
          !Number.isFinite(building.repairCredit) ||
          building.repairCredit < 0 ||
          building.repairCredit > 0.25
        )
          throw new Error('Invalid repair credit');
      }
    }
    if (a.formatVersion >= 10) {
      for (const building of v.placed) {
        a.fields(building, { faction: i32, devotionDueDay: i32, trainingCount: i32 });
        if (a.reading && (building.faction < 0 || building.devotionDueDay < -1 || building.trainingCount < 0))
          throw new Error('Invalid altar or building allegiance');
      }
      for (const road of v.network.list) a.fields(road, { faction: i32 });
      for (const field of v.farmland) a.fields(field, { faction: i32 });
      a.fields(v, { neutralSettlements: vector(neutralCodec) });
    }
    if (a.formatVersion >= 14) for (const field of v.farmland) {
      if (a.formatVersion >= 29) a.fields(field, { cropProgress: f64 });
      else a.fields(field, { tilled: f32 });
      if (!Number.isFinite(field.cropProgress) || field.cropProgress < 0 || field.cropProgress >= 5 ||
          (a.formatVersion < 29 && field.cropProgress > 1))
        throw new Error('Invalid crop progress');
    }
    if (a.formatVersion >= 13) {
      a.fields(v, {
        realmGate: i32,
        realmFloor: i32,
        realmLoot: resourcesCodec,
        realmCleared: boolean,
        realmGuardian: i32,
      });
      const area = v.realmArea ?? { x: 0, y: 0, size: 0 };
      a.fields(area, { x: i32, y: i32, size: i32 });
      v.realmArea = v.realmGate >= 0 ? area : null;
      if (
        a.reading &&
        v.realmGate >= 0 &&
        (v.realmGate >= v.world.sites.length ||
          v.realmFloor < 0 ||
          area.size <= 0 ||
          area.x < 0 ||
          area.y < 0 ||
          area.x + area.size > v.world.columns ||
          area.y + area.size > v.world.rows)
      )
        throw new Error('Invalid realm');
    }
    if (a.formatVersion >= 15) {
      a.fields(v.chronicle, {
        raidsRepelled: i32,
        guardiansSlain: i32,
        partiesLed: i32,
        largestParty: i32,
        rescues: i32,
        weaponsForged: i32,
        monstersSlain: i32,
      });
      a.fields(v, {
        fallen: vector(fallenCodec),
        realmPatrol: vector(i32),
        realmPatrolAt: f64,
        realmBroodCalled: boolean,
        wardUntil: f64,
      });
      if (a.reading && (Object.values(v.chronicle).some((count) => count < 0) || !Number.isFinite(v.wardUntil)))
        throw new Error('Invalid chronicle');
    }
    if (a.formatVersion >= 17) {
      a.fields(v, { told: vector(string) });
      if (a.reading && (v.told.length > 512 || v.told.some((key) => !key || key.length > 64)))
        throw new Error('Invalid guide record');
    }
    // Version 18: Thor's visits. What he is doing is chosen again after a load.
    if (a.formatVersion >= 18) {
      a.fields(v.thor, { present: boolean, arrivedDay: i32, nextVisit: i32, visits: i32 });
      a.fields(v.thor.position, { x: f64, y: f64 });
      if (
        a.reading &&
        (v.thor.visits < 0 ||
          v.thor.nextVisit < -1 ||
          (v.thor.present && (v.thor.arrivedDay < 0 || !v.world.inside(Math.floor(v.thor.position.x), Math.floor(v.thor.position.y)))))
      )
        throw new Error('Invalid visit');
    }
    if (a.formatVersion >= 22) {
      const first = v.firstExpedition;
      a.fields(first, { departureSeconds: f64, withdrew: boolean, slam: u8 });
      if (a.reading && (!Number.isFinite(first.departureSeconds) || first.departureSeconds < -1 || first.slam > FirstSlam.Unfinished))
        throw new Error('Invalid first expedition');
      const hasPassage = a.value(boolean, !!v.world.passageCells);
      if (a.reading && hasPassage) {
        const plan = realmPlan(v);
        if (!plan) throw new Error('Missing passage floor');
        preparePassage(plan, v.world.destination(v.world.sites[v.realmGate]));
        if (!plan.passage) throw new Error('Invalid passage world');
        markPassage(v.world, plan);
      }
      const guardian = v.beasts.find((m) => m.id === v.realmGuardian && m.health > 0);
      if (guardian && guardian.windupUntil >= 0) {
        const center = a.value(pointCodec, v.combatState.slamCenter.get(guardian.id) ?? guardian.position);
        if (a.reading) {
          v.combatState.slamCenter.set(guardian.id, center);
          const duration = first.slam === FirstSlam.Winding ? rankRules.firstSlamWindup : rankRules.slamWindup;
          v.emit(CombatCue.Telegraph, center, { creature: guardian.id, radius: rankRules.slamRadius, duration });
          v.events[v.events.length - 1].at = guardian.windupUntil - duration;
        }
      }
    }
    if (a.formatVersion >= 25) {
      for (let gate = 0; gate < v.world.sites.length; ++gate) {
        if (!a.value(boolean, !!v.sieges[gate])) continue;
        const siege: DungeonSiege = v.sieges[gate] ?? { health: 0, summonAt: -1, reviveAt: -1, guardian: -1, village: -1 };
        a.fields(siege, { health: f32, summonAt: f64, reviveAt: f64, guardian: i32, village: i32 });
        if (a.reading) {
          if (!hostileKind(v.world.sites[gate]) || gateSealed(v, gate) || siege.guardian < -1 || siege.village < -1 ||
              ![siege.health, siege.summonAt, siege.reviveAt].every(Number.isFinite) || siege.health < 0 ||
              (siege.health === 0 && (siege.summonAt < 0 || siege.reviveAt < siege.summonAt)) ||
              (siege.health > 0 && (siege.summonAt !== -1 || siege.reviveAt !== -1 || siege.guardian !== -1)))
            throw new Error('Invalid dungeon siege');
          // A place beyond the four of an older world is out of the game, and so is its siege.
          if (!sealable(v.world.sites[gate])) continue;
          v.sieges[gate] = siege;
          if (a.formatVersion < 27) migrateSiegeStrength(v, gate, siege, a.formatVersion);
          const boss = v.beasts.find(b => b.id === siege.guardian && b.health > 0);
          if (boss && boss.windupUntil >= 0) {
            const target = choosePrey(boss, v.folk.filter(p => !p.inside && p.health > 0 && p.downedAt < 0 &&
              distance(p.position, boss.position) <= rankRules.slamRadius));
            if (target) v.engage(target);
            v.emit(CombatCue.Telegraph, boss.position, { creature: boss.id, radius: rankRules.slamRadius, duration: rankRules.slamWindup });
            v.events[v.events.length - 1].at = boss.windupUntil - rankRules.slamWindup;
          }
        }
      }
    }
    const extent = a.cursor - start,
      stored = a.value(u32, extent);
    if (a.reading) {
      if (
        stored !== extent ||
        owners.length !== v.placed.length + v.network.list.length + v.farmland.length + v.folk.length
      )
        throw new Error('Invalid camp ownership');
      let at = 0;
      for (const b of v.placed) b.village = owners[at++];
      for (const road of v.network.list) road.village = owners[at++];
      for (const field of v.farmland) field.village = owners[at++];
      for (const person of v.folk) person.village = owners[at++];
      const camps = new Set<number>();
      for (const village of v.villages) {
        if (!v.camp(village.camp) || camps.has(village.camp)) throw new Error('Invalid camp stockpile');
        if (v.camp(village.camp)!.faction !== village.faction) throw new Error('Invalid camp allegiance');
        camps.add(village.camp);
      }
      if (v.provisions.camp !== -1 || camps.size !== v.placed.filter((b) => isSeat(b.kind)).length)
        throw new Error('Missing camp stockpile');
      for (const b of v.placed)
        if (
          (isSeat(b.kind) && b.village !== b.id) ||
          (b.village >= 0 && (!camps.has(b.village) || v.camp(b.village)?.faction !== b.faction))
        )
          throw new Error('Invalid building village');
      for (const road of v.network.list)
        if (
          road.faction < 0 ||
          (road.village >= 0 && (!camps.has(road.village) || v.camp(road.village)?.faction !== road.faction))
        )
          throw new Error('Invalid road village');
      for (const field of v.farmland)
        if (
          field.faction < 0 ||
          (field.village >= 0 &&
            (!camps.has(field.village) || v.camp(field.village)?.faction !== field.faction))
        )
          throw new Error('Invalid field village');
      for (const person of v.folk)
        if (
          person.village >= 0 &&
          (!camps.has(person.village) || v.camp(person.village)?.faction !== person.faction)
        )
          throw new Error('Invalid character village');
      for (const person of v.folk)
        for (const id of [person.home, person.bed, person.job]) {
          const place = v.building(id);
          if (place && place.faction !== person.faction) throw new Error('Invalid resident affiliation');
        }
      const factions = new Set<number>();
      for (const neutral of v.neutralSettlements) {
        if (
          factions.has(neutral.faction) ||
          !v.world.inside(neutral.destination) ||
          (neutral.camp >= 0 && v.camp(neutral.camp)?.faction !== neutral.faction)
        )
          throw new Error('Invalid neutral settlement allegiance');
        factions.add(neutral.faction);
      }
    }
  } else if (a.reading) {
    v.provisions = legacy;
    v.migrateSettlements();
  }
  if (a.reading && a.formatVersion < 7)
    for (const building of v.placed) {
      const cost = structureSpec(building.kind).cost;
      building.materials = new ConstructionMaterials(
        new Resources(cost.gold, cost.wood, cost.stone, cost.food, cost.mana, cost.water),
        new Resources(cost.gold, cost.wood, cost.stone, cost.food, cost.mana, cost.water),
      );
    }
  if (a.reading) {
    if (
      v.open.length !== v.world.sites.length ||
      v.depth.length > v.world.sites.length ||
      !Number.isFinite(v.time)
    )
      throw new Error('Invalid settlement');
    // Earlier Odin games represented the player as a visiting god.
    const odin = odinOf(v);
    if (odin) {
      odin.autoMode = false;
      if (odin.role === Role.Guest) {
        odin.past = odinPast;
        odin.role = Role.Resident;
        odin.calling = Calling.Settler;
        odin.autoMode = false;
      }
    }
    // Nobody is left stopped: people work by themselves, and whoever holds is a posted fighter.
    for (const p of v.folk)
      if (p.role === Role.Resident && !isOdin(p) && !p.autoMode && !p.holding && !p.ordered) p.autoMode = true;
    restoreBand(v as unknown as Parameters<typeof restoreBand>[0]);
    if (treeBornGame(v)) restoreBirthGear(v);
    // Older completion branches cleared the order marker before handing back
    // to Auto. Recover only finished construction transactions; explicit Stop
    // has an Idle task and must remain a deliberate hold.
    if (a.formatVersion < 9)
      for (const person of v.folk) {
        if (person.role !== Role.Resident || person.autoMode || person.ordered) continue;
        if (person.task === Activity.Building) {
          const site = v.building(person.taskSite);
          if (!site || (site.built() && site.health >= 1)) person.autoMode = true;
        } else if (person.task === Activity.Roadwork) {
          const road = v.network.road(person.taskSite);
          if (!road || (road.built >= 1 && road.paving < 0 && road.wear <= 0)) person.autoMode = true;
        }
      }
    for (const beast of v.beasts)
      if (
        beast.animal !== null ||
        beast.lair < 0 ||
        // A raider of the stream comes from the land beyond: its lair names its kind, on a map with no place too.
        (beast.lair >= v.world.sites.length && !(beast.raider && beast.lair === beyond)) ||
        !Number.isFinite(beast.health) ||
        (beast.race === Race.Giant && (beast.raider || v.world.sites[beast.lair]?.kind !== DungeonKind.GiantHall))
      )
        throw new Error('Invalid creature lair');
    if (v.animals.length > 128) throw new Error('Too many animals');
    for (const animal of v.animals)
      if (
        animal.animal === null ||
        animal.race !== null ||
        animal.lair !== -1 ||
        animal.raider ||
        animal.insideLair ||
        !Number.isFinite(animal.health) ||
        !v.world.inside(animal.position) ||
        (v.world.regionAt(animal.position) !== Region.Middle && (a.formatVersion < 30 || !livestockKind(animal.animal)))
      )
        throw new Error('Invalid wildlife habitat');
    if (a.formatVersion < 19) settleOldStations(v);
    if (mayContainWalls) retireWalls(v);
    releaseFormerWorkers(v);
    if (a.formatVersion < 31) {
      // An old save still knows the deadline of a miner already at work.
      for (const p of v.folk) {
        const tile = v.world.tiles[p.tree];
        const x = p.tree % v.world.width(), y = Math.floor(p.tree / v.world.width());
        if (p.activity !== Activity.Mining || p.moving() || !tile || tile.quarried || tile.terrain !== Terrain.Rock ||
            harvestProduct(v.world, x, y, true) !== Product.Stone) continue;
        const duration = harvestDuration(p, true), elapsed = duration - (p.until - v.time);
        if (elapsed < 0 || elapsed > duration) continue;
        for (let stage = 3; stage > 0; --stage) {
          if (elapsed + 1e-8 < minedSeconds(stage, duration)) continue;
          v.world.setMiningStage(p.tree, stage);
          if (!deposit(v.world, x, y)) v.world.setMiningStage(p.tree, 0);
          break;
        }
      }
    }
    for (const b of v.placed) {
      coverDeposits(v.world, b.footprint());
      coverDeposits(v.world, b.pasture);
    }
    for (const field of v.farmland) coverDeposits(v.world, field.outline);
    // Roads no longer wear (the user, 2026-12-03: "Make roads not wear at all."): an older save's torn road loads whole.
    for (const road of v.network.list) {
      road.wear = 0;
      coverRoadDeposits(v.world, road.line, TownState.roadHalfWidth);
    }
    const obstacles = walkingObstacles(v.placed);
    for (const [gate, depth] of v.depth.entries()) if (depth >= sealFloors) purifyDungeon(v.world,gate);
    rebuildGround(v, obstacles);
    if (a.formatVersion < 29) specializeOldRanches(v);
    if (v.realmGate >= 0 || v.parties.length || v.folk.some(p => p.activity === Activity.Expedition || p.activity === Activity.Exploring))
      retireExpeditions(v as unknown as Town);
    v.walkRevision = v.changes = 1n;
    v.roadChanges = 1n;
    v.roadOnlyChanges = v.sceneryOnlyChanges = 0n;
    v.recount();
  }
}
/** Livestock an older save may keep in a pen, or have brought across a regional boundary. */
const livestockKind = (kind: AnimalKind | null): boolean => kind === AnimalKind.Cow || kind === AnimalKind.Chicken;
/** The ranch work of an older save's residents; nobody does it any more. */
const isRanchHarvest = (task: Activity): boolean => task === Activity.GatheringEggs || task === Activity.Milking;
/** Keep paid eggs and captured stock. Release displaced livestock alive outside the fence; nobody herds any more. */
function specializeOldRanches(town: SaveTown): void {
  for (const pen of town.placed) {
    if (pen.kind !== Structure.ChickenCoop) continue;
    const herd = town.animals.filter(a => a.pen === pen.id && a.health > 0);
    const inbound = town.folk.filter(p => p.task === Activity.Herding && p.taskSite === pen.id)
      .map(p => town.animals.find(a => a.id === p.herdAnimal));
    const species = [...herd, ...inbound].map(a => a?.animal);
    if (!pen.storedProduce && species.includes(AnimalKind.Cow) && !species.includes(AnimalKind.Chicken))
      pen.kind = Structure.Cowshed;
    const recipe = livestockRecipe(pen.kind)!;
    let kept = 0;
    for (const animal of herd) {
      if (animal.animal === recipe.species && kept < recipe.stalls) { ++kept; continue; }
      animal.pen = -1;
      animal.home = animal.position = town.grid.nearestWalkable(pen.door());
      animal.path = [];
    }
  }
}
/** Keep all sections through archive ownership and material decoding, then remove them before rebuilding navigation. */
function retireWalls(town: SaveTown): void {
  const retired = new Set<number>();
  for (const b of town.placed) {
    const cost = retiredWallCosts.get(b.kind);
    if (!cost) continue;
    const [resource, amount] = cost;
    town.settlement(b.village).stock[resource] += Math.min(amount, b.materials.delivered[resource]);
    retired.add(b.id);
  }
  if (!retired.size) return;
  town.placed = town.placed.filter(b => !retired.has(b.id));
  for (const p of town.folk) {
    const order = p.task === Activity.Building && retired.has(p.taskSite);
    const supply = !p.supplyRoad && retired.has(p.supplyTarget);
    if (order) {
      p.task = Activity.Idle;
      p.taskSite = -1;
      p.ordered = p.approachingOrder = p.aggressive = false;
      p.autoMode = true;
    }
    if (supply) p.supplyTarget = -1;
    // The work order can be suspended while a resident rests, fights or receives care.
    // A road crew can also be fetching a surplus from a wall. Only that trip ends.
    const supplying = [Activity.FetchingMaterials, Activity.DeliveringMaterials, Activity.WaitingMaterials].includes(p.activity);
    const clearingSite = [Activity.Idle, Activity.Moving, Activity.Holding, Activity.Felling, Activity.Mining, Activity.Collecting].includes(p.activity);
    if ((order && clearingSite) || (p.activity === Activity.Building && retired.has(p.target)) ||
        (supplying && (order || supply)) || (p.activity === Activity.FetchingMaterials && retired.has(p.target))) {
      p.activity = Activity.Idle;
      p.tree = p.target = -1;
      p.path = [];
      p.until = town.time;
    }
  }
  for (const beast of town.beasts) {
    if (!beast.raider || !retired.has(beast.prey)) continue;
    beast.prey = -1;
    beast.path = [];
  }
}
/** Earlier watchtowers and training yards had posts that could still be assigned in a saved game. */
function releaseFormerWorkers(town: SaveTown): void {
  const former = new Set<number>();
  for (const b of town.placed) {
    if (b.kind !== Structure.Watchtower && b.kind !== Structure.TrainingYard) continue;
    former.add(b.id);
    if (b.wanted > 0) b.wanted = 0;
  }
  for (const p of town.folk) {
    const hadJob = former.has(p.job), hadOrder = p.task === Activity.Working && former.has(p.taskSite);
    // A freshly issued work order can be walking before it has a doorway target.
    const destination = hadOrder && p.target < 0 ? p.taskSite : p.target;
    if (hadJob) p.job = -1;
    if (hadOrder) {
      p.task = Activity.Idle;
      p.taskSite = -1;
      p.autoMode = true;
      p.approachingOrder = p.ordered = false;
    }
    if (former.has(destination) && (p.activity === Activity.Working || ((hadJob || hadOrder) && p.activity === Activity.Moving))) {
      if (p.inside || p.crossingDoorway()) p.position = town.building(destination)!.door();
      p.inside = false;
      p.doorway = 0;
      p.path = [];
      p.activity = Activity.Idle;
      p.target = -1;
      p.until = town.time;
    }
  }
}
/** Before station levels: a workbench is level 1; a weaponsmith or an armorer becomes a smithy of level 2, or 3 once a
 *  floor has been cleared (iron was theirs then); nobody keeps a job at it, since a smithy has none. */
function settleOldStations(town: SaveTown): void {
  const floors = town.depth.reduce((sum, n) => sum + n, 0);
  for (const b of town.placed) {
    if (b.kind === Structure.Workbench) b.variant = levelVariant(1);
    else if (b.kind === Structure.Weaponsmith || b.kind === Structure.Armorer) {
      b.kind = Structure.Weaponsmith;
      b.variant = levelVariant(floors > 0 ? 3 : 2);
      for (const p of town.folk) if (p.job === b.id) p.job = -1;
    }
  }
}
let lastEncodedSize = 1024;
/** The save without its checksum; sealSave finishes it, on any thread. */
/** A save counts loose loads into the settlement's stores (`ground-loads.ts`). */
export function encodeTownPayload(town: SaveTown): Uint8Array {
  return withGroundLoads(town, encodePayload);
}
function withGroundLoads<T>(town: SaveTown, encode: (town: SaveTown) => T): T {
  if (!town.behaviour.loads.length) return encode(town);
  const stock = town.settlement(town.camp()?.id ?? -1).stock,
    before = stock.clone();
  stock.add(loadsOnGround(town));
  try {
    return encode(town);
  } finally {
    Object.assign(stock, before);
  }
}
/** Send to the save worker or stringify during this tick, while the named entity fields still describe it. */
export function playerCheckpoint(town: SaveTown, boundary?: RoundBoundary): PlayerCheckpoint {
  const entities = { units: [], creatures: [], buildings: [] };
  const archive = new CheckpointArchive(entities);
  const shore = captureShore(town.world);
  withGroundLoads(town, (state) => townFields(archive, state, false));
  return { format: 'GoldFantasy-round-1', shore, boundary, ...entities, state: archive.buffer() };
}
function encodePayload(town: SaveTown): Uint8Array {
  // Saves of one session are about the same size; starting there skips the regrowth copies.
  const a = new SaveArchive(false, new Uint8Array(lastEncodedSize));
  // Preserve historical v7/v8 encodings unless the settlement uses v9 state.
  const refined = (resources: Resources) => resources.planks !== 0 || resources.cutStone !== 0;
  const newMaterials = (materials: ConstructionMaterials) =>
    refined(materials.required) || refined(materials.delivered);
  const extended =
    town.folk.some(
      (p) =>
        p.hydration !== 1 ||
        p.hunting ||
        p.attackPerson >= 0 ||
        p.workField >= 0 ||
        (p.carrying > 0 && (p.carriedProduct === Product.Planks || p.carriedProduct === Product.CutStone)),
    ) ||
    town.beasts.some((m) => m.strength !== 1) ||
    town.timberEvents.some((event) => event.kind >= TreeWorkKind.Regrow) ||
    town.placed.some(
      (b) =>
        b.kind >= Structure.Sawmill ||
        b.productionProgress > 0 ||
        b.repairCredit > 0 ||
        b.repairPending ||
        newMaterials(b.materials),
    ) ||
    town.network.list.some((r) => newMaterials(r.materials)) ||
    [town.provisions, ...town.villages].some((v) => refined(v.stock));
  const allegiance =
    town.neutralSettlements.length > 0 ||
    town.folk.some(
      (p) =>
        p.faction !== 0 ||
        p.stressRecovery ||
        p.lastBreakdownAt !== -1 ||
        p.trained ||
        p.trainingCalling !== -1 ||
        p.activity === Activity.Training,
    ) ||
    town.placed.some((b) => b.faction !== 0 || b.devotionDueDay !== -1 || b.trainingCount !== 0) ||
    town.network.list.some((r) => r.faction !== 0) ||
    town.farmland.some((field) => field.faction !== 0) ||
    [town.provisions, ...town.villages].some((v) => v.faction !== 0);
  const equipment = town.folk.some(p => p.inventory.some(Boolean) || equipmentSlots.some(slot => p.equipment[slot] >= 0) || p.craftItem !== null || p.craftWorkshop >= 0 || p.craftProgress !== 0 || p.activity === Activity.Crafting || p.task === Activity.Crafting);
  for (const p of town.folk) if (!validInventory(p)) throw new Error('Invalid inventory');
  const bones = [town.provisions, ...town.villages].some(v => v.stock.bones !== 0) ||
    town.placed.some(b => b.materials.required.bones !== 0 || b.materials.delivered.bones !== 0) ||
    town.network.list.some(r => r.materials.required.bones !== 0 || r.materials.delivered.bones !== 0) ||
    town.folk.some(p => p.carriedProduct === Product.Bones && p.carrying > 0);
  // Version 15 carries the combat record: downed and wounded residents, kills,
  // abilities, monster ranks, the fallen and the chronicle of deeds.
  const combat =
    town.fallen.length > 0 ||
    Object.values(town.chronicle).some((count) => count !== 0) ||
    town.realmPatrol.length > 0 ||
    town.realmBroodCalled ||
    town.wardUntil > 0 ||
    town.folk.some(
      (p) =>
        p.downedAt >= 0 ||
        p.kills > 0 ||
        p.abilityReadyAt > 0 ||
        p.abilityUntil > 0 ||
        p.abilityAuto !== -1 ||
        p.woundDays > 0,
    ) ||
    [...town.beasts, ...town.animals].some((m) => m.rank !== MonsterRank.Grunt || m.vigor > 0 || m.windupUntil >= 0);
  // Version 16 carries second skills, hold position and the swarm ranks with their dens.
  const swarm =
    town.folk.some((p) => p.abilityReadyAt2 > 0 || p.abilityUntil2 > 0 || p.abilityAuto2 !== -1 || p.holding) ||
    [...town.beasts, ...town.animals].some((m) => m.rank > MonsterRank.Guardian || m.brood !== -1);
  // Version 19 carries station levels (in a station's variant) and upgrade orders; a smithy of any level needs it,
  // since older saves hold weaponsmiths with a random look that are read as levels by rule.
  const stations =
    town.placed.some((b) => b.kind === Structure.Weaponsmith || b.kind === Structure.Armorer || (b.kind === Structure.Workbench && b.variant !== 0)) ||
    town.folk.some((p) => craftOrder(p.craftItem)?.kind === 'upgrade' || craftOrder(p.craftItem)?.kind === 'station');
  // Version 17 carries which first-time explanations the player has been given.
  // Version 18 carries Thor's visits, once the settlement has called him.
  // Ore veins and frostwood stands are derived from the terrain. Only possessions, recipes and the foundry need v21.
  const regional = (r: Resources) => craftMaterialKeys.some((key) => r[key] !== 0);
  const newItem = (id: string) => {
    const item = itemSpec(id);
    return !!item && (item.product > Product.Bones || item.tier >= 4 || id === 'snow-boots');
  };
  const foundry = [town.provisions, ...town.villages, ...town.neutralSettlements].some((v) => regional(v.stock)) ||
    regional(town.realmLoot) || town.placed.some((b) => b.kind === Structure.Foundry) ||
    [...town.placed, ...town.network.list].some((site) => regional(site.materials.required) || regional(site.materials.delivered)) ||
    town.folk.some((p) => {
      const making = orderItem(p.craftItem);
      return (p.carrying > 0 && p.carriedProduct > Product.Bones) || p.inventory.some((s) => s && newItem(s.item)) ||
        (making && (newItem(making.id) || making.id === 'boots'));
    });
  const expedition = town.firstExpedition.departureSeconds >= 0 || town.firstExpedition.withdrew ||
    town.firstExpedition.slam !== FirstSlam.Unseen || !!town.world.passageCells ||
    town.folk.some((p) => p.inventory.some((s) => s?.item === 'embersteel-boots') || orderItem(p.craftItem)?.lavaProof);
  const specializedPens = town.placed.some(b => livestockRecipe(b.kind)) ||
    town.folk.some(p => isRanchHarvest(p.task) || p.task === Activity.Herding) || town.animals.some(a => a.pen >= 0);
  const refining = town.folk.some(p => p.refining !== Product.None);
  const siege = town.folk.some(p => targetedDungeon(p) >= 0);
  // Older readers accepted level 30 only as the cap, with no experience carried toward the next level.
  const campaign = town.sieges.some(Boolean) || town.folk.some(p => p.level > 30 || (p.level === 30 && p.experience > 0));
  const levelledMonsters = town.beasts.some(m => m.level > 1);
  // Version 28 records that active monsters already carry the new health and attack values.
  const balancedMonsters = town.beasts.some(m => m.vigor > 0);
  // A keeper can bring livestock across a regional boundary. They can still be there after the pen is gone.
  const pasture = town.placed.some(b => b.pasture.length) ||
    town.animals.some(m => livestockKind(m.animal) && town.world.regionAt(m.position) !== Region.Middle);
  const partlyMined = town.world.tiles.some(tile => tile.miningStage);
  // A marching wave carries its retuned strength, even if an early archive lacked its full health.
  const marchingRaid = town.beasts.some(m => m.raider);
  // Version 33 knows the campfire, a building of its own.
  const campfire = town.placed.some(b => b.kind === Structure.Campfire);
  // Version 34 knows the wall (the `walls` experiment).
  const walled = town.placed.some(b => b.kind === Structure.Wall);
  a.formatVersion = walled ? 34 : campfire ? 33 : marchingRaid ? 32 : partlyMined ? 31 : pasture ? 30 : specializedPens || town.farmland.some(field => field.cropProgress > 1) ? 29 : balancedMonsters ? 28 : campaign ? 27 : levelledMonsters ? 26 : siege ? 25 : refining ? 23 : expedition ? 22 : foundry ? 21 : town.folk.some((p) => p.birthStrength !== 0 || p.birthVitality !== 0)
    ? 20
    : stations
    ? 19
    : town.thor.present || town.thor.visits > 0 || town.thor.nextVisit >= 0
    ? 18
    : town.told.length > 0
    ? 17
    : swarm
    ? 16
    : combat
    ? 15
    : town.farmland.some((field) => field.tilled < 1)
    ? 14
    : town.realmGate >= 0
    ? 13
    : bones
    ? 12
    : equipment
    ? 11
    : allegiance
    ? 10
    : extended
      ? 9
      : town.folk.some((p) => p.recoveringRest || p.recoveringHealth)
        ? 8
        : 7;
  a.fields(
    {
      version: a.formatVersion,
      endian: 0x01020304,
      appearanceSize: nativeAppearanceSize,
      climateSize: nativeClimateSize,
    },
    { version: u32, endian: u32, appearanceSize: u32, climateSize: u32 },
  );
  townFields(a, town);
  lastEncodedSize = a.cursor + 4096;
  return a.buffer();
}
export function encodeTown(town: SaveTown): string {
  const text = sealSave(encodeTownPayload(town));
  if (text.length > maxSaveBytes) throw new Error('Save exceeds size limit');
  return text;
}
export function decodeTown<T extends SaveTown>(encoded: string, create: (map: WorldMap) => T): T {
  if (encoded.length > maxSaveBytes) throw new Error('Save exceeds size limit');
  if (encoded.startsWith('{')) {
    const data = parseCheckpoint(encoded);
    const archive = new CheckpointArchive(data, true, data.state);
    const town = create(new WorldMap());
    town.world = restoreShore(data.shore);
    townFields(archive, town, false);
    archive.checkEnd();
    if (town.folk.some(isOdin)) gatherOldStores(town);
    restoreSprouts(town);
    restoreRoundBoundary(town, data.boundary);
    return town;
  }
  if (!encoded.startsWith('GoldFantasy-save\n')) throw new Error('Not a GoldFantasy save');
  const data = encoded.slice(17);
  if (data.length % 2 || data.length < 40) throw new Error('Invalid save length');
  const bytes = new Uint8Array(data.length / 2);
  const nibble = (c: number) => {
    if (c >= 48 && c <= 57) return c - 48;
    if (c >= 97 && c <= 102) return c - 97 + 10;
    throw new Error('Invalid save encoding');
  };
  for (let i = 0; i < data.length; i += 2)
    bytes[i / 2] = nibble(data.charCodeAt(i)) * 16 + nibble(data.charCodeAt(i + 1));
  const checksum = u64.read(new SaveArchive(true, bytes.subarray(bytes.length - 8))),
    payload = bytes.subarray(0, bytes.length - 8);
  if (digest(payload) !== checksum) throw new Error('Save checksum mismatch');
  const a = new SaveArchive(true, payload),
    version = u32.read(a),
    endian = u32.read(a),
    appearanceSize = u32.read(a);
  let climateSize = 0;
  if (version >= 2 && version <= 34) climateSize = u32.read(a);
  if (
    version < 2 ||
    version > 34 ||
    endian !== 0x01020304 ||
    appearanceSize !== nativeAppearanceSize ||
    climateSize !== nativeClimateSize
  )
    throw new Error('Unsupported save version');
  const read = (legacyV6MonsterTags = false) => {
    const archive = new SaveArchive(true, payload);
    archive.cursor = a.cursor;
    archive.formatVersion = version;
    archive.legacyV6MonsterTags = legacyV6MonsterTags;
    const town = create(new WorldMap());
    townFields(archive, town);
    if (archive.remaining()) throw new Error('Unexpected trailing save data');
    if (town.folk.some(isOdin)) gatherOldStores(town);
    restoreSprouts(town);
    return town;
  };
  try {
    return read();
  } catch (error) {
    // Preserve saves produced by the first exact migration. The corrected native
    // layout is always attempted first; both readers require a valid full archive.
    if (version === 6) {
      try {
        return read(true);
      } catch {
        /* Report the current native layout's error. */
      }
    }
    throw error;
  }
}
