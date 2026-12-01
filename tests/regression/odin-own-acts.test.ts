import { choosePerk } from '../../packages/engine/src/odin-perks';
// The user, 2026-12-01: "And he gives life automatically... don't do that. The only thing done automatically is
// attacking." Left be, Odin strikes a foe at his side and does nothing else by himself.
import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { actInReach, actOn, performAct } from '../../packages/engine/src/odin-act';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { Activity, Monster, type Person } from '../../packages/engine/src/person';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { isSprout } from '../../packages/engine/src/sprouts';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { setInvasionDials, resetInvasionDials } from '../../packages/engine/src/raid-progression';
import { Town } from '../../packages/engine/src/town';
import { treePosition } from '../../packages/engine/src/world-map';
import { afterEach, beforeEach } from 'vitest';
import { reachOf } from '../../packages/engine/src/town-monsters';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { postBand, setShare } from '../../packages/engine/src/odin-band';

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

describe('Odin left be: the only thing he does by himself is attacking', () => {
  it('gives no tree life, fells nothing and builds nothing by himself', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    const { cell } = besideTree(town, odin),
      at = { ...odin.position },
      trees = town.world.tiles[cell].trees;
    noteOdinInput(town);
    step(town, 8);
    expect(town.world.tiles[cell].trees).toBe(trees);
    expect(town.folk.filter(isSprout).length).toBe(0);
    // With no mana left, as with it, he leaves the tree be.
    odin.purse = 1000;
    step(town, 8);
    expect(town.world.tiles[cell].trees).toBe(trees);
    expect(distance(odin.position, at)).toBe(0);
    // Act still offers the player the tree.
    expect(actInReach(town)).not.toBeNull();
  });
  it('strikes a raider at his side, where he stands', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    besideTree(town, odin);
    const at = { ...odin.position },
      foe = raider(town, point(at.x + reachOf(odin) * 0.6, at.y)),
      health = foe.health;
    noteOdinInput(town);
    step(town, 4, pin(foe, { ...foe.position }));
    expect(foe.health).toBeLessThan(health);
    expect(distance(odin.position, at)).toBe(0);
  });
  // The user, 2026-11-30: "Right now an attack is cancelled by the player's input, but gathering resources is not cancelled."
  it("gives way to the player's walk in the middle of a stroke the player gave him: he steps on the next tick and the stroke gives nothing", () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    town.stock().wood = 40;
    // A tent staked at his side: Odin builds only when sent (he fells nothing any more).
    let site = null;
    for (let r = 2; r < 8 && !site; ++r)
      for (let a = 0; a < 12 && !site; ++a) {
        const { spot, check } = town.buildingSite(Structure.Tent, point(odin.position.x + Math.cos(a) * r, odin.position.y + Math.sin(a) * r), 0);
        if (check.ok && town.place(Structure.Tent, spot.center, spot.angle)) site = town.placed.at(-1)!;
      }
    expect(site).not.toBeNull();
    noteOdinInput(town);
    performAct(town, actOn(town, 'building', site!.id)!);
    let stroke = activeWorkStroke(odin, town.time);
    for (let i = 0; i < 1200 && !(stroke && town.time < stroke.contact - 0.1); ++i) {
      town.advance(1 / 60);
      stroke = activeWorkStroke(odin, town.time);
    }
    expect(stroke).not.toBeNull();
    const at = { ...odin.position },
      progress = site!.progress;
    steerOdin(town, point(-1, 0));
    town.advance(1 / 60);
    expect(distance(odin.position, at)).toBeGreaterThan(0.001);
    for (let i = 0; i < 30; ++i) {
      steerOdin(town, point(-1, 0));
      town.advance(1 / 60);
    }
    expect(site!.progress).toBe(progress);
  });
});
