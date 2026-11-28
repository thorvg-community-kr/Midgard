import { describe, expect, it } from 'vitest';
import { createFirstPeople, newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { actInReach, actOn, actStill, performAct } from '../../packages/engine/src/odin-act';
import {
  bandMembers,
  bandRules,
  dismissBand,
  inStakeReach,
  postBand,
  rallyBand,
  stakeReach,
} from '../../packages/engine/src/odin-band';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, Calling, Monster, type Person } from '../../packages/engine/src/person';
import { Structure } from '../../packages/engine/src/building-catalog';
import { encodeTown } from '../../packages/engine/src/save-game';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { treePosition } from '../../packages/engine/src/world-map';
import { isSprout, treeBornGame } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';

function advance(town: Town, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 10); ++i) town.advance(0.1);
}
function until(town: Town, done: () => boolean, seconds = 240): void {
  for (let i = 0; i < seconds * 4 && !done(); ++i) town.advance(0.25);
  expect(done()).toBe(true);
}
/** A settled shore: Odin, the two founders as warriors, and a monster that is no raider. */
function shore(): { town: Town; odin: Person; fighters: Person[] } {
  const town = newOdinTown(5),
    odin = odinOf(town)!;
  createFirstPeople(town);
  const fighters = town.folk.slice(1);
  for (const p of fighters) p.calling = Calling.Warrior;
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

describe('Odin never acts on his own', () => {
  it('stands for as long as the player gives nothing, with work waiting beside him', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      start = { ...odin.position };
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    advance(town, 30);
    expect(odin.position).toEqual(start);
    expect(odin.task).toBe(Activity.Idle);
    expect(odin.autoMode).toBe(false);
  });
  it('stands again after a walk and after one job', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    createFirstPeople(town);
    town.folk.length = 1;
    const goal = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y + 2));
    expect(walkOdin(town, goal)).toBe(true);
    until(town, () => !odin.ordered);
    const arrived = { ...odin.position };
    advance(town, 10);
    expect(odin.position).toEqual(arrived);
    const tree = nearestTree(town, odin);
    walkOdin(town, town.grid.nearestWalkable(point(tree.foot.x + 0.6, tree.foot.y + 0.6)));
    until(town, () => !odin.ordered);
    const act = actInReach(town)!;
    expect(act.kind).toBe('fell');
    const before = town.world.tiles[act.id].trees;
    expect(performAct(town, act)).toBe(true);
    until(town, () => town.world.tiles[act.id].trees < before);
    until(town, () => !odin.ordered && odin.task === Activity.Idle && !odin.moving());
    const rested = { ...odin.position };
    advance(town, 10);
    expect(odin.position).toEqual(rested);
    expect(odin.autoMode).toBe(false);
  });
  it('walks faster than a resident', () => {
    const { town, odin, fighters } = shore();
    expect(town.walkingSpeed(odin)).toBeGreaterThan(town.walkingSpeed(fighters[0]) * 1.5);
  });
});

