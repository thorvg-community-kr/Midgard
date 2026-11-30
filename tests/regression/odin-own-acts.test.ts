import { choosePerk } from '../../packages/engine/src/odin-perks';
// The user, 2026-11-30: "When Odin has no mana: if there are resources around, chop them right away (without moving),
// or if there is something to build around, help build (road building will probably need movement). If there are
// enemies around, hit them. Unit creation > enemy > construction > resources, in this order."
import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { actInReach, actOn } from '../../packages/engine/src/odin-act';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, Monster, type Person } from '../../packages/engine/src/person';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { isSprout } from '../../packages/engine/src/sprouts';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { setInvasionDials, resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { Town } from '../../packages/engine/src/town';
import { treePosition } from '../../packages/engine/src/world-map';
import { afterEach, beforeEach } from 'vitest';
import { gateCenter } from '../../packages/engine/src/gate-progression';
import { dungeonStatus } from '../../packages/engine/src/dungeon-siege';
import { reachOf } from '../../packages/engine/src/town-monsters';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { postBand, setShare } from '../../packages/engine/src/odin-band';
import { Footprint } from '../../packages/engine/src/geometry';

beforeEach(() => setInvasionDials({ stream: false }));
afterEach(() => resetInvasionDials());

const step = (town: Town, seconds: number, each: () => void = () => {}): void => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    town.advance(0.1);
    each();
  }
};
/** Every tree foot within `reach` of `at`. */
function treesNear(town: Town, at: Point, reach: number): number {
  const map = town.world;
  let n = 0;
  for (let y = Math.floor(at.y) - 4; y <= Math.floor(at.y) + 4; ++y)
    for (let x = Math.floor(at.x) - 4; x <= Math.floor(at.x) + 4; ++x)
      if (map.inside(x, y))
        for (let i = 0; i < map.at(x, y).trees; ++i) if (distance(treePosition(map, x, y, i), at) <= reach) ++n;
  return n;
}
/** Odin set down where the nearest tree stands `gap` tiles off. */
function besideTree(town: Town, odin: Person, gap = 0.8): { cell: number; foot: Point } {
  const map = town.world,
    home = { ...odin.position };
  // Nearest the founding shore first: a green fir his spear can fell.
  for (let r = 1; r < 40; ++r)
    for (let y = Math.floor(home.y) - r; y <= Math.floor(home.y) + r; ++y)
      for (let x = Math.floor(home.x) - r; x <= Math.floor(home.x) + r; ++x) {
        if (Math.max(Math.abs(x - Math.floor(home.x)), Math.abs(y - Math.floor(home.y))) !== r || !map.inside(x, y)) continue;
        const trees = map.at(x, y).trees;
        if (!trees) continue;
        const foot = treePosition(map, x, y, trees - 1);
        for (const [dx, dy] of [[gap, 0], [-gap, 0], [0, gap], [0, -gap]]) {
          const at = point(foot.x + dx, foot.y + dy);
          if (!town.grid.walkable(at) || distance(town.grid.nearestWalkable(at), at) > 1e-6) continue;
          if (treesNear(town, at, gap - 0.05) !== 0 || treesNear(town, at, gap + 0.05) !== 1) continue;
          odin.position = at;
          town.reveal(at.x, at.y, 6);
          if (!actOn(town, 'tree', y * map.width() + x)) continue;
          return { cell: y * map.width() + x, foot };
        }
      }
  throw new Error('no lone tree');
}
function raider(town: Town, at: Point): Monster {
  const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(at));
  m.health = m.vigor = 400;
  m.raider = true;
  m.ready = town.clock() + 1000;
  town.beasts.push(m);
  return m;
}
/** Holds the raider where it was put, so that only Odin's choice is measured. */
const pin = (m: Monster, at: Point) => () => {
  m.position = { ...at };
  m.path = [];
  m.ready = 1e9;
};

