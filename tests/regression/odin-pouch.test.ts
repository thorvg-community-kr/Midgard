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
import { drawReach, odinNearer } from '../../packages/engine/src/odin-pouch';
import { attackReach } from '../../packages/engine/src/equipment';
import { actOn, performAct } from '../../packages/engine/src/odin-act';
import type { Town } from '../../packages/engine/src/town';

/** The player keeps a hand on Odin: he takes nothing up himself. */
function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    noteOdinInput(town);
    town.advance(0.1);
  }
}
/** The founding shore with its camp built and `count` tree children beside Odin. */
function shore(count: number, share = 0): { town: Town; odin: Person; units: Person[] } {
  const town = newOdinTown(5),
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
  it('takes one unit from a tree to the stores, and goes back to the same tree for the next', () => {
    const { town, units } = shore(1),
      [p] = units,
      deposits: number[] = [];
    let most = 0,
      cell = -1,
      trees = 0,
      held = 0,
      wood = town.stock().wood;
    for (let i = 0; i < 1200 && deposits.length < 2; ++i) {
      advance(town, 0.1);
      most = Math.max(most, p.carrying);
      // Put in at the store or given to Odin: either way into the stores.
      if (held > 0 && p.carrying === 0) deposits.push(town.stock().wood - wood);
      held = p.carrying;
      wood = town.stock().wood;
      if (cell < 0 && p.activity === Activity.Felling) {
        cell = p.tree;
        trees = town.world.tiles[cell].trees;
      }
    }
    expect(deposits).toEqual([1, 1]);
    expect(most).toBe(1);
    // Two trips taken, the tree it began on still stands.
    expect(town.world.tiles[cell].trees).toBe(trees);
    expect(p.task).toBe(Activity.Felling);
    expect(p.taskSite).toBe(cell);
  });
  it('brings what a follower gathers to Odin, into the stores within his reach', () => {
    const { town, odin, units } = shore(3, 1);
    // Odin off the camp, where the band settles round him, the camp farther than he is.
    odin.position = town.grid.nearestWalkable(point(odin.position.x + 8, odin.position.y - 5));
    odin.path = [];
    advance(town, 3);
    const follower = units[0],
      stock = town.stock(town.placed[0].id),
      before = stock.stone;
    follower.position = town.grid.nearestWalkable(point(odin.position.x + 5, odin.position.y + 1));
    follower.path = [];
    follower.activity = Activity.Idle;
    follower.tree = -1;
    follower.carriedProduct = Product.Stone;
    follower.carrying = 1;
    for (let i = 0; i < 100 && follower.carrying > 0; ++i) advance(town, 0.1);
    expect(follower.carrying).toBe(0);
    const reach = distance(follower.position, odin.position);
    expect(stock.stone).toBe(before + 1);
    // It walks until it is within the distance a one is handed over at, and no nearer than it must.
    expect(reach).toBeLessThanOrEqual(3);
    expect(reach).toBeGreaterThan(2);
    expect(town.behaviour.poolMoves.at(-1)).toMatchObject({ kind: 'into', product: Product.Stone, count: 1 });
  });
  it('takes its one to the nearer of Odin and the store', () => {
    const { town, odin, units } = shore(1),
      [p] = units,
      camp = town.placed[0],
      door = camp.door();
    const carry = (at: Point) => {
      p.position = town.grid.nearestWalkable(at);
      p.path = [];
      p.task = p.activity = Activity.Idle;
      p.carriedProduct = Product.Wood;
      p.carrying = 1;
      expect(town.haulCargo(p)).toBe(true);
    };
    // Odin twelve tiles off the store, the worker four from him: to Odin.
    odin.position = town.grid.nearestWalkable(point(door.x + 12, door.y));
    odin.path = [];
    carry(point(odin.position.x - 4, odin.position.y));
    expect(odinNearer(town, p, door)).toBe(true);
    expect(p.target).toBe(-1);
    expect(distance(p.path.at(-1)!, odin.position)).toBeLessThan(1);
    // The worker two tiles from the store: to the store.
    carry(point(door.x + 2, door.y));
    expect(odinNearer(town, p, door)).toBe(false);
    expect(p.target).toBe(camp.id);
    // The same door takes uncapped resources into the shared pool.
    p.position = door;
    p.path = [];
    p.carriedProduct = Product.Goods;
    p.carrying = 1;
    town.stock().gold = 200;
    expect(town.cargoStorage(p.position, Product.Goods)?.id).toBe(camp.id);
    town.arrive(p);
    expect([p.carrying, town.stock().gold]).toEqual([0, 201]);
  });
});

describe("Odin's pouch and the shared stores", () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);
  it('adds each store to one pool and takes a child’s load to Odin before any store stands', () => {
    const town = newOdinTown(5), odin = odinOf(town)!;
    const at = town.world.camp(), p = makeSprout(town, TreeSpecies.GreenFir, odin.position);
    const rooms = () => [town.capacity().wood, town.capacity().planks, town.capacity().stone, town.capacity().cutStone, town.capacity().bones];
    const build = (kind: Structure, dx: number) => {
      const b = new Building(town.nextId++, kind, point(at.x + dx, at.y + 3), 0, 0);
      town.placed.push(b);
      return b;
    };
    build(Structure.Tent, 0);
    expect(rooms()).toEqual([120, 120, 120, 120, 120]);
    p.position = town.grid.nearestWalkable(point(odin.position.x + 5, odin.position.y));
    p.carriedProduct = Product.Stone;
    p.carrying = 1;
    expect(town.haulCargo(p)).toBe(true);
    expect(p.target).toBe(-1);
    expect(distance(p.path.at(-1)!, odin.position)).toBeLessThan(1);
    const timber = build(Structure.WoodStore, 3);
    build(Structure.StoneStore, 6);
    build(Structure.Storehouse, 9);
    expect(rooms()).toEqual([660, 660, 660, 660, 420]);
    town.stock(timber.id).wood = 610;
    town.raze(timber.id);
    expect([town.stock().wood, town.capacity().wood]).toEqual([610, 420]);
  });
  it('draws a load within his spear\'s reach into the stores, not one just past it until "Odin\'s pull" widens his reach', () => {
    const { town, odin } = shore(0),
      stock = town.stock(town.placed[0].id);
    stock.wood = stock.stone = 0;
    const reach = drawReach(town);
    expect(reach).toBe(attackReach(odin));
    layLoad(town, east(town, odin.position, reach - 0.3), Product.Wood, 3);
    layLoad(town, east(town, odin.position, reach + 0.3), Product.Stone, 2);
    advance(town, 0.1);
    expect([stock.wood, stock.stone]).toEqual([3, 0]);
    expect(town.behaviour.loads.map((load) => [load.product, load.amount])).toEqual([[Product.Stone, 2]]);
    town.told.push('perk:odin:pull');
    advance(town, 0.1);
    expect(stock.stone).toBe(2);
    expect(town.behaviour.loads).toHaveLength(0);
    expect(odin.carrying).toBe(0);
  });
  it('leaves what the stores have no room for on the ground, and empties what an older save left in his pack', () => {
    const { town, odin } = shore(0),
      seat = town.placed[0],
      stock = town.stock(seat.id);
    stock.wood = town.capacity(seat.id).wood - 2;
    layLoad(town, east(town, odin.position, 0.5), Product.Wood, 5);
    expect(addInventory(odin, 'stone', 12)).toBe(true);
    stock.stone = 0;
    advance(town, 0.1);
    expect(stock.wood).toBe(town.capacity(seat.id).wood);
    expect(town.behaviour.loads.map((load) => load.amount)).toEqual([3]);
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
