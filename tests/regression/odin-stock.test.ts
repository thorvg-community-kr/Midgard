// Odin's stock: the settlement's gear, handed to the tree children by what they do, and made at the stations.
import { describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { Structure } from '../../packages/engine/src/building-catalog';
import { attackDamage } from '../../packages/engine/src/equipment';
import { point } from '../../packages/engine/src/geometry';
import { addStock, heldGear, stockCount, stockRows } from '../../packages/engine/src/odin-stock';
import { postBand, setShare } from '../../packages/engine/src/odin-band';
import { createFirstPeople, newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Activity, type Person } from '../../packages/engine/src/person';
import { encodeTown } from '../../packages/engine/src/save-game';
import { TreeSpecies, makeSprout } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { Building } from '../../packages/engine/src/town-models';

const held = (p: Person): string[] => heldGear(p).map((item) => item.id);
const rows = (town: Town): string[] => stockRows(town).map((row) => `${row.item.id} ${row.stock}+${row.hands}`);
const stand = (town: Town, kind: Structure, at = town.world.camp()): Building => {
  const b = new Building(town.nextId++, kind, { ...at }, 0, 0);
  town.placed.push(b);
  if (kind === Structure.Camp) town.foundSettlement(b.id);
  return b;
};
function child(town: Town): Person {
  const p = makeSprout(town, TreeSpecies.GreenFir, odinOf(town)!.position);
  // It stands idle: nothing in these tests is left to the scheduler.
  p.autoMode = false;
  return p;
}
function until(town: Town, done: () => boolean, seconds: number): boolean {
  for (let i = 0; i < seconds * 10 && !done(); ++i) town.advance(0.1);
  return done();
}

describe("Odin's stock", () => {
  it('starts a new game with a small wooden kit, and a game with residents has none', () => {
    const town = newOdinTown(5);
    expect(rows(town)).toEqual(['wooden-axe 2+0', 'wooden-pick 1+0', 'wooden-mallet 2+0', 'wooden-shovel 2+0', 'wooden-sword 1+0', 'short-bow 1+0']);
    createFirstPeople(town);
    expect(rows(town)).toEqual([]);
    expect(odinOf(town)!.inventory).toHaveLength(15);
  });
  it('hands a worker the tool of the work it begins, and a follower a weapon in its place', () => {
    const town = newOdinTown(5),
      p = child(town);
    expect(held(p)).toEqual([]);
    p.activity = Activity.Mining;
    town.advance(0.1);
    expect(held(p)).toEqual(['wooden-pick']);
    expect(p.gearedAt).toBeGreaterThan(0);
    // Another work: the pick goes back for the axe. With nothing at hand it keeps what it has.
    p.activity = Activity.Felling;
    town.advance(0.1);
    expect(held(p)).toEqual(['wooden-axe']);
    p.activity = Activity.Idle;
    town.advance(0.1);
    expect(held(p)).toEqual(['wooden-axe']);
    expect([stockCount(town, 'wooden-pick'), stockCount(town, 'wooden-axe')]).toEqual([1, 1]);
    // It follows Odin: the axe goes back and it takes a weapon, a blade before a bow.
    town.band.members = [p.id];
    town.advance(0.1);
    expect(held(p)).toEqual(['wooden-sword']);
    expect(stockCount(town, 'wooden-axe')).toBe(2);
    // Back to work: the weapon goes back.
    town.band.members = [];
    town.advance(0.1);
    expect(held(p)).toEqual([]);
    expect(stockCount(town, 'wooden-sword')).toBe(1);
  });
  it('lets a follower for whom the stock has no weapon fight with the tool it holds', () => {
    const town = newOdinTown(5),
      [a, b] = [child(town), child(town)];
    for (const p of [a, b]) p.activity = Activity.Felling;
    town.advance(0.1);
    expect([a, b].map(held)).toEqual([['wooden-axe'], ['wooden-axe']]);
    // Two follow and the stock has a sword and a bow: both are armed and give their axes back.
    town.band.members = [a.id, b.id];
    town.advance(0.1);
    expect([a, b].map(held)).toEqual([['wooden-sword'], ['short-bow']]);
    expect(stockCount(town, 'wooden-axe')).toBe(2);
    // A third follows with its axe: no weapon is left for it, so it keeps the axe and strikes with it.
    const c = child(town);
    c.activity = Activity.Felling;
    town.advance(0.1);
    town.band.members = [a.id, b.id, c.id];
    town.advance(0.1);
    expect(held(c)).toEqual(['wooden-axe']);
    expect(attackDamage(c)).toBeCloseTo(1.4, 6);
  });
  it('gives a tool that lies idle in one hand to whoever begins its work', () => {
    const town = newOdinTown(5),
      [a, b, c] = [child(town), child(town), child(town)];
    for (const p of [a, b]) p.activity = Activity.Felling;
    town.advance(0.1);
    for (const p of [a, b]) p.activity = Activity.Idle;
    town.advance(0.1);
    // Both stood down with their axes; the stock has none. A third begins to fell and takes one of them.
    expect([a, b].map(held)).toEqual([['wooden-axe'], ['wooden-axe']]);
    c.activity = Activity.Felling;
    town.advance(0.1);
    expect(held(c)).toEqual(['wooden-axe']);
    expect([a, b].map(held).flat()).toEqual(['wooden-axe']);
  });
  it('arms the band with the best first, and what a lost unit held goes to the next', () => {
    const town = newOdinTown(5),
      [a, b, c] = [child(town), child(town), child(town)];
    addStock(town, 'flint-sword');
    addStock(town, 'shield');
    // All of them follow: the share, not a list written by hand, decides who is of the band. Blades come before
    // bows, the better make first.
    setShare(town, 1);
    town.advance(0.1);
    expect([a, b, c].map(held)).toEqual([['flint-sword', 'shield'], ['wooden-sword'], ['short-bow']]);
    a.health = 0;
    town.strikeDown(a, 'Killed by monsters');
    // The flint sword and the shield are back and bettered the next in line at once.
    expect([b, c].map(held)).toEqual([['flint-sword', 'shield'], ['wooden-sword']]);
    expect(rows(town)).toContain('short-bow 1+0');
  });
  it('arms two swordsmen and two archers from two swords and two bows', () => {
    const town = newOdinTown(5),
      band = [child(town), child(town), child(town), child(town)];
    addStock(town, 'short-bow');
    addStock(town, 'wooden-sword');
    setShare(town, 1);
    town.advance(0.1);
    expect(band.map(held).sort()).toEqual([['short-bow'], ['short-bow'], ['wooden-sword'], ['wooden-sword']]);
  });
});

describe('a station of a tree-born game', () => {
  function workshop(): { town: Town; bench: Building; maker: Person } {
    const town = newOdinTown(5),
      at = town.world.camp();
    stand(town, Structure.Camp);
    const bench = stand(town, Structure.Workbench, point(at.x + 4, at.y));
    // A level 2 workbench makes stone tools.
    bench.variant = 1;
    town.stock().wood = 40;
    town.stock().stone = 40;
    return { town, bench, maker: child(town) };
  }
  it('makes the first make of a kind new, for the stock, and pays only when it is done', () => {
    const { town, bench } = workshop();
    expect(town.orderStockCraft(bench.id, 'wooden-pick')).toBe(true);
    expect(town.stock().wood).toBe(40);
    expect(until(town, () => stockCount(town, 'wooden-pick') === 2, 120)).toBe(true);
    expect([town.stock().wood, town.stock().stone]).toEqual([37, 39]);
    expect(town.told).toContain('stock-made-tool');
  });
  it('makes a better make out of one item of the make below: from the stock first, else out of a hand', () => {
    const { town, bench, maker } = workshop(),
      offer = () => town.stockOffers(bench.id).find((o) => o.item.id === 'stone-axe')!;
    expect([offer().from?.id, offer().reason]).toEqual(['wooden-axe', '']);
    expect(town.orderStockCraft(bench.id, 'stone-axe')).toBe(true);
    expect(until(town, () => stockCount(town, 'stone-axe') === 1, 120)).toBe(true);
    expect(rows(town).filter((row) => row.includes('axe'))).toEqual(['wooden-axe 1+0', 'stone-axe 1+0']);
    // The last wooden axe is in a hand: it is made better there.
    const feller = child(town);
    feller.activity = Activity.Felling;
    town.advance(0.1);
    expect(held(feller)).toEqual(['stone-axe']);
    feller.activity = Activity.Idle;
    expect(town.orderStockCraft(bench.id, 'stone-axe')).toBe(true);
    expect(until(town, () => maker.craftItem === null, 120)).toBe(true);
    expect(rows(town).filter((row) => row.includes('axe'))).toEqual(['stone-axe 1+1']);
    // With no wooden axe left, a stone axe cannot be ordered.
    expect(offer().reason).toBe('Needs one Wooden axe');
    expect(town.orderStockCraft(bench.id, 'stone-axe')).toBe(false);
  });
});

describe('saves', () => {
  it('carry the stock and what each tree child holds through a load', () => {
    const town = newOdinTown(5),
      [worker, follower] = [child(town), child(town)];
    addStock(town, 'flint-sword', 3);
    worker.activity = Activity.Felling;
    town.advance(0.1);
    // Half of two follow: the one who holds a work tool is taken last, so the other follows; the line is posted.
    setShare(town, 0.5);
    postBand(town);
    town.advance(0.1);
    worker.activity = Activity.Idle;
    const before = rows(town),
      loaded = loadSavedTown(encodeTown(town));
    expect(before).toEqual(['wooden-axe 1+1', 'wooden-pick 1+0', 'wooden-mallet 2+0', 'wooden-shovel 2+0', 'wooden-sword 1+0', 'short-bow 1+0', 'flint-sword 2+1']);
    expect(rows(loaded)).toEqual(before);
    expect(loaded.folk.slice(1).map(held)).toEqual([['wooden-axe'], ['flint-sword']]);
    // A posted follower is of the band again and keeps its sword; the worker keeps its axe.
    loaded.advance(0.1);
    expect(loaded.folk.slice(1).map(held)).toEqual([['wooden-axe'], ['flint-sword']]);
  });
});