describe('Odin on his own: one order, worked from where he stands', () => {
  it('with no mana fells a tree at his side without a step', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    const { cell } = besideTree(town, odin),
      at = { ...odin.position },
      trees = town.world.tiles[cell].trees;
    noteOdinInput(town);
    let far = 0;
    step(town, 12, () => (far = Math.max(far, distance(odin.position, at))));
    expect(town.world.tiles[cell].trees).toBeLessThan(trees);
    expect(far).toBe(0);
  });
  // The user, 2026-11-30: "And Odin's reach for gathering resources is too long."
  it('leaves a tree beyond his spear be, which Act still offers the player', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    const { cell } = besideTree(town, odin, 1.5),
      at = { ...odin.position },
      trees = town.world.tiles[cell].trees;
    noteOdinInput(town);
    step(town, 6);
    expect(town.world.tiles[cell].trees).toBe(trees);
    expect(distance(odin.position, at)).toBe(0);
    expect(actInReach(town)?.kind).toBe('fell');
  });
  // The user, 2026-11-30: "Right now an attack is cancelled by the player's input, but gathering resources is not cancelled."
  it("gives way to the player's walk in the middle of a stroke: he steps on the next tick and the stroke gives nothing", () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    besideTree(town, odin);
    noteOdinInput(town);
    let stroke = activeWorkStroke(odin, town.time);
    for (let i = 0; i < 600 && !(stroke && town.time < stroke.contact - 0.1); ++i) {
      town.advance(1 / 60);
      stroke = activeWorkStroke(odin, town.time);
    }
    expect(stroke).not.toBeNull();
    const at = { ...odin.position },
      wood = town.stock().wood;
    steerOdin(town, point(-1, 0));
    town.advance(1 / 60);
    expect(distance(odin.position, at)).toBeGreaterThan(0.001);
    for (let i = 0; i < 30; ++i) {
      steerOdin(town, point(-1, 0));
      town.advance(1 / 60);
    }
    expect(town.stock().wood).toBe(wood);
  });
  it('gives the tree life first, then strikes the raider at his side', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    besideTree(town, odin);
    const m = raider(town, point(odin.position.x + 0.6, odin.position.y)),
      held = pin(m, m.position);
    noteOdinInput(town);
    // A blow begun while he was still played plays to its end; then Give life comes first.
    for (let i = 0; i < 20 && town.behaviour.own?.kind !== 'wake'; ++i) step(town, 0.1, held);
    expect(town.behaviour.own?.kind).toBe('wake');
    const health = m.health;
    // His spear stays on the trunk while the raider stands by.
    step(town, 0.8, held);
    expect(m.health).toBe(health);
    expect(town.folk.filter(isSprout).length).toBe(0);
    step(town, 1, held);
    expect(town.folk.filter(isSprout).length).toBe(1);
    expect(odin.foe).toBe(m.id);
  });
  it('with no mana leaves his felling for a raider that comes within his reach, where he stands', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    besideTree(town, odin);
    const at = { ...odin.position };
    noteOdinInput(town);
    step(town, 0.5);
    expect(odin.task).toBe(Activity.Felling);
    const m = raider(town, point(odin.position.x + 0.6, odin.position.y + 0.2)),
      held = pin(m, m.position);
    step(town, 1.5, held);
    expect(odin.foe).toBe(m.id);
    expect(m.health).toBeLessThan(400);
    expect(distance(odin.position, at)).toBe(0);
  });
  it('builds a site at his side without a step', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    expect(town.place(Structure.Tent, town.world.camp(), 0)).toBe(true);
    const camp = town.placed[0],
      half = structureSpec(camp.kind).size / 2;
    let spot: Point | null = null;
    for (let turn = 0; turn < 32 && !spot; ++turn) {
      const a = (turn / 32) * Math.PI * 2,
        at = point(camp.center.x + Math.cos(a) * (half + 0.8), camp.center.y + Math.sin(a) * (half + 0.8));
      if (town.grid.walkable(at) && distance(town.grid.nearestWalkable(at), at) < 1e-6 && distance(camp.door(), at) > 0.8 && treesNear(town, at, 2.2) === 0)
        spot = at;
    }
    odin.position = spot!;
    // What it is built of lies in the stores, his pouch.
    town.stock().wood = 40;
    town.stock().stone = 40;
    noteOdinInput(town);
    let far = 0;
    step(town, 10, () => (far = Math.max(far, distance(odin.position, spot!))));
    expect(camp.progress).toBeGreaterThan(0);
    expect(far).toBe(0);
  });
  it('digs a road whose front is within his reach and goes along with it', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    expect(town.place(Structure.Tent, town.world.camp(), 0)).toBe(true);
    const camp = town.placed[0];
    camp.progress = 1;
    choosePerk(town, 'set:campfire');
    choosePerk(town, 'set:roads');
    const from = camp.door(),
      to = point(from.x + 5, from.y);
    const road = town.network.road(town.network.add([sharpAnchor(from), sharpAnchor(to)]))!;
    expect(town.roadReady(road.id)).toBe(true);
    odin.position = town.grid.nearestWalkable(point(road.workPoint().x, road.workPoint().y + 1));
    const at = { ...odin.position };
    noteOdinInput(town);
    step(town, 20);
    expect(road.built).toBeGreaterThan(0.3);
    expect(distance(odin.position, at)).toBeGreaterThan(1);
  });
});

