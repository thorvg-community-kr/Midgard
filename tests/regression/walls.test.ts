// The walls experiment: a palisade drawn as a stroke, which Odin's side cannot pass and the horde goes round where a
// way round is near and otherwise stands at and tears down.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point, type Point } from '../../packages/engine/src/geometry';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Monster } from '../../packages/engine/src/person';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import type { Town } from '../../packages/engine/src/town';
import { toolAvailable } from '../../packages/engine/src/settlement-progression';
import { Tool } from '../../packages/engine/src/game-tools';
import { stakeWall, wallTiles } from '../../packages/engine/src/wall-stroke';

/** Every experiment off but the ones named, as the suite's setup (`experiments-off.ts`) leaves them. */
const only = (on: Record<string, boolean> = {}) =>
  setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), ...on });
const tiles = (list: readonly Point[]) => list.map((t) => `${t.x},${t.y}`);
/** A wall across the camp from (camp.x - 12) to (camp.x + 12), built at once; its standing tiles. */
function wallAcross(town: Town, dy = 0): Point[] {
  const camp = town.world.camp(), y = Math.floor(camp.y) + dy + 0.5;
  town.told.push('perk:set:defence');
  stakeWall(town, [point(camp.x - 12, y), point(camp.x + 12, y)]);
  town.completeConstruction();
  town.advance(0.1);
  return town.placed.filter((b) => b.kind === Structure.Wall).map((b) => b.center);
}

describe('walls', () => {
  beforeAll(() => {
    only({ walls: true });
    setInvasionDials({ stream: false });
  });
  afterAll(() => {
    only();
    resetInvasionDials();
  });

  it('a stroke stakes the tiles it crosses, each touching the last side to side', () => {
    expect(tiles(wallTiles([point(0.5, 0.5), point(3.5, 2.5)]))).toEqual(['0,0', '1,0', '1,1', '2,1', '2,2', '3,2']);
  });

  it('opens with the Defences set, and not at all with the switch off', () => {
    const town = newOdinTown(5);
    expect(toolAvailable(town, Tool.Wall)).toBe(false);
    town.told.push('perk:set:defence');
    expect(toolAvailable(town, Tool.Wall)).toBe(true);
    only();
    expect(toolAvailable(town, Tool.Wall)).toBe(false);
    only({ walls: true });
  });

  it("stands in the way of Odin's side", () => {
    const town = newOdinTown(5), wall = wallAcross(town), at = wall[Math.floor(wall.length / 2)];
    expect(wall.length).toBeGreaterThan(10);
    expect(town.home.clear(point(at.x, at.y - 1.5), point(at.x, at.y + 1.5), Infinity, true)).toBe(false);
  });

  it('a raider with no way round near stands at the wall and tears it down; with a gap beside it, it goes through the gap', () => {
    const town = newOdinTown(5), wall = wallAcross(town), odin = odinOf(town)!, camp = town.world.camp();
    odin.position = town.home.nearestWalkable(point(camp.x, Math.floor(camp.y) + 3.5));
    const m = new Monster(town.nextMonster++, 0, town.home.open!.nearestWalkable(point(camp.x, Math.floor(camp.y) - 3)));
    m.raider = true;
    m.home = { ...m.position };
    m.health = m.vigor = 50;
    town.beasts.push(rankMonster(m, MonsterRank.Grunt));
    const side = () => Math.sign(m.position.y - (Math.floor(camp.y) + 0.5));
    for (let i = 0; i < 100; ++i) town.advance(0.1);
    expect(side()).toBe(-1);
    expect(Math.min(...town.placed.filter((b) => b.kind === Structure.Wall).map((b) => b.health))).toBeLessThan(1);

    // A gap two tiles wide right beside where it stands: it walks through, tearing at nothing.
    const near = wall.filter((t) => Math.abs(t.x - m.position.x) <= 1.5).map((t) => `${t.x},${t.y}`);
    for (const b of town.placed.filter((b) => b.kind === Structure.Wall && near.includes(`${b.center.x},${b.center.y}`))) town.raze(b.id);
    for (const b of town.placed) if (b.kind === Structure.Wall) b.health = 1;
    for (let i = 0; i < 100; ++i) town.advance(0.1);
    expect(side()).toBe(1);
    expect(town.placed.filter((b) => b.kind === Structure.Wall).every((b) => b.health === 1)).toBe(true);
  });
});
