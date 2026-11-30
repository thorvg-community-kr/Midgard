// The user, 2026-12-01: "on the left side, trees; on the right side, the one place the enemies swarm in from. Limit
// the place the enemies come from to one place." Then: "It is set so that the monsters come out at the lower left. The
// map needs a slight change, I think. And block that place, and make it so that some stone can be gathered there."
import { describe, expect, it } from 'vitest';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { distance, point, project, type Point } from '../../packages/engine/src/geometry';
import { deposit } from '../../packages/engine/src/mining';
import { isChampion } from '../../packages/engine/src/monster-ranks';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { encodeTown } from '../../packages/engine/src/save-game';
import { shapeShore, shapingOf } from '../../packages/engine/src/shore-shaping';
import { TownState } from '../../packages/engine/src/town-state';
import { Terrain } from '../../packages/engine/src/world-types';
import type { Town } from '../../packages/engine/src/town';

const screen = (p: Point) => project(p.x, p.y);

describe('the shore shaped for the one way', () => {
  it.each([5, 11, 42])('brings the horde in from the screen\'s right on seed %i', (seed) => {
    const town = newOdinTown(seed), area = playArea(town.world), camp = screen(town.world.camp()), way = area.entries[area.way];
    // One way in, and it comes from the right: its gate right of the middle, its mouth farther right still, at about
    // the middle's height on the screen.
    expect(area.entries.length).toBe(1);
    const gate = screen(way.gate), mouth = screen(way.mouth);
    expect(gate.x - camp.x).toBeGreaterThan(300);
    expect(mouth.x - gate.x).toBeGreaterThan(300);
    expect(Math.abs(mouth.y - camp.y)).toBeLessThan(160);
  });
  it('closes the ways it does not use with crag, and sets stone inside them, off the field', () => {
    const town = newOdinTown(5), map = town.world, shaping = shapingOf(map)!, area = playArea(map), open = town.home.open!;
    // Seed 5's east strand, south pass and south-west strand.
    expect(shaping.closed.map((way) => way.gate)).toEqual([point(117.5, 58.5), point(102.5, 69.5), point(86.5, 71.5)]);
    // No walk leads in from the land beyond any of them.
    const camp = open.nearestWalkable(map.camp());
    for (const { gate } of shaping.closed) {
      const d = distance(gate, map.camp()), beyond = open.nearestWalkable(point(gate.x + ((gate.x - map.camp().x) / d) * 4, gate.y + ((gate.y - map.camp().y) / d) * 4));
      expect(inPlay(map, beyond)).toBe(false);
      expect(open.path(beyond, camp, true)).toEqual([]);
    }
    expect(shaping.crag.every((cell) => map.tiles[cell].terrain === Terrain.Mountain && !area.inside[cell])).toBe(true);
    // Stone to gather: each a quarry of its own in the play area, none on the field.
    const W = map.width();
    expect(shaping.rocks.length).toBe(12);
    expect(shaping.rocks.every((cell) => area.inside[cell] && !area.field[cell] && deposit(map, cell % W, Math.floor(cell / W)))).toBe(true);
    // Quarried, they come back with the play area's rocks.
    for (const cell of shaping.rocks) map.tiles[cell].quarried = true;
    town.regrow(7);
    expect(shaping.rocks.filter((cell) => !map.tiles[cell].quarried).length).toBe(5);
  });
  it('is the same on a load, and shaping again changes nothing', () => {
    const town = newOdinTown(5), map = town.world, terrain = map.tiles.map((t) => t.terrain).join();
    shapeShore(town);
    expect(map.tiles.map((t) => t.terrain).join()).toBe(terrain);
    const loaded = loadSavedTown(encodeTown(town));
    expect(loaded.world.tiles.map((t) => t.terrain).join()).toBe(terrain);
    expect(playArea(loaded.world).entries.map((e) => e.gate)).toEqual(playArea(map).entries.map((e) => e.gate));
  });
  it('lets nothing hostile of twenty minutes, champions included, come in but by the one way', () => {
    const town: Town = newOdinTown(5), odin = odinOf(town)!, area = playArea(town.world), gate = area.entries[area.way].gate;
    const outside = new Map<number, Point>(), came: { by: number; champion: boolean }[] = [];
    for (let t = 0; t < 20 * 600; ++t) {
      odin.health = 1;
      odin.downedAt = -1;
      town.advance(0.1);
      if (t % 5) continue;
      for (const m of town.beasts) {
        if (!m.raider || m.health <= 0) continue;
        if (!inPlay(town.world, m.position)) outside.set(m.id, { ...m.position });
        else if (outside.has(m.id)) {
          came.push({ by: distance(outside.get(m.id)!, gate), champion: isChampion(m) });
          outside.delete(m.id);
        }
      }
    }
    expect(town.time - TownState.startingTime).toBeGreaterThan(20 * 60 - 1);
    expect(came.length).toBeGreaterThan(500);
    expect(came.filter((c) => c.champion).length).toBeGreaterThan(0);
    expect(Math.max(...came.map((c) => c.by))).toBeLessThan(4);
  }, 300000);
});