/** A walkable spot whose gap to the first place's stones is `gap`, on open ground. */
function byStones(town: Town, gap: number): Point {
  const site = town.world.dungeons()[0];
  site.discovered = true;
  const wall = new Footprint(gateCenter(site), 1);
  for (let turn = 0; turn < 64; ++turn) {
    const a = (turn / 64) * Math.PI * 2;
    for (let r = 0.5; r < 9; r += 0.05) {
      const at = point(wall.center.x + Math.cos(a) * r, wall.center.y + Math.sin(a) * r);
      if (Math.abs(distance(wall.closestPoint(at), at) - gap) > 0.03) continue;
      if (town.grid.walkable(at) && distance(town.grid.nearestWalkable(at), at) < 1e-6 && town.grid.clear(at, wall.closestPoint(at), Infinity, true)) {
        town.reveal(at.x, at.y, 8);
        return at;
      }
      break;
    }
  }
  throw new Error('no ground by the stones');
}
/** Counts every blow on a structure by whom, as the ticks go: the town keeps only recent blows. */
function stoneCounter(town: Town): { tick: () => void; of: (id: number) => number } {
  const seen = new Map<bigint, number>();
  return {
    tick: () => {
      for (const b of town.blows) if (b.creature === -1) seen.set(b.serial, b.person);
    },
    of: (id) => [...seen.values()].filter((p) => p === id).length,
  };
}

describe('a hostile place left be', () => {
  // The user, 2026-11-30: "Make dungeons attacked automatically too."
  it('Odin strikes its stones within his reach without a step, and his followers go for them', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.purse = 1000;
    odin.position = byStones(town, reachOf(odin) * 0.6);
    const at = { ...odin.position };
    for (const dx of [0.5, -0.5]) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(at.x + dx, at.y + 0.5)));
    const followers = town.folk.filter(isSprout);
    setShare(town, 1);
    const health = dungeonStatus(town, 0).health;
    noteOdinInput(town);
    let far = 0;
    const blows = stoneCounter(town);
    step(town, 6, () => {
      far = Math.max(far, distance(odin.position, at));
      blows.tick();
    });
    expect(far).toBe(0);
    expect(blows.of(odin.id)).toBeGreaterThan(0);
    for (const p of followers) expect(blows.of(p.id)).toBeGreaterThan(0);
    expect(dungeonStatus(town, 0).health).toBeLessThan(health);
  });
  it('a posted line strikes its stones only within reach', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    odin.position = byStones(town, 6);
    const near = byStones(town, 0.3),
      off = byStones(town, 3);
    for (const at of [near, off]) makeSprout(town, TreeSpecies.GreenFir, at);
    const [striker, watcher] = town.folk.filter(isSprout);
    setShare(town, 1);
    step(town, 1);
    expect(postBand(town)).toBe(2);
    striker.position = { ...near };
    watcher.position = { ...off };
    town.orderHold([striker.id, watcher.id]);
    const blows = stoneCounter(town);
    step(town, 5, blows.tick);
    expect(blows.of(striker.id)).toBeGreaterThan(0);
    expect(blows.of(watcher.id)).toBe(0);
    expect(distance(watcher.position, off)).toBeLessThan(0.05);
  });
});
