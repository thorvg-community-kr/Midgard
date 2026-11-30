import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { ensureOdin } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Camera, project, type Point } from '../../packages/engine/src/geometry';
import type { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { footfall, footingAt, Footing } from '../../packages/native-renderer/src/footfall-dust';
import { killMana } from '../../packages/native-renderer/src/kill-mana';
import { liveParticles } from '../../packages/native-renderer/src/particles/particle-system';
import { recipeOfId } from '../../packages/native-renderer/src/particles/particle-motion';

/** What the emitters read of a renderer: a view of 800 by 600 at zoom 6 on `at`. */
function view(at: Point): WorldRendererState {
  const p = project(at.x, at.y);
  return {
    view: new Camera(p.x, p.y, 6),
    viewWidth: 800,
    viewHeight: 600,
    mistLifted: true,
    reducedMotion: false,
    shownWet: 0,
    sprouts: new Map(),
    beasts: new Map(),
    currentVisibility: { sample: () => 255 },
  } as unknown as WorldRendererState;
}
const named = (s: WorldRendererState, name: string) => {
  const pool = liveParticles(s)?.pool;
  let n = 0;
  for (let i = 0; pool && i < pool.count; i++) if (recipeOfId(pool.recipe[i]).name === name) n++;
  return n;
};
function dryGround(town: Town, s: WorldRendererState): Point {
  const map = town.map();
  for (let y = 4; y < map.height() - 4; ++y)
    for (let x = 4; x < map.width() - 4; ++x) {
      const at = { x: x + 0.5, y: y + 0.5 };
      if (footingAt(s, town, at) === Footing.Dust) return at;
    }
  throw Error('no dry ground');
}

describe('dust underfoot', () => {
  it('kicks dust at a footfall in view, and none for a walker off the view', () => {
    const town = new Town(5, 64),
      probe = view({ x: 0, y: 0 }),
      at = dryGround(town, probe),
      walk = (s: WorldRendererState, key: object) => {
        for (let step = 0; step < 4; ++step)
          footfall(s, town, key, { id: 1, odin: true, foot: { x: at.x + step * 0.3, y: at.y }, steps: step, walking: true, running: false, size: 1, now: step * 0.3 }, 1);
      };
    const seen = view(at);
    walk(seen, {});
    expect(named(seen, 'step-dust')).toBeGreaterThan(0);
    const away = view({ x: at.x + 40, y: at.y + 40 });
    walk(away, {});
    expect(named(away, 'step-dust')).toBe(0);
  });
});

describe('the mana of a kill', () => {
  it('flies to Odin for his own kill and only rises for a kill he learns nothing from', () => {
    const town = new Town(5, 64),
      odin = ensureOdin(town)!,
      near = view(odin.position);
    killMana(near, town, { x: odin.position.x + 1, y: odin.position.y }, odin.id, 7, town.clock(), 12);
    const pool = liveParticles(near)!.pool;
    let motes = 0;
    for (let i = 0; i < pool.count; i++) if (recipeOfId(pool.recipe[i]).name === 'mana-mote' && pool.follow[i] === odin.id) motes++;
    expect(motes).toBe(4);

    const far = { x: odin.position.x + 20, y: odin.position.y },
      child = makeSprout(town, TreeSpecies.GreenFir, far),
      there = view(far);
    killMana(there, town, far, child.id, 9, town.clock(), 12);
    expect(named(there, 'mana-mote')).toBe(0);
    expect(named(there, 'mana-fade')).toBeGreaterThan(0);
  });
  it('gives the later kills of one blow a single mote each', () => {
    const town = new Town(5, 64),
      odin = ensureOdin(town)!,
      s = view(odin.position),
      at = { x: odin.position.x + 1, y: odin.position.y };
    for (let k = 0; k < 3; k++) killMana(s, town, at, odin.id, 20 + k, town.clock(), 12);
    expect(named(s, 'mana-mote')).toBe(6);
  });
});
