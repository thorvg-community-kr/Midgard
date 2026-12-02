import { describe, expect, it } from 'vitest';
import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { distance, point, project, segmentsCross, unproject, type Point } from '../../packages/engine/src/geometry';
import { newOdinTown } from '../../packages/engine/src/odin-player';
import { makeSprout } from '../../packages/engine/src/sprouts';
import { bandSlot, postBand, setShare, stepBand } from '../../packages/engine/src/odin-band';
import { separatePeople } from '../../packages/engine/src/person-navigation';
import { Activity, Monster } from '../../packages/engine/src/person';
import { standToFight } from '../../packages/engine/src/fighter-ring';
import { Product } from '../../packages/engine/src/building-catalog';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { moveSprout } from '../../packages/native-renderer/src/world-sprouts';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { sproutModules } from '../../packages/native-renderer/src/sprout-modular-art';
import { sproutHeight } from '../../packages/native-renderer/src/sprout-appearance';
import { ModularSproutMotion } from '../../packages/native-renderer/src/sprout-modular-motion';
import { sproutPortraits } from '../../packages/native-renderer/src/sprout-modular-portrait';

function meadow() {
  const town = newOdinTown(5);
  town.grid.walkable = () => true;
  town.grid.clear = () => true;
  return town;
}

