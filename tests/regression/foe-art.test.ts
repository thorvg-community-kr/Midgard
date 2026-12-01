import { describe, expect, it } from 'vitest';
import { palette } from '../../packages/content/src/midgard-palette';
import { Family, FoeArms, FoeBody, type FoeLook } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { paints, sheets } from '../../packages/native-renderer/src/foe-families';
import { monsterKind } from '../../packages/native-renderer/src/monster-figures';
import { rankScale } from '../../packages/native-renderer/src/monster-rank-look';
import { SceneNode, ShapeNode, type Matrix, type PaintNode } from '../../packages/native-renderer/src/paint';
import { sproutSockets } from '../../packages/native-renderer/src/sprout-modular-motion';

const foe = (family: Family, body: FoeBody, arms = FoeArms.None): FoeLook => ({ family, body, arms });
const kindOf = (look: FoeLook, rank = MonsterRank.Grunt) => monsterKind(DungeonKind.Cave, rank, look);
const shapesOf = (node: PaintNode): ShapeNode[] =>
  node instanceof SceneNode ? node.children.flatMap(shapesOf) : node instanceof ShapeNode ? [node] : [];

type Point = readonly [number, number];
const at = (m: Matrix, [x, y]: Point): Point => [m[0] * x + m[1] * y + m[2], m[3] * x + m[4] * y + m[5]];
function expectPoint(a: Point, b: Point): void {
  expect(a[0]).toBeCloseTo(b[0], 3);
  expect(a[1]).toBeCloseTo(b[1], 3);
}

// The modular weapons and fists are closed polyline fills in their rest coordinates.
function covers(node: PaintNode, [x, y]: Point): boolean {
  return shapesOf(node).some(shape => {
    const loops: Point[][] = [];
    for (const [verb, px, py] of shape.commands) {
      if (verb === 'M') loops.push([[px, py]]);
      if (verb === 'L') loops.at(-1)!.push([px, py]);
    }
    return loops.some(loop => {
      let inside = false;
      for (let i = 0; i < loop.length; i++) {
        const [ax, ay] = loop[i], [bx, by] = loop[(i + 1) % loop.length];
        if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) inside = !inside;
      }
      return inside;
    });
  });
}

describe('campaign enemy art', () => {
  it('puts armed fire infantry at the height of a brute and keeps the wolves low', () => {
    const brute = kindOf(foe(Family.Fire, FoeBody.Giant), MonsterRank.Brute);
    const bruteHeight = brute.top * .6 * rankScale(MonsterRank.Brute)[1];
    const soldier = kindOf(foe(Family.Fire, FoeBody.Soldier, FoeArms.Sword));
    const archer = kindOf(foe(Family.Fire, FoeBody.Soldier, FoeArms.Bow), MonsterRank.Spitter);
    expect(soldier.top * .7).toBeCloseTo(bruteHeight, 0);
    expect(archer.top * .7).toBeCloseTo(bruteHeight, 0);
    expect(kindOf(foe(Family.Fire, FoeBody.Wolf)).top * .72).toBeLessThan(bruteHeight * .4);
  });

  it('reuses the eyeless fire giant silhouette in frost materials', () => {
    const skin = (family: Family) => kindOf(foe(family, FoeBody.Giant), MonsterRank.Brute).dress(0, MonsterRank.Brute).skin;
    const cold = shapesOf(skin(Family.Frost).node), hot = shapesOf(skin(Family.Fire).node);
    expect(cold.map(shape => shape.commands)).toEqual(hot.map(shape => shape.commands));
    expect(cold.map(shape => shape.color)).not.toEqual(hot.map(shape => shape.color));
    expect(sheets.modular.fire.giant.parts.head.map(fill => fill.ink)).toEqual(['ash.shade', 'ash.lit']);
  });

  it.each([FoeArms.Club, FoeArms.Sword, FoeArms.Spear, FoeArms.Bow])('keeps fire weapon %s on its grips throughout the motion', arms => {
    const bow = arms === FoeArms.Bow, spear = arms === FoeArms.Spear;
    const rank = bow ? MonsterRank.Spitter : MonsterRank.Grunt;
    const kind = kindOf(foe(Family.Fire, FoeBody.Soldier, arms), rank);
    const { skin, attack } = kind.dress(0, rank), { children } = skin.node;
    const bone = (name: string) => skin.skeleton.bone(name);
    const firstAttack = kind.bank.pose(attack, attack.markers.contact ?? 0);
    skin.pose(firstAttack);
    const layerOf = (name: string) => children.flatMap((node, i) =>
      node.matrix.every((value, j) => value === Math.fround(firstAttack[bone(name)][j])) ? [i] : []);
    const [tool] = layerOf('tool'), [torso] = layerOf('torso');
    expect(tool).toBeGreaterThan(torso);
    const frontArm = layerOf('near-sleeve'), farArm = layerOf('far-sleeve');
    expect(frontArm).toHaveLength(2);
    expect(frontArm[0]).toBeLessThan(tool);
    expect(frontArm[1]).toBeGreaterThan(tool);
    expect(farArm).toHaveLength(spear || bow ? 2 : 1);
    expect(farArm[0]).toBeLessThan(torso);
    expect(covers(children[frontArm[1]], sproutSockets.near)).toBe(true);
    if (spear || bow) {
      expect(farArm[1]).toBeGreaterThan(tool);
      expect(covers(children[farArm[1]], sproutSockets.far)).toBe(true);
    }
    expect(covers(children[tool], [0, 0])).toBe(true);
    if (spear) expect(covers(children[tool], [-23, 0])).toBe(true);
    const { tip, span } = sheets.modular.fireBowPins;
    if (bow) {
      expect(covers(children[tool], [tip, -span])).toBe(true);
      expect(covers(children[tool], [tip, span])).toBe(true);
    }

    for (const clip of [kind.idle, kind.walk, attack]) {
      for (let frame = 0; frame < clip.frames; frame++) {
        const pose = kind.bank.pose(clip, frame), weapon = pose[bone('tool')];
        const near = at(pose[bone('near-sleeve')], sproutSockets.near);
        const far = at(pose[bone('far-sleeve')], sproutSockets.far);
        expectPoint(bow ? far : near, at(weapon, [0, 0]));
        if (spear) expectPoint(far, at(weapon, [-23, 0]));
        if (bow) {
          expectPoint(at(pose[bone('bow-upper')], [0, 0]), at(weapon, [tip, -span]));
          expectPoint(at(pose[bone('bow-lower')], [0, 0]), at(weapon, [tip, span]));
          if (clip === attack && frame < (attack.markers.contact ?? 0)) {
            expectPoint(at(pose[bone('bow-upper')], [0, 1]), near);
            expectPoint(at(pose[bone('arrow')], [0, 0]), near);
          }
        }
      }
    }
  });

  it('preserves Surtr’s original blade outline and flame planes during path cleanup', () => {
    const surtr = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin } = surtr.dress(0, MonsterRank.Guardian);
    const upperBody = shapesOf(skin.node.children.at(-1)!);
    const originalBlade = sheets.fire.surtr.parts.mass.filter(fill => fill.ink === 'fire.lit' || fill.ink === 'sea.lit');
    for (const original of paints(originalBlade)) {
      expect(upperBody.find(shape => shape.color?.join() === original.color?.join())?.commands).toEqual(original.commands);
    }
    expect(upperBody.some(shape => shape.commands.some(([verb]) => verb === 'C'))).toBe(true);
    expect(upperBody.some(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())).toBe(true);
  });
});
