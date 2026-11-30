import { choosePerk } from '../../packages/engine/src/odin-perks';
import { describe, expect, it, onTestFinished } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { bandAttack } from '../../packages/engine/src/odin-band';
import { distance, point, segmentDistance } from '../../packages/engine/src/geometry';
import { shapingOf } from '../../packages/engine/src/shore-shaping';
import { Terrain, isWater, unsafeGround, Layer, DungeonKind } from '../../packages/engine/src/world-types';
import { WorldMap } from '../../packages/engine/src/world-map';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { gateSealed, Saga, sagaState, sealable } from '../../packages/engine/src/gate-seals';
import { purifyDungeon, landRenewal } from '../../packages/engine/src/purified-land';
import { Activity, Calling, Role } from '../../packages/engine/src/person';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { heldAmount } from '../../packages/engine/src/carried-resources';
import { loadsOnGround } from '../../packages/engine/src/ground-loads';
import { harvestProduct } from '../../packages/engine/src/harvest-material';
import { deposit } from '../../packages/engine/src/mining';
import { roadShovel } from '../../packages/engine/src/equipment';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { monsterEntrance } from '../../packages/engine/src/town-monsters';
import { dungeonStatus, targetedDungeon } from '../../packages/engine/src/dungeon-siege';
import type { Town } from '../../packages/engine/src/town';

function workUntil(town: Town, complete: () => boolean, seconds = 120): void {
  for (let i = 0; i < seconds * 4 && !complete(); i++) town.advance(0.25);
  expect(complete()).toBe(true);
}

function nearbyMaterial(town: Town, product: Product.Wood | Product.Stone): number {
  const world = town.world,
    odin = odinOf(town)!,
    stone = product === Product.Stone,
    sites = [];
  for (let y = 0; y < world.height(); y++)
    for (let x = 0; x < world.width(); x++) {
      const at = point(x + 0.5, y + 0.5),
        gap = distance(odin.position, at);
      if (
        gap > 30 ||
        !(stone ? deposit(world, x, y) : world.at(x, y).trees) ||
        harvestProduct(world, x, y, stone) !== product
      )
        continue;
      sites.push({ cell: y * world.width() + x, at, gap });
    }
  for (const { cell, at } of sites.sort((a, b) => a.gap - b.gap)) {
    town.reveal(at.x, at.y, 2);
    if (town.orderHarvest([odin.id], cell, product)) return cell;
  }
  throw Error('No reachable material on the founding shore');
}

describe('Odin in the settlement world', () => {
  it('keeps the normal map and lets Odin walk', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      map = WorldMap.generate(5);
    expect(town.world.width()).toBe(176);
    expect(town.world.height()).toBe(176);
    expect(town.world.camp()).toEqual(map.camp());
    expect(town.world.sites[0].origin).toEqual(map.sites[0].origin);
    // The map as generated, but for the strand the shore is shaped with on the screen's right (`shore-shaping.ts`).
    const strand = shapingOf(town.world)!.strand, stride = map.width() * 2 + 1, shaped = town.world.layer(Layer.Land), grown = map.layer(Layer.Land);
    const changed = [...grown.keys()].filter((k) => shaped[k] !== grown[k]).map((k) => point((k % stride) / 2, Math.floor(k / stride) / 2));
    expect(changed.length).toBeGreaterThan(0);
    expect(changed.every((p) => Math.min(distance(p, strand.to), segmentDistance(p, strand.from, strand.to)) < 8)).toBe(true);
    expect(town.folk.map((p) => p.name)).toEqual(['Odin']);
    expect(town.population()).toBe(0);
    expect(sagaState(town)).toBe(Saga.Playing);
    const start = { ...odin.position };
    steerOdin(town, point(1, 0));
    town.advance(2);
    steerOdin(town, point());
    expect(distance(odin.position, start)).toBeGreaterThan(2);
  });
  it('restores a visiting Odin from an older save as a worker and resumes an unfinished harvest', () => {
    const old = newOdinTown(5),
      original = odinOf(old)!;
    original.role = Role.Guest;
    original.calling = Calling.Traveller;
    original.past = '';
    original.look = 42;
    original.autoMode = true;
    const town = loadSavedTown(encodeTown(old)),
      p = odinOf(town)!;
    expect([p.role, p.calling, p.autoMode]).toEqual([Role.Resident, Calling.Settler, false]);
    const cell = nearbyMaterial(town, Product.Wood),
      before = town.world.tiles[cell].trees;
    workUntil(town, () => p.activity === Activity.Felling && !p.moving());
    const saved = loadSavedTown(encodeTown(town)),
      wood = saved.stock().wood;
    // What he fells goes into the stores: his pouch is the seat's stores.
    workUntil(saved, () => saved.stock().wood > wood);
    expect(saved.world.tiles[cell].trees).toBe(before - 1);
    expect(saved.population()).toBe(0);
  });
  it('releases the tree on manual movement and mines stone into the stores', () => {
    const town = newOdinTown(5),
      p = odinOf(town)!;
    const cell = nearbyMaterial(town, Product.Wood),
      map = town.world,
      trees = map.tiles[cell].trees;
    workUntil(town, () => p.activity === Activity.Felling && !p.moving());
    steerOdin(town, point(1, 0));
    town.advance(0.25);
    steerOdin(town, point());
    town.advance(0.9);
    expect(p.tree).toBe(-1);
    expect(map.tiles[cell].trees).toBe(trees);
    expect(heldAmount(p, Product.Wood)).toBe(0);
    const rock = nearbyMaterial(town, Product.Stone),
      stone = town.stock().stone;
    // What he mined is in the stores, his pouch, or still on the ground where it fell.
    workUntil(town, () => map.tiles[rock].quarried);
    town.advance(0.25);
    expect(town.stock().stone - stone + loadsOnGround(town).stone).toBeGreaterThan(0);
    expect(heldAmount(p, Product.Stone)).toBe(0);
  });
  it('builds his first tent alone and receives his shovel from Roads', () => {
    // The horde is not this test's subject: alone against it he would fight and not build.
    setInvasionDials({ stream: false });
    onTestFinished(resetInvasionDials);
    const town = newOdinTown(5),
      p = odinOf(town)!,
      home = town.world.camp();
    expect(town.place(Structure.Tent, home, 0)).toBe(true);
    const camp = town.placed[0];
    expect(town.orderBuild([p.id], camp.id)).toBe(true);
    workUntil(town, () => camp.built(), 360);
    choosePerk(town, 'set:campfire');
    const from = camp.door(),
      to = point(from.x + 4, from.y);
    const road = town.network.road(town.network.add([sharpAnchor(from), sharpAnchor(to)]))!;
    expect(roadShovel(p)).toBeNull();
    expect(town.orderRoadwork([p.id], road.id)).toBe(false);
    choosePerk(town, 'set:roads');
    expect(roadShovel(p)?.id).toBe('camp-shovel');
    expect(town.orderRoadwork([p.id], road.id)).toBe(true);
    workUntil(town, () => road.built >= 1);
  });
});
