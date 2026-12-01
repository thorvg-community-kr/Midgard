// The rounds' selection (`unit-select.ts`): a box selects exactly the tree children whose feet lie in it.
import { afterEach, describe, expect, it } from 'vitest';
import { experimentDefaults, setExperiments } from '../../packages/engine/src/experiments';
import { point, project } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { endBox, selected, startBox } from '../../apps/web/src/native/unit-select';
import type { GameCommandApp } from '../../apps/web/src/native/game-commands';

afterEach(() => setExperiments(Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false]))));

describe('selecting by a box', () => {
  it('selects exactly the tree children whose feet lie inside it, and shift adds', () => {
    setExperiments({ ...Object.fromEntries(Object.keys(experimentDefaults()).map((key) => [key, false])), rounds: true });
    const town = newOdinTown(5), odin = odinOf(town)!;
    const units = [0, 1, 2, 3].map((i) => makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(odin.position.x + 2 + i * 2, odin.position.y)), 'worker'));
    // A view that draws the world's pixels where they are: the screen is the projected world.
    const app = { town, viewWidth: 4000, viewHeight: 4000, camera: { zoom: 1, toScreen: (p: { x: number; y: number }) => p, toWorld: (p: { x: number; y: number }) => p } } as unknown as GameCommandApp;
    const screen = (i: number) => project(units[i].position.x, units[i].position.y);
    const box = (a: number, b: number) => [point(Math.min(screen(a).x, screen(b).x) - 6, Math.min(screen(a).y, screen(b).y) - 6), point(Math.max(screen(a).x, screen(b).x) + 6, Math.max(screen(a).y, screen(b).y) + 6)];
    const [from, to] = box(0, 1);
    startBox(town, from);
    expect(endBox(app, to, false)).toBe(true);
    expect(selected(town).sort()).toEqual([units[0].id, units[1].id].sort());
    const [from2, to2] = box(3, 3);
    startBox(town, from2);
    endBox(app, to2, true);
    expect(selected(town).sort()).toEqual([units[0].id, units[1].id, units[3].id].sort());
  });
});
