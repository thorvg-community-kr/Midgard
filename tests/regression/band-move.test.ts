import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { distance, point, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown, steerOdin } from '../../packages/engine/src/odin-player';
import { rebuildGround } from '../../packages/engine/src/play-area';
import { shapingOf } from '../../packages/engine/src/shore-shaping';
import { Terrain } from '../../packages/engine/src/world-types';
import { walkingObstacles } from '../../packages/engine/src/town-models';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { rallyBand, setShare } from '../../packages/engine/src/odin-band';
import type { UnitType } from '../../packages/engine/src/unit-types';

const dt = 1 / 60;
// No raider comes meanwhile: what is measured is how the band moves with him.
beforeAll(() => setInvasionDials({ stream: false }));
afterAll(resetInvasionDials);
/** Odin on the founding shore's open ground, and a way to place things round him. */
function meadow() {
  const town = newOdinTown(5),
    camp = town.world.camp(),
    open = (at: Point) => {
      // The walks go along x; the play area's fenced ground has no fifteen tiles open every way.
      for (let dy = -4; dy <= 4; ++dy)
        for (let dx = -7; dx <= 7; ++dx) {
          const q = point(at.x + dx, at.y + dy);
          if (!town.grid.walkable(q) || !town.grid.clear(at, q, Infinity, true)) return false;
        }
      return true;
    };
  // The nearest open ground to the camp's spot.
  let middle: Point | null = null,
    nearest = Infinity;
  for (let y = 8; y < town.world.height() - 8; ++y)
    for (let x = 8; x < town.world.width() - 8; ++x) {
      const at = point(x + 0.5, y + 0.5),
        gap = distance(at, camp);
      if (gap < nearest && open(at)) ((middle = at), (nearest = gap));
    }
  // Open grass the whole way, so that only the band's walk is measured: no wood (the field's edge moves with the way
  // in: `clearField`) and none of the stone a closed way holds (`shore-shaping.ts`), which the band would stop to work.
  for (let y = Math.floor(middle!.y) - 9; y <= middle!.y + 9; ++y)
    for (let x = Math.floor(middle!.x) - 12; x <= middle!.x + 12; ++x) {
      const tile = town.world.at(x, y);
      if (Math.abs(y - middle!.y) < 5 && Math.abs(x - middle!.x) < 8) tile.trees = 0;
      if (tile.terrain === Terrain.Rock && shapingOf(town.world)!.rocks.includes(y * town.world.width() + x)) tile.terrain = Terrain.Meadow;
    }
  rebuildGround(town, walkingObstacles(town.placed));
  const odin = town.folk[0];
  odin.position = middle!;
  const at = (dx: number, dy: number) => point(middle!.x + dx, middle!.y + dy);
  return { town, odin, at };
}
const run = (town: ReturnType<typeof newOdinTown>, ticks: number, way?: Point) => {
  for (let i = 0; i < ticks; ++i) {
    if (way) steerOdin(town, way);
    town.advance(dt);
  }
};

describe('the band moves with Odin as the player walks him', () => {
  it('keeps a follower ahead of him through a reversal, going his new way at once', () => {
    const { town, odin, at } = meadow();
    const child = makeSprout(town, TreeSpecies.GreenFir, at(-1.5, 0), 'warrior');
    setShare(town, 1);
    run(town, 120);
    // Walked right long enough for the band to come; the child stood on his left, behind him.
    run(town, 90, point(1, 0));
    expect(town.band.streaming).toBe(true);
    expect(child.position.x).toBeLessThan(odin.position.x);
    // He turns back to the left: the child is now ahead of him and stays so, going left with him.
    let highest = -Infinity;
    for (let i = 0; i < 150; ++i) {
      const before = child.position.x;
      run(town, 1, point(-1, 0));
      highest = Math.max(highest, child.position.x - odin.position.x);
      if (i >= 15) expect(child.position.x).toBeLessThan(before + 1e-6);
    }
    expect(highest).toBeLessThan(-0.3);
  });

  it('settles round him when he stops, blades toward the way he went', () => {
    const { town, odin, at } = meadow();
    const kinds: UnitType[] = ['warrior', 'archer'];
    const band = Array.from({ length: 12 }, (_, i) =>
      makeSprout(
        town,
        TreeSpecies.GreenFir,
        at(
          Math.cos(i * 2.4) * (0.8 + 0.4 * Math.sqrt(i)),
          Math.sin(i * 2.4) * (0.8 + 0.4 * Math.sqrt(i)),
        ),
        kinds[i % 2],
      ),
    );
    setShare(town, 1);
    run(town, 120);
    run(town, 180, point(1, 0));
    steerOdin(town, point(), false);
    run(town, 45);
    // Their places are laid round him, blades toward the way he went; they come in to them.
    const places = band.map((p) => town.band.places.get(p.id)!);
    const sides = new Set(
      places.map(
        (q) =>
          Math.floor(
            (Math.atan2(q.y - odin.position.y, q.x - odin.position.x) + Math.PI) / (Math.PI / 2),
          ) % 4,
      ),
    );
    expect(sides.size).toBe(4);
    for (const q of places) expect(distance(q, odin.position)).toBeLessThan(2.6);
    run(town, 60);
    for (const p of band) expect(distance(p.position, odin.position)).toBeLessThan(3.2);
    const ahead = (type: UnitType) => {
      const of = places.filter((_, i) => kinds[i % 2] === type);
      return of.reduce((sum, q) => sum + q.x - odin.position.x, 0) / of.length;
    };
    expect(ahead('warrior')).toBeGreaterThan(ahead('archer') + 0.5);
  });
});

// The user, 2026-11-30: 'make them follow the player's movement only when the player's input keeps going for 1 second
// in the direction that makes the distance grow (stopping what they do at once).'
describe('the band leaves its ground only after a second of walking away', () => {
  function settled() {
    const { town, odin, at } = meadow();
    const band = Array.from({ length: 6 }, (_, i) =>
      makeSprout(
        town,
        TreeSpecies.GreenFir,
        at(Math.cos(i * 2.4) * 1.2, Math.sin(i * 2.4) * 1.2),
        'warrior',
      ),
    );
    setShare(town, 1);
    run(town, 1, point(1, 0));
    steerOdin(town, point(), false);
    run(town, 240);
    return { town, odin, band };
  }
  it('stirs nobody for a walk back and forth', () => {
    const { town } = settled();
    for (const way of [point(1, 0), point(-1, 0), point(1, 0)])
      for (let i = 0; i < 40; ++i) {
        run(town, 1, way);
        expect(town.band.called).toEqual([]);
        expect(town.band.streaming).toBe(false);
      }
  });
  it('calls everyone at once when the walk away has lasted its second', () => {
    const { town, band } = settled();
    run(town, 54, point(1, 0));
    expect(town.band.called).toEqual([]);
    run(town, 12, point(1, 0));
    expect([...town.band.called].sort()).toEqual(band.map((p) => p.id).sort());
  });
  it('heeds a call wherever he walks, though no walk lasts its second', () => {
    const { town, odin, band } = settled();
    rallyBand(town);
    // Three short walks away, each broken before its second: the call still brings them to where he stops.
    for (let k = 0; k < 3; ++k) {
      run(town, 48, point(1, 0));
      steerOdin(town, point(), false);
      run(town, 6);
    }
    run(town, 120);
    for (const p of band) expect(distance(p.position, odin.position)).toBeLessThan(3);
  });
});