describe('Act', () => {
  it('names nothing until Odin is near a thing, and gives a tree life when he stands by it', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(actInReach(town)).toBeNull();
    const tree = nearestTree(town, odin),
      cell = tree.cell,
      before = town.world.tiles[cell].trees;
    odin.position = town.grid.nearestWalkable(point(tree.foot.x + 0.6, tree.foot.y + 0.6));
    const act = actInReach(town)!;
    expect([act.kind, act.word, act.id]).toEqual(['wake', 'Give life', cell]);
    expect(performAct(town, act)).toBe(true);
    // His spear is on the tree for a moment: nothing stands there yet.
    advance(town, 0.5);
    expect(town.folk).toHaveLength(1);
    advance(town, 1);
    expect(town.world.tiles[cell].trees).toBe(before - 1);
    expect(town.folk.slice(1).map((p) => [p.name, isSprout(p)])).toEqual([['Tree child', true]]);
    expect(town.stock().wood).toBe(0);
  });
  it('puts a fallen resident before a monster, a monster before a site, a site before a resident', () => {
    const { town, odin, fighters } = shore();
    for (const p of fighters) p.position = point(odin.position.x + 0.7, odin.position.y);
    expect(actInReach(town)?.kind).toBe('meet');
    expect(town.place(Structure.Camp, town.grid.nearestWalkable(point(odin.position.x + 2, odin.position.y)), 0)).toBe(true);
    const site = town.placed[0];
    odin.position = town.grid.nearestWalkable(site.door());
    for (const p of fighters) p.position = { ...odin.position };
    expect(actInReach(town)).toMatchObject({ kind: 'build', id: site.id });
    const foe = monster(town, point(odin.position.x + 3, odin.position.y));
    expect(actInReach(town)).toMatchObject({ kind: 'attack', id: foe.id });
    town.strikeDown(fighters[1], 'Test');
    expect(actInReach(town)).toMatchObject({ kind: 'raise', id: fighters[1].id });
  });
  it('cancels when its recipient is gone', () => {
    const { town, odin } = shore();
    const foe = monster(town, point(odin.position.x + 3, odin.position.y));
    const act = actOn(town, 'monster', foe.id)!;
    expect(actStill(town, act)).toMatchObject({ kind: 'attack', id: foe.id });
    foe.health = 0;
    expect(actStill(town, act)).toBeNull();
  });
  it('joins a site by Act, and a site is built by residents who were asked nothing', () => {
    const { town, odin, fighters } = shore();
    for (const p of fighters) p.calling = Calling.Settler;
    expect(town.place(Structure.Camp, town.world.camp(), 0)).toBe(true);
    const camp = town.camp()!;
    until(town, () => fighters.some((p) => p.task === Activity.Building && p.taskSite === camp.id), 20);
    expect(odin.task).toBe(Activity.Idle);
    expect(performAct(town, actOn(town, 'building', camp.id)!)).toBe(true);
    expect(odin.task).toBe(Activity.Building);
    steerOdin(town, point(1, 0));
    steerOdin(town, point());
    until(town, () => camp.built(), 600);
  });
});

