import { describe, expect, it } from 'vitest';
import { newOdinTown, odinOf, steerOdin } from '../../packages/engine/src/odin-player';
import { noteOdinInput } from '../../packages/engine/src/odin-on-his-own';
import { actInReach, actOn, actStill, performAct } from '../../packages/engine/src/odin-act';
import {
  bandMembers,
  bandRules,
  dismissBand,
  postBand,
  rallyBand,
  setShare,
} from '../../packages/engine/src/odin-band';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { treePosition } from '../../packages/engine/src/world-map';
import { isSprout, makeSprout, TreeSpecies, treeBornGame } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
/** A new game without the fire it is given (`first-fire.ts`): what this file tests stands on bare ground. */
const bareTown = (seed: number) => {
  const town = newOdinTown(seed);
  town.placed.length = 0;
  ++town.changes;
  return town;
};

function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
}
function until(town: Town, done: () => boolean, seconds = 240): void {
  for (let i = 0; i < seconds * 4 && !done(); ++i) town.advance(0.25);
  expect(done()).toBe(true);
}
/** A settled shore: Odin and two tree children, all of whom follow him unless `share` says otherwise. */
function shore(share = 1): { town: Town; odin: Person; fighters: Person[] } {
  const town = bareTown(5),
    odin = odinOf(town)!;
  for (const dx of [1, -1]) makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + dx, odin.position.y)));
  const fighters = town.folk.slice(1);
  setShare(town, share);
  return { town, odin, fighters };
}
function monster(town: Town, at: { x: number; y: number }): Monster {
  const m = new Monster(town.nextMonster++, 0, town.grid.nearestWalkable(at));
  m.health = m.vigor = 400;
  m.ready = town.clock() + 1000;
  town.reveal(at.x, at.y, 3);
  town.beasts.push(m);
  return m;
}
function nearestTree(town: Town, odin: Person): { cell: number; foot: { x: number; y: number } } {
  const map = town.world;
  let best: { cell: number; foot: { x: number; y: number } } | null = null;
  for (let y = 0; y < map.height(); y++)
    for (let x = 0; x < map.width(); x++) {
      const trees = map.at(x, y).trees;
      if (!trees) continue;
      const foot = treePosition(map, x, y, trees - 1);
      if (map.revealed(foot) && (!best || distance(foot, odin.position) < distance(best.foot, odin.position)))
        best = { cell: y * map.width() + x, foot };
    }
  return best!;
}

describe('Odin on his own', () => {
  it('waits to be met, then never takes a step on his own: he strikes what comes to his side and lets the rest pass', () => {
    // The user: "Make Odin not move on his own."
    const town = bareTown(5),
      odin = odinOf(town)!,
      start = { ...odin.position };
    expect(town.place(Structure.Tent, town.world.camp(), 0)).toBe(true);
    advance(town, 10);
    expect(odin.position).toEqual(start);
    noteOdinInput(town);
    advance(town, 10);
    // The camp's site lies beyond his reach: he leaves it to the player.
    expect(distance(odin.position, start)).toBeLessThan(0.6);
    expect(odin.task).not.toBe(Activity.Building);
    // A raider a few tiles off is not gone after; one at his side is struck where he stands.
    const m = monster(town, point(odin.position.x + 3, odin.position.y)),
      off = { ...m.position };
    m.raider = true;
    for (let i = 0; i < 20; ++i) {
      m.position = { ...off };
      m.path = [];
      town.advance(0.1);
    }
    expect(distance(odin.position, start)).toBeLessThan(0.6);
    expect(m.health).toBe(400);
    m.position = town.grid.nearestWalkable(point(odin.position.x + 0.5, odin.position.y));
    m.path = [];
    advance(town, 1.5);
    expect(m.health).toBeLessThan(400);
    expect(distance(odin.position, start)).toBeLessThan(0.6);
  });
  it('walks faster than a tree child', () => {
    const { town, odin, fighters } = shore(0);
    expect(town.walkingSpeed(odin)).toBeGreaterThan(town.walkingSpeed(fighters[0]) * 1.5);
  });
});

