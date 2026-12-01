import { afterEach, expect, it } from 'vitest';
import { experiment, experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { addOccluder, fadeOccluders } from '../../packages/native-renderer/src/occluder-fade';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import type { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { Rect } from '../../packages/native-ui/src/types';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { project } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';

const before = Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, experiment(key)]));
afterEach(() => setExperiments(before));

it('thins two rocks standing one before the other over Odin so that together they show him as one does', () => {
  setExperiments({ ...before, arena: true });
  expect(experiment('arena')).toBe(true);
  const at = project(10, 10),
    s = { treeBounds: [new Rect(at.x - 200, at.y - 300, 400, 400)], view: { x: at.x, y: at.y, zoom: 1 }, viewWidth: 1200, viewHeight: 900 } as unknown as WorldRendererState,
    town = { folk: [{ past: odinPast, position: { x: 10, y: 10 }, health: 1 }], beasts: [], titleShowcase: false } as unknown as Town,
    near = new SceneNode(),
    far = new SceneNode();
  addOccluder(s, 0, { scene: near, box: new Rect(at.x - 100, at.y - 200, 200, 260), foot: at.y + 60, shown: 1, key: 'peak:12:12' });
  addOccluder(s, 0, { scene: far, box: new Rect(at.x - 80, at.y - 150, 160, 200), foot: at.y + 30, shown: 1, key: 'bed:11:11' });
  for (let i = 0; i < 4; i++) fadeOccluders(s, town, 0.5);
  expect([near.alpha, far.alpha]).toEqual([63, 63]);
});