describe('the band', () => {
  it('follows Odin, keeps inside the leash and fights what comes near', () => {
    const { town, odin, fighters } = shore();
    expect(rallyBand(town)).toBe(2);
    walkOdin(town, town.grid.nearestWalkable(point(odin.position.x + 12, odin.position.y + 3)));
    until(town, () => !odin.ordered);
    advance(town, 6);
    for (const p of fighters) expect(distance(p.position, odin.position)).toBeLessThan(bandRules.leash);
    const foe = monster(town, point(odin.position.x + 2.2, odin.position.y));
    foe.angry = true;
    until(town, () => foe.health < 400, 20);
    // A second rally in a panic is the same rally: nobody is sent away by it.
    expect(rallyBand(town)).toBe(2);
    expect(town.band.posted).toBe(false);
  });
  it('posted, holds its ground when Odin leaves and when he strikes a target', () => {
    const { town, odin, fighters } = shore();
    rallyBand(town);
    advance(town, 3);
    expect(postBand(town)).toBe(2);
    expect(postBand(town)).toBe(2);
    const held = fighters.map((p) => ({ ...p.position }));
    const foe = monster(town, point(odin.position.x + 9, odin.position.y));
    expect(performAct(town, actOn(town, 'monster', foe.id)!)).toBe(true);
    expect(odin.task).toBe(Activity.Fighting);
    advance(town, 4);
    fighters.forEach((p, i) => expect(distance(p.position, held[i])).toBeLessThan(0.6));
    expect(fighters.every((p) => p.holding)).toBe(true);
    // Rally breaks the hold and any focus at once.
    rallyBand(town);
    expect(fighters.every((p) => !p.holding && p.task === Activity.Moving && !p.aggressive)).toBe(true);
  });
  it('focuses the target Odin acts on while it follows', () => {
    const { town, odin, fighters } = shore();
    rallyBand(town);
    const foe = monster(town, point(odin.position.x + 5, odin.position.y));
    expect(performAct(town, actOn(town, 'monster', foe.id)!)).toBe(true);
    expect(fighters.every((p) => p.ordered && p.task === Activity.Fighting && p.taskSite === foe.id)).toBe(true);
  });
  it('sends the nearest follower to raise the fallen while Odin stands, and Odin himself with no band', () => {
    const { town, odin, fighters } = shore();
    const fallen = fighters[1];
    fallen.position = town.grid.nearestWalkable(point(odin.position.x + 4, odin.position.y));
    town.strikeDown(fallen, 'Test');
    rallyBand(town);
    expect(bandMembers(town).map((p) => p.id)).toEqual([fighters[0].id]);
    expect(performAct(town, actOn(town, 'person', fallen.id)!)).toBe(true);
    expect(fighters[0].task).toBe(Activity.Tending);
    expect(odin.task).toBe(Activity.Idle);
    // Asked again while that one is on the way: nobody else is sent.
    expect(performAct(town, actOn(town, 'person', fallen.id)!)).toBe(true);
    expect(town.folk.filter((p) => p.task === Activity.Tending).map((p) => p.id)).toEqual([fighters[0].id]);
    dismissBand(town);
    expect(performAct(town, actOn(town, 'person', fallen.id)!)).toBe(true);
    expect(odin.task).toBe(Activity.Tending);
  });
  it('keeps a fallen fighter: a posted line sends one to raise them, and the next rally takes the wounded one along', () => {
    const { town, odin, fighters } = shore();
    rallyBand(town);
    advance(town, 3);
    // The band crowds round Odin: Act never turns to meeting one of them.
    expect(actInReach(town)?.kind).not.toBe('meet');
    postBand(town);
    const [helper, fallen] = fighters;
    fallen.position = town.grid.nearestWalkable(point(odin.position.x + 5, odin.position.y));
    town.strikeDown(fallen, 'Test');
    expect(town.band.members).toEqual([helper.id, fallen.id]);
    expect(performAct(town, actOn(town, 'person', fallen.id)!)).toBe(true);
    expect(helper.task).toBe(Activity.Tending);
    expect(odin.task).toBe(Activity.Idle);
    until(town, () => fallen.downedAt < 0, 20);
    advance(town, 1);
    expect(fighters.every((p) => p.holding)).toBe(true);
    expect(fallen.woundDays).toBeGreaterThan(0);
    expect(rallyBand(town)).toBe(2);
    walkOdin(town, town.grid.nearestWalkable(point(odin.position.x + 12, odin.position.y + 3)));
    until(town, () => !odin.ordered);
    advance(town, 8);
    expect(distance(fallen.position, odin.position)).toBeLessThan(bandRules.leash);
  });
  it('called by a rally, comes to Odin through a fight and does not stop to strike back', () => {
    const { town, odin, fighters } = shore();
    rallyBand(town);
    advance(town, 3);
    const foe = monster(town, point(odin.position.x + 1.5, odin.position.y));
    foe.angry = true;
    until(town, () => fighters.some((p) => p.activity === Activity.Fighting), 20);
    rallyBand(town);
    walkOdin(town, town.grid.nearestWalkable(point(odin.position.x - 12, odin.position.y + 2)));
    const health = foe.health;
    until(town, () => !odin.ordered);
    advance(town, 1);
    expect(foe.health).toBe(health);
    for (const p of fighters) expect(distance(p.position, odin.position)).toBeLessThan(bandRules.leash);
  });
  it('goes back to work when released, and a save keeps a posted line and nothing else', () => {
    const { town, fighters } = shore();
    rallyBand(town);
    postBand(town);
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.band.posted).toBe(true);
    expect(loaded.band.members).toEqual(fighters.map((p) => p.id));
    expect(dismissBand(loaded)).toBe(2);
    expect(loaded.folk.slice(1).every((p) => p.autoMode && !p.holding)).toBe(true);
    rallyBand(town);
    const following = loadSavedTown(encodeTown(town));
    expect(following.band.members).toEqual([]);
    advance(following, 3);
    expect(following.folk.slice(1).every((p) => p.autoMode)).toBe(true);
  });
});

describe('staking where Odin stands', () => {
  it('measures a footprint by its nearest edge', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!;
    expect(inStakeReach(town, point(odin.position.x + stakeReach - 0.5, odin.position.y))).toBe(true);
    expect(inStakeReach(town, point(odin.position.x + stakeReach + 1, odin.position.y))).toBe(false);
    expect(inStakeReach(town, point(odin.position.x + stakeReach + 1, odin.position.y), 4)).toBe(true);
  });
});

describe('a save from before Odin', () => {
  it('gets its Odin at the camp on load, once, with its people kept, as a game with residents', () => {
    const old = new Town(5);
    expect(odinOf(old)).toBeNull();
    const town = loadSavedTown(encodeTown(old)),
      odin = odinOf(town)!;
    expect(odin.name).toBe('Odin');
    expect(town.population()).toBe(old.population());
    expect(treeBornGame(town)).toBe(false);
    expect(distance(odin.position, town.camp()?.threshold() ?? town.world.camp())).toBeLessThan(3);
    const again = loadSavedTown(encodeTown(town));
    expect(again.folk.filter((p) => p.name === 'Odin')).toHaveLength(1);
    expect(odinOf(again)!.id).toBe(odin.id);
  });
});
