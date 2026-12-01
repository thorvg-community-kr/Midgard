import { Building } from '../../packages/engine/src/town-models';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { setShare } from '../../packages/engine/src/odin-band';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { layLoad } from '../../packages/engine/src/ground-loads';
import { addInventory } from '../../packages/engine/src/equipment';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, type Person } from '../../packages/engine/src/person';
import { Product, Resources, Structure } from '../../packages/engine/src/building-catalog';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import type { Town } from '../../packages/engine/src/town';
/** A new game without the fire it is given (`first-fire.ts`): what this file tests stands on bare ground. */
const bareTown = (seed: number) => {
  const town = newOdinTown(seed);
  town.placed.length = 0;
  ++town.changes;
  return town;
};

/** The player keeps a hand on Odin: he takes nothing up himself. */
function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    noteOdinInput(town);
    town.advance(0.1);
  }
}
/** The founding shore with its camp built and `count` tree children beside Odin. */
function shore(count: number, share = 0): { town: Town; odin: Person; units: Person[] } {
  const town = bareTown(5),
    odin = odinOf(town)!;
  expect(town.place(Structure.Storehouse, town.world.camp(), 0)).toBe(true);
  town.placed.at(-1)!.progress = 1;
  ++town.changes;
  const units = Array.from({ length: count }, (_, i) =>
    makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 1 + i * 0.5, odin.position.y))),
  );
  setShare(town, share);
  noteOdinInput(town);
  return { town, odin, units };
}
/** A walkable spot `gap` tiles east of `from`, exactly that far. */
function east(town: Town, from: Point, gap: number): Point {
  const at = point(from.x + gap, from.y);
  expect(town.grid.walkable(at)).toBe(true);
  return at;
}

describe('a pack of one', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);
  it('puts each unit it gathers straight into the stores, carrying none, and goes back to the same tree for the next', () => {
    const { town, units } = shore(1),
      [p] = units,
      deposits: number[] = [];
    let most = 0,
      cell = -1,
      trees = 0,
      wood = town.stock().wood;
    for (let i = 0; i < 1200 && deposits.length < 2; ++i) {
      advance(town, 0.1);
      most = Math.max(most, p.carrying);
      if (town.stock().wood !== wood) deposits.push(town.stock().wood - wood);
      wood = town.stock().wood;
      if (cell < 0 && p.activity === Activity.Felling) {
        cell = p.tree;
        trees = town.world.tiles[cell].trees;
      }
    }
    expect(deposits).toEqual([1, 1]);
    expect(most).toBe(0);
    // Two units taken, the tree it began on still stands.
    expect(town.world.tiles[cell].trees).toBe(trees);
    expect(p.task).toBe(Activity.Felling);
    expect(p.taskSite).toBe(cell);
  });
});

describe("Odin's pouch and the shared stores", () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);
  it('puts a child’s load into the stores where it stands, and keeps a lost store’s stock in the one pool', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const at = town.world.camp(), p = makeSprout(town, TreeSpecies.GreenFir, odin.position);
    const build = (kind: Structure, dx: number) => {
      const b = new Building(town.nextId++, kind, point(at.x + dx, at.y + 3), 0, 0);
      town.placed.push(b);
      return b;
    };
    build(Structure.Tent, 0);
    p.position = town.grid.nearestWalkable(point(odin.position.x + 5, odin.position.y));
    p.carriedProduct = Product.Stone;
    p.carrying = 1;
    const stone = town.stock().stone;
    // No walk: what it holds goes into the stores where it stands.
    expect(town.haulCargo(p)).toBe(false);
    expect([p.carrying, town.stock().stone]).toEqual([0, stone + 1]);
    const timber = build(Structure.WoodStore, 3);
    build(Structure.StoneStore, 6);
    build(Structure.Storehouse, 9);
    town.stock(timber.id).wood = 610;
    town.raze(timber.id);
    expect(town.stock().wood).toBe(610);
  });
  it('takes a load put down however far from Odin straight into the stores, laying nothing on the ground', () => {
    const { town, odin } = shore(0),
      stock = town.stock(town.placed[0].id);
    stock.wood = 0;
    layLoad(town, east(town, odin.position, 9), Product.Wood, 3);
    expect(stock.wood).toBe(3);
    expect(town.behaviour.loads).toHaveLength(0);
  });
  it('draws in a load however much the stores hold, and empties what an older save left in his pack', () => {
    const { town, odin } = shore(0),
      seat = town.placed[0],
      stock = town.stock(seat.id);
    stock.wood = 5000;
    layLoad(town, east(town, odin.position, 0.5), Product.Wood, 5);
    expect(addInventory(odin, 'stone', 12)).toBe(true);
    stock.stone = 0;
    advance(town, 0.1);
    expect(stock.wood).toBe(5005);
    expect(town.behaviour.loads).toHaveLength(0);
    expect(stock.stone).toBe(12);
    expect(odin.inventory.some((stack) => stack?.item === 'stone')).toBe(false);
  });
  it('builds a far site out of the stores, and a tree child building near Odin receives from him', () => {
    const { town, odin, units } = shore(1);
    town.told.push('perk:set:homes');
    const stock = town.stock(town.placed[0].id);
    stock.wood = 8;
    stock.stone = 0;
    // A tent well away from the seat, Odin and the tree child beside it.
    const seat = { ...town.placed[0].center },
      [child] = units;
    let at = seat,
      staked = false;
    for (let k = 0; k < 24 && !staked; ++k) {
      at = town.grid.nearestWalkable(point(seat.x + 14 * Math.cos(k / 4), seat.y + 14 * Math.sin(k / 4)));
      town.reveal(at.x, at.y, 6);
      // Clear ground: no tree on the site to fell first.
      for (let y = Math.floor(at.y) - 2; y <= Math.floor(at.y) + 2; ++y)
        for (let x = Math.floor(at.x) - 2; x <= Math.floor(at.x) + 2; ++x) if (town.world.inside(x, y)) town.world.at(x, y).trees = 0;
      ++town.changes;
      // A building is staked where Odin stands.
      odin.position = town.grid.nearestWalkable(point(at.x + 2, at.y + 1));
      staked = town.place(Structure.Tent, at, 0);
    }
    expect(staked).toBe(true);
    odin.path = [];
    child.position = town.grid.nearestWalkable(point(at.x - 2, at.y + 1));
    child.path = [];
    const tent = town.placed.at(-1)!;
    expect(town.orderBuild([child.id], tent.id)).toBe(true);
    const given = () => town.behaviour.poolMoves.find((move) => move.kind === 'give');
    let before = stock.wood;
    for (let i = 0; i < 200 && !given(); ++i) {
      before = stock.wood;
      advance(town, 0.1);
    }
    // Its first one flew from Odin into its hands, out of the stores.
    expect(given()).toMatchObject({ product: Product.Wood, count: 1, to: child.id });
    expect(stock.wood).toBe(before - 1);
    // Odin builds it himself: the rest comes straight out of the stores.
    const act = actOn(town, 'building', tent.id)!;
    expect(act.kind).toBe('build');
    expect(performAct(town, act)).toBe(true);
    for (let i = 0; i < 300 && tent.materials.delivered.wood < 5; ++i) advance(town, 0.1);
    expect(tent.materials.delivered.wood).toBeGreaterThanOrEqual(5);
  });
});
