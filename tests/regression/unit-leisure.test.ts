import { describe, expect, it } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { distance } from '../../packages/engine/src/geometry';
import { ensureOdin, newOdinTown } from '../../packages/engine/src/odin-player';
import { roundOutlook } from '../../packages/engine/src/raid-rounds';
import { isSprout, makeSprout } from '../../packages/engine/src/sprouts';
import type { UnitType } from '../../packages/engine/src/unit-types';

// The user, 2026-12-02: "when the units have nothing to do, they can just go into their home, or stay freely in an idle
// state. They don't have to be near the campfire." (`unit-leisure.ts`)
describe('tree children at their leisure', () => {
  it('rest in their homes or loose about them in a quiet night, not in a ring at the fire', () => {
    const t = newOdinTown(5);
    ensureOdin(t);
    const camp = t.grid.nearestWalkable(t.world.camp()),
      list = [Structure.Tent, Structure.Tent, Structure.Campfire, Structure.Tent, Structure.Tent];
    for (let i = 0, placed = 0; i < 1500 && placed < list.length; ++i) {
      const r = 3 + 7 * Math.sqrt(i / 1500);
      if (t.place(list[placed], { x: camp.x + Math.cos(i * 2.39996) * r, y: camp.y + Math.sin(i * 2.39996) * r }, 0)) placed++;
    }
    for (const b of t.placed) b.progress = 1;
    for (const id of ['type:warrior', 'type:archer']) t.told.push(`perk:${id}`);
    const kinds: UnitType[] = ['warrior', 'archer'];
    for (let i = 0; i < 16; ++i)
      makeSprout(t, i % 2, t.grid.nearestWalkable({ x: camp.x + Math.cos(i * 2.4) * 2, y: camp.y + Math.sin(i * 2.4) * 2 }), kinds[i % 2]);
    ++t.changes;
    const fire = t.placed.find((b) => b.kind === Structure.Campfire)!.center;
    let samples = 0, atFire = 0, inside = 0;
    for (let i = 0; i < 1200 && samples < 20; ++i) {
      t.advance(0.1);
      const o = roundOutlook(t);
      if (i % 10 || o?.phase !== 'night' || o.left > 0 || o.since < 10) continue;
      const kids = t.folk.filter((p) => isSprout(p) && p.health > 0);
      ++samples;
      atFire += kids.filter((p) => !p.inside && distance(p.position, fire) <= 3).length;
      inside += kids.filter((p) => p.inside).length;
    }
    expect(samples).toBe(20);
    // Sixteen used to stand round the fire; now a few pass by it.
    expect(atFire / samples).toBeLessThan(5);
    expect(inside / samples).toBeGreaterThan(1);
  });
});
