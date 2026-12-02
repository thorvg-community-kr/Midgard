import { describe, expect, it, vi } from 'vitest';
import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { point, project } from '../../packages/engine/src/geometry';
import { Activity, Monster } from '../../packages/engine/src/person';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { Traffic } from '../../packages/engine/src/traffic';
import { beginConstructionStroke } from '../../packages/engine/src/work-stroke';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { monsterBody, monsterKind, poseMonster } from '../../packages/native-renderer/src/monster-figures';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { pickSource } from '../../packages/native-renderer/src/world-pick-registry';
import { moveAgents } from '../../packages/native-renderer/src/world-people';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { resetSproutRows } from '../../packages/native-renderer/src/world-sprouts';

describe('unit animation playback', () => {
  it.each([
    [30, 1, 6, 24],
    [60, 1, 3, 18],
    [144, 3, 2.45, 12],
    [120, 1, 1, 8],
  ])('poses active units at %i Hz, speed %i, zoom %s', (hz, speed, zoom, smallFps) => {
    const town = newOdinTown(5), odin = odinOf(town)!, start = town.clock();
    const child = makeSprout(town, 0, odin.position);
    const guard = makeSprout(town, 0, odin.position, 'warrior');
    guard.activity = Activity.Fighting;
    for (const person of [odin, child]) {
      beginConstructionStroke(town, person, 0, odin.position, 'building');
      person.workStroke!.contact = start + 4;
      person.workStroke!.end = start + 8;
    }
    const state = new WorldRendererState({} as ThorVGNamespace);
    state.view.zoom = zoom;
    state.sceneView = true;
    state.rows = Array.from({ length: 256 }, () => new SceneNode());
    const traffic = new Traffic(5);
    const render = (seconds: number) => moveAgents(state, town, traffic, seconds, []);
    render(0);
    const heroDraw = vi.spyOn(state.figures.get(odin.id)!.doll, 'pose');
    const workDraw = vi.spyOn(state.sprouts.get(child.id)!.figure, 'pose');
    const guardDraw = vi.spyOn(state.sprouts.get(guard.id)!.figure, 'pose');
    for (let i = 1; i <= hz; i++) {
      town.time = start + i / hz * speed;
      render(i / hz);
    }
    expect(heroDraw).toHaveBeenCalledTimes(24);
    expect(workDraw).toHaveBeenCalledTimes(smallFps);
    expect(guardDraw).not.toHaveBeenCalled();
    for (let i = 0; i < hz; i++) render(1);
    expect(heroDraw).toHaveBeenCalledTimes(24);
    expect(workDraw).toHaveBeenCalledTimes(smallFps);
    expect(guardDraw).not.toHaveBeenCalled();
    beginConstructionStroke(town, guard, 0, guard.position, 'building');
    render(1 + 1 / smallFps);
    expect(guardDraw).toHaveBeenCalledTimes(1);
  });

  it.each([[6, 120], [3.5, 18], [2.5, 12], [1.5, 8]])(
    'updates small units and their pick targets together at zoom %s', (zoom, moves) => {
      const town = newOdinTown(5), at = odinOf(town)!.position;
      const child = makeSprout(town, 0, { ...at });
      const foe = new Monster(1200, -1, { ...at });
      town.beasts.push(foe);
      const state = new WorldRendererState({} as ThorVGNamespace);
      state.sceneView = true;
      state.view.zoom = zoom;
      state.currentVisibility.sample = () => 255;
      state.rows = Array.from({ length: 256 }, () => new SceneNode());
      const traffic = new Traffic(5), start = town.clock();
      moveAgents(state, town, traffic, 0, []);
      const figures = [state.sprouts.get(child.id)!.paint, state.beasts.get(foe.id)!.paint];
      const previous = figures.map(p => p.matrix[2]), changes = [0, 0];
      for (let i = 1; i <= 120; ++i) {
        town.time = start + i / 120;
        child.position = foe.position = point(at.x + i / 120, at.y);
        moveAgents(state, town, traffic, i / 120, []);
        figures.forEach((p, j) => {
          const foot = pickSource(p)!.foot;
          expect(p.matrix[2]).toBeCloseTo(project(foot.x, foot.y).x, 3);
          if (p.matrix[2] !== previous[j]) ++changes[j];
          previous[j] = p.matrix[2];
        });
      }
      expect(changes).toEqual([moves, moves]);
      state.rows = Array.from({ length: 256 }, () => new SceneNode());
      resetSproutRows(state);
      const beast = state.beasts.get(foe.id)!;
      beast.row = -1;
      moveAgents(state, town, traffic, 1, []);
      const sprout = state.sprouts.get(child.id)!;
      expect(state.rows[sprout.row].children).toContain(sprout.paint);
      expect(state.rows[beast.row].children).toContain(beast.paint);
      state.view.zoom = 6;
      moveAgents(state, town, traffic, 1, []);
      for (const p of figures) expect(pickSource(p)!.foot.x).toBeCloseTo(at.x + 1, 4);
      // A drag in the stopped scene editor positions a unit even though its playback clock stays at zero.
      state.setSceneView(true);
      state.view.zoom = 1;
      moveAgents(state, town, traffic, 0, []);
      child.position = foe.position = point(at.x + 2, at.y);
      moveAgents(state, town, traffic, 0, []);
      for (const p of figures) expect(pickSource(p)!.foot.x).toBeCloseTo(at.x + 2, 4);
    });

  it('skips monster drawings between slots, through a held windup and out of view', () => {
    const kind = monsterKind(DungeonKind.Ruin), body = new SceneNode();
    monsterBody(body, DungeonKind.Ruin, 7, MonsterRank.Grunt);
    poseMonster(body, { walking: true, moved: 0, blow: -1, clock: 0 }, 0);
    const sample = vi.spyOn(kind.bank, 'pose');
    try {
      const moment = { walking: true, moved: 1 / kind.pace, blow: -1, clock: 0 };
      for (let i = 1; i <= 144; i++)
        poseMonster(body, { ...moment, clock: i * 3 / 144 }, i / 144);
      expect(sample).toHaveBeenCalledTimes(24);
      poseMonster(body, { ...moment, windup: 1 }, 2);
      sample.mockClear();
      for (let i = 1; i <= 144; i++)
        poseMonster(body, { ...moment, windup: 1, clock: i / 144 }, 2 + i / 144);
      expect(sample).not.toHaveBeenCalled();
      poseMonster(body, { ...moment, unseen: true }, 4);
      expect(sample).not.toHaveBeenCalled();
      poseMonster(body, moment, 4);
      expect(sample).toHaveBeenCalledTimes(1);
    } finally {
      sample.mockRestore();
    }
  });
});