describe('a tree child walks into place', () => {
  it('takes shorter first and last steps and sheds speed on a reversal', () => {
    const town = meadow();
    const p = makeSprout(town, 0, point(30, 30));
    town.walkingSpeed = () => 1;
    p.path = [point(31, 30)];
    p.activity = Activity.Moving;
    const steps: number[] = [];
    for (let i = 0; i < 110 && p.moving(); i++) {
      const x = p.position.x;
      town.walk(p, 1 / 60);
      steps.push(p.position.x - x);
    }
    expect(steps[0]).toBeLessThan(.004);
    expect(Math.max(...steps)).toBeCloseTo(1 / 60, 4);
    expect(steps.at(-3)!).toBeLessThan(.008);
    expect(p.position).toEqual(point(31, 30));
    p.path = [point(33, 30)];
    for (let k = 0; k < 12; k++) town.walk(p, 1 / 60);
    const turnedAt = p.position.x;
    p.path = [point(30, 30)];
    town.walk(p, 1 / 60);
    expect(p.position.x).toBeGreaterThan(turnedAt);
    for (let k = 0; k < 30; k++) town.walk(p, 1 / 60);
    expect(p.position.x).toBeLessThan(turnedAt);
  });

  it('arrives when shoved on its last inch instead of circling the one point it shares with a crew mate', () => {
    // Two of a road crew sent to the front's one point used to shove each other round it for good, turning left and
    // right at every half turn, and the road was never laid.
    const town = meadow();
    town.walkingSpeed = () => 2.1;
    const goal = point(31, 31),
      pair = [makeSprout(town, 0, point(30, 31.4)), makeSprout(town, 0, point(31.6, 30.7))];
    for (const p of pair) {
      p.path = [goal];
      p.activity = Activity.DeliveringMaterials;
    }
    for (let i = 0; i < 120 && pair.some((p) => p.moving()); i++) {
      separatePeople(town, 1 / 60);
      for (const p of pair) town.walk(p, 1 / 60);
    }
    for (const p of pair) {
      expect(p.moving()).toBe(false);
      expect(distance(p.position, goal)).toBeLessThan(.09);
    }
  });

  it('takes neighbour clearance on its next moving step while a worker stays planted', () => {
    const town = meadow();
    const a = makeSprout(town, 0, point(31, 30));
    const worker = makeSprout(town, 0, point(31.025, 30.04));
    a.path = [point(31, 33)];
    a.activity = Activity.Moving;
    worker.activity = Activity.Building;
    worker.ordered = true;
    const before = { ...a.position }, stand = { ...worker.position };
    separatePeople(town, 1 / 60);
    expect(a.position).toEqual(before);
    town.walk(a, 1 / 60);
    expect(a.position.x).toBeLessThan(before.x);
    expect(a.position.y).toBeGreaterThan(before.y);
    expect(worker.position).toEqual(stand);
  });

  it('takes uncrossed places and keeps existing places when another warrior joins', () => {
    const town = meadow();
    town.folk[0].position = point(30, 30);
    const kids = Array.from({ length: 24 }, (_, i) => {
      const angle = i * 2.399963 + .31, radius = .35 + .35 * Math.sqrt(i);
      const from = point(30 + Math.cos(angle) * radius, 30 + Math.sin(angle) * radius);
      return makeSprout(town, i % 4, from, i % 3 ? 'warrior' : 'archer');
    });
    setShare(town, 1);
    const places = new Map(town.band.places);
    const side = (a: Point, b: Point, c: Point) => (b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x);
    for (let i = 0; i < kids.length; i++) {
      for (let j = i + 1; j < kids.length; j++) {
        const a = kids[i].position, b = places.get(kids[i].id)!;
        const c = kids[j].position, d = places.get(kids[j].id)!;
        expect(side(a, b, c) * side(a, b, d) < -1e-7 && side(c, d, a) * side(c, d, b) < -1e-7).toBe(false);
      }
    }
    // The original company has taken these places before the next draft.
    for (const child of kids) child.position = { ...places.get(child.id)! };
    town.time += 1 / 60;
    const newcomer = makeSprout(town, 0, point(30.5, 29.5), 'warrior');
    setShare(town, 1);
    for (const [id, at] of places) expect(town.band.places.get(id)).toEqual(at);
    const depth = (at: Point) => at.x * town.band.front.x + at.y * town.band.front.y;
    const archers = kids.filter((_, i) => i % 3 === 0);
    const archerFront = Math.max(...archers.map(p => depth(places.get(p.id)!)));
    expect(depth(town.band.places.get(newcomer.id)!)).toBeGreaterThanOrEqual(archerFront - .001);
  });

  it('approaches an open side of the same striking ring without cutting across a reserved approach', () => {
    const town = meadow(), foe = new Monster(town.nextMonster++, -1, point(30, 30));
    town.beasts.push(foe);
    const paths = [[-.55, 1.33], [-.68, 1.2]].map(([angle, radius]) => {
      const from = point(30 + Math.cos(angle) * radius, 30 + Math.sin(angle) * radius);
      const p = makeSprout(town, 0, from, 'warrior');
      p.activity = Activity.Fighting;
      p.foe = foe.id;
      expect(standToFight(town, p, foe, .52, false, 0, false, () => true)?.strikes).toBe(true);
      return [from, p.path[0]];
    });
    expect(segmentsCross(paths[0][0], paths[0][1], paths[1][0], paths[1][1])).toBe(false);
  });

  it('walks the outer ranks into the posted line before planting', () => {
    const town = meadow(), center = point(30, 30);
    town.folk[0].position = center;
    const kids = Array.from({ length: 40 }, (_, i) => {
      const at = bandSlot(town, center, i);
      const from = point(center.x + (at.x - center.x) * 1.65, center.y + (at.y - center.y) * 1.65);
      return makeSprout(town, i % 4, from, 'warrior');
    });
    setShare(town, 1);
    postBand(town);
    const outside = kids.filter(p => distance(p.position, center) > 4);
    expect(outside.length).toBeGreaterThan(3);
    expect(outside.every(p => !p.holding)).toBe(true);
    town.time += 3.25;
    stepBand(town);
    for (const p of outside) {
      expect(p.holding).toBe(false);
      expect(p.moving()).toBe(true);
    }
  });

  it('limits a follower near its place to its own pace while Odin moves faster', () => {
    const town = meadow();
    const odin = town.folk[0], child = makeSprout(town, 0, point(30, 30));
    odin.position = point(32, 28);
    town.grid.speedAt = () => 1;
    setShare(town, 1);
    town.band.streaming = false;
    child.ordered = true;
    child.task = child.activity = Activity.Moving;
    const steps: number[] = [];
    for (let i = 0; i < 30; i++) {
      town.time += 1 / 60;
      odin.position = point(odin.position.x + .04, odin.position.y - .04);
      const before = project(child.position.x, child.position.y);
      child.goal = point(child.position.x + .05, child.position.y - .05);
      child.path = [{ ...child.goal }];
      town.walk(child, 1 / 60);
      steps.push(distance(before, project(child.position.x, child.position.y)));
    }
    expect(Math.max(...steps)).toBeCloseTo(Math.SQRT2 * 32 / 60, 3);
  });

  it.each([
    { clip: 'walk', dx: .55, dy: .22, frames: 23 },
    { clip: 'run', dx: .8, dy: 1.2, frames: 16 },
    { clip: 'carry', dx: .8, dy: 1.2, frames: 23 },
  ])('draws $clip with the reviewed leg poses and cadence through a turn', ({ clip, dx, dy, frames }) => {
    const town = meadow();
    town.walkingSpeed = () => 1;
    const p = makeSprout(town, 0, point(30, 30));
    const state = new WorldRendererState({} as ThorVGNamespace);
    state.sceneView = true;
    state.rows = Array.from({ length: 256 }, () => new SceneNode());
    state.view.zoom = 6;
    p.path = [point(32, 29)];
    p.activity = Activity.Moving;
    if (clip === 'carry') {
      p.carrying = 1;
      p.carriedProduct = Product.Wood;
    }
    const view = { x: -1e4, y: -1e4, w: 2e4, h: 2e4 };
    const at = project(30, 30);
    moveSprout(state, town, p, 0, view, state.rows.length, undefined);
    const sprite = state.sprouts.get(p.id)!;
    const modules = sproutModules(sprite.wears, 'axe', 'wood', clip === 'carry' ? 'logs' : null, false, sprite.figure.primary);
    const mounts = modules.filter((part, i) =>
      !i || part.binding !== modules[i - 1].binding || part.visibility !== modules[i - 1].visibility
    );
    const legs = mounts.flatMap((part, mount) =>
      part.name === 'near-leg' || part.name === 'far-leg' ? [{ mount, bone: part.binding as number }] : []
    );
    const reviewed = new ModularSproutMotion(sprite.figure.primary, sproutPortraits[sprite.wears.person].presentation);
    let previousPhase = 0, cycles = 0, drawings = 0;
    for (let frame = 1; frame <= 140; frame++) {
      const side = frame < 70 ? 1 : -1;
      at.x += dx * side;
      at.y += dy * side;
      town.time += 1 / 60;
      p.position = unproject(at.x, at.y);
      moveSprout(state, town, p, frame / 60, view, state.rows.length, undefined);
      expect(sprite.facing.side).toBe(side);
      expect(sprite.paint.matrix[2]).toBeCloseTo(at.x, 4);
      expect(sprite.paint.matrix[5]).toBeCloseTo(at.y, 4);
      if (frame < 32) continue;
      expect(sprite.pose.clip).toBe(clip);
      const phase = (sprite.pose.phase + Number(sprite.pose.opposite)) / 2;
      if (frame > 32) {
        const advance = (phase - previousPhase + 1) % 1;
        // A 24 fps drawing spans two or three refreshes on a 60 Hz display.
        expect(advance).toBeLessThanOrEqual(3 * 24 / frames / 60 + 1e-6);
        if (advance > 0 && frame > 60 && frame <= 120) ++drawings;
        cycles += advance;
      }
      previousPhase = phase;
      reviewed.sample(sprite.pose, 'axe', false);
      for (const { mount, bone } of legs) {
        const actual = sprite.paint.children[mount].matrix;
        const expected = reviewed.frame.matrix(bone);
        for (let i = 0; i < 6; i++) expect(actual[i]).toBeCloseTo(expected[i] * sproutHeight / 177, 5);
      }
    }
    expect(cycles).toBeGreaterThan(1);
    expect(drawings).toBe(24);
  });
});
