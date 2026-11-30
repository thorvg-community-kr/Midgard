import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { doAct } from '../../packages/engine/src/odin-act';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point } from '../../packages/engine/src/geometry';
import { heldAmount } from '../../packages/engine/src/carried-resources';
import { Activity } from '../../packages/engine/src/person';
import { Product, Resources, Structure } from '../../packages/engine/src/building-catalog';
import type { Town } from '../../packages/engine/src/town';
import type { Building } from '../../packages/engine/src/town-models';

/** The founding shore with a finished camp, empty stores, `count` free tree children and a watchtower staked by the camp. */
function shore(count: number): { town: Town; tower: Building } {
  const town = newOdinTown(5),
    odin = odinOf(town)!;
  expect(town.place(Structure.Storehouse, town.world.camp(), 0)).toBe(true);
  const camp = town.placed.at(-1)!;
  camp.progress = 1;
  ++town.changes;
  const stock = town.stock(camp.village);
  stock.wood = stock.stone = 0;
  for (let i = 0; i < count; ++i)
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + (i % 3) * 0.5, odin.position.y + Math.floor(i / 3) * 0.5)));
  setShare(town, 0);
  let tower: Building | undefined;
  for (let ring = 4; ring < 9 && !tower; ++ring)
    for (let k = 0; k < 12 && !tower; ++k)
      if (town.place(Structure.Watchtower, town.grid.nearestWalkable(point(camp.center.x + ring * Math.cos(k / 2), camp.center.y + ring * Math.sin(k / 2))), 0))
        tower = town.placed.at(-1)!;
  expect(tower).toBeDefined();
  return { town, tower: tower! };
}

describe('nobody stands waiting for materials', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('a crowd at a site lacking wood and stone gathers or goes to other work, and the site is built', () => {
    const { town, tower } = shore(30);
    let waiting = 0;
    for (let t = 0; t < 2400 && !tower.built(); ++t) {
      noteOdinInput(town);
      town.advance(0.1);
      for (const p of town.folk) if (p.activity === Activity.WaitingMaterials) ++waiting;
    }
    expect(tower.built()).toBe(true);
    expect(waiting).toBe(0);
  });

  it('a unit sent to a site with nothing to build with goes to the wood first and arrives carrying it', () => {
    const { town, tower } = shore(1),
      [unit] = town.folk.filter((p) => p !== odinOf(town));
    tower.materials.required = new Resources(0, 3);
    const door = tower.door();
    unit.position = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((k) => town.grid.nearestWalkable(point(door.x + 9 * Math.cos(k * 0.785), door.y + 9 * Math.sin(k * 0.785))))
      .find((at) => town.grid.path(at, door).length > 0)!;
    expect(town.orderBuild([unit.id], tower.id)).toBe(true);
    // Not a step toward the site: it sets out for a tree from where it stands.
    expect(unit.activity).toBe(Activity.Felling);
    let arrived = false;
    for (let t = 0; t < 1200 && !arrived; ++t) {
      noteOdinInput(town);
      town.advance(0.1);
      if (distance(unit.position, door) < 1.5) {
        arrived = true;
        expect(heldAmount(unit, Product.Wood) + tower.materials.delivered.wood).toBeGreaterThan(0);
      }
    }
    expect(arrived).toBe(true);
  });

  it('Odin at a site whose lack someone else is bringing goes on to his next act at once', () => {
    const { town, tower } = shore(1),
      odin = odinOf(town)!,
      [carrier] = town.folk.filter((p) => p !== odin);
    tower.materials.required = new Resources(0, 0, 3);
    // The one tree child brings the stone from far off: there is nothing for Odin to fetch or hammer on.
    const far = [0, 1, 2, 3, 4, 5, 6, 7]
      .map((k) => town.grid.nearestWalkable(point(tower.center.x + 20 * Math.cos(k * 0.785), tower.center.y + 20 * Math.sin(k * 0.785))))
      .find((at) => town.grid.path(at, tower.door()).length > 0)!;
    carrier.position = far;
    carrier.task = Activity.Building;
    carrier.taskSite = carrier.supplyTarget = tower.id;
    carrier.supplyRoad = false;
    carrier.carriedProduct = Product.Stone;
    carrier.carrying = 3;
    expect(town.walkTo(carrier, tower.door())).toBe(true);
    carrier.activity = Activity.DeliveringMaterials;
    expect(doAct(town, { kind: 'build', id: tower.id, at: tower.door(), word: 'Build' }, true)).toBe(true);
    let left = false;
    for (let t = 0; t < 100 && !left; ++t) {
      noteOdinInput(town);
      town.advance(0.1);
      expect(odin.activity).not.toBe(Activity.WaitingMaterials);
      left = odin.task !== Activity.Building;
    }
    expect(left).toBe(true);
    expect(tower.materials.delivered.stone).toBe(0);
  });
});