describe('Act', () => {
  it('names nothing until Odin is near a thing, and gives a tree life when he stands by it', () => {
    const town = bareTown(5),
      odin = odinOf(town)!;
    expect(actInReach(town)).toBeNull();
    const tree = nearestTree(town, odin),
      cell = tree.cell,
      before = town.world.tiles[cell].trees;
    odin.position = town.grid.nearestWalkable(point(tree.foot.x + 0.6, tree.foot.y + 0.6));
    const act = actInReach(town)!;
    // Workers and warriors are open from the start: the verb names the kind it gives.
    expect([act.kind, act.word, act.id]).toEqual(['wake', 'Give life: worker', cell]);
    expect(performAct(town, act)).toBe(true);
    // His spear is on the tree for a moment: nothing stands there yet.
    advance(town, 0.5);
    expect(town.folk).toHaveLength(1);
    advance(town, 1);
    expect(town.world.tiles[cell].trees).toBe(before - 1);
    expect(town.folk.slice(1).map((p) => [p.name, isSprout(p)])).toEqual([['Tree child', true]]);
    expect(town.stock().wood).toBe(0);
  });
  it('puts a monster before a site', () => {
    const { town, odin, fighters } = shore();
    for (const p of fighters) p.position = point(odin.position.x + 0.7, odin.position.y);
    expect(town.place(Structure.Tent, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 0)).toBe(true);
    const site = town.placed[0];
    odin.position = town.grid.nearestWalkable(site.door());
    for (const p of fighters) p.position = { ...odin.position };
    expect(actInReach(town)).toMatchObject({ kind: 'build', id: site.id });
    const foe = monster(town, point(odin.position.x + 3, odin.position.y));
    expect(actInReach(town)).toMatchObject({ kind: 'attack', id: foe.id });
  });
  it('cancels when its recipient is gone', () => {
    const { town, odin } = shore();
    const foe = monster(town, point(odin.position.x + 3, odin.position.y));
    const act = actOn(town, 'monster', foe.id)!;
    expect(actStill(town, act)).toMatchObject({ kind: 'attack', id: foe.id });
    foe.health = 0;
    expect(actStill(town, act)).toBeNull();
  });
  it('joins a site by Act, and a site is built by tree children who were asked nothing', () => {
    // About the site: the stream of raids, which now hunts the tree children too, is turned off as the player can.
    setInvasionDials({ stream: false });
    try {
      const { town, odin, fighters } = shore(0);
      expect(town.place(Structure.Tent, town.world.camp(), 0)).toBe(true);
      const camp = town.placed[0];
      until(town, () => fighters.some((p) => p.task === Activity.Building && p.taskSite === camp.id), 20);
      expect(odin.task).toBe(Activity.Idle);
      expect(performAct(town, actOn(town, 'building', camp.id)!)).toBe(true);
      expect(odin.task).toBe(Activity.Building);
      steerOdin(town, point(1, 0));
      steerOdin(town, point());
      until(town, () => camp.built(), 600);
    } finally {
      resetInvasionDials();
    }
  });
});



describe('a save from before Odin', () => {
  it('gets its Odin at the camp on load, once, with its people as tree children', () => {
    const old = new Town(5);
    for (const dx of [0, 1]) old.folk.push(old.makePerson(Role.Resident, Calling.Settler, point(old.world.camp().x + dx, old.world.camp().y)));
    expect(odinOf(old)).toBeNull();
    const town = loadSavedTown(encodeTown(old)),
      odin = odinOf(town)!;
    expect(odin.name).toBe('Odin');
    expect(town.folk.map((p) => p.race)).toEqual([Race.TreeBorn, Race.TreeBorn, Race.God]);
    expect(treeBornGame(town)).toBe(true);
    expect(distance(odin.position, town.camp()?.threshold() ?? town.world.camp())).toBeLessThan(3);
    const again = loadSavedTown(encodeTown(town));
    expect(again.folk.filter((p) => p.name === 'Odin')).toHaveLength(1);
    expect(odinOf(again)!.id).toBe(odin.id);
  });
});
