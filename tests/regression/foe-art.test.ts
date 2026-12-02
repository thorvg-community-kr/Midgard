import { describe, expect, it } from 'vitest';
import { palette } from '../../packages/content/src/midgard-palette';
import { Family, FoeArms, FoeBody, type FoeLook } from '../../packages/engine/src/campaign-steps';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { paints, sheets } from '../../packages/native-renderer/src/foe-families';
import { bossDrawing } from '../../packages/native-renderer/src/boss-poses';
import { monsterBody, monsterHand, monsterKind, poseMonster } from '../../packages/native-renderer/src/monster-figures';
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
    const upperBody = shapesOf(skin.node);
    const originalBlade = sheets.fire.surtr.wield!.layers.filter(layer => layer.bone === 'weapon-grip').flatMap(layer => layer.fills)
      .filter(fill => fill.ink === 'fire.lit' || fill.ink === 'sea.lit');
    expect(originalBlade).toHaveLength(2);
    for (const original of paints(originalBlade)) {
      expect(upperBody.find(shape => shape.color?.join() === original.color?.join())?.commands).toEqual(original.commands);
    }
    expect(upperBody.some(shape => shape.commands.some(([verb]) => verb === 'C'))).toBe(true);
    expect(upperBody.some(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())).toBe(true);
  });

  it.each([
    [Family.Frost, FoeBody.King], [Family.Fire, FoeBody.Captain], [Family.Fire, FoeBody.Surtr],
  ])('seats boss %s/%s’s weapon arm on the body through the entire swing', (family, body) => {
    const kind = kindOf(foe(family, body), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), arm = skin.skeleton.bone('weapon-arm'), torso = skin.skeleton.bone('spine');
    const joint: Point = [skin.skeleton.restX[arm], skin.skeleton.restY[arm]];
    const motion = { swing: true, start: 5, contact: 6.3, heading: { x: 1, y: 0 } };
    const contact = bossDrawing(attack, motion, motion.contact);
    expect(contact).toBe(attack.markers.contact);
    expect(bossDrawing(attack, motion, 6.25)).toBeGreaterThan(contact - 5);
    expect(bossDrawing(attack, motion, 6.5)).toBeGreaterThan(contact);
    for (let frame = 0; frame <= attack.frames; frame++) {
      const pose = kind.bank.pose(attack, frame);
      expectPoint(at(pose[arm], joint), at(pose[torso], joint));
      if (frame === contact) {
        skin.pose(pose);
        expect(pose[arm]).not.toEqual(pose[torso]);
        expect(skin.node.children.some(piece => piece.matrix.every((value, i) => value === Math.fround(pose[arm][i])))).toBe(true);
      }
    }
    const rest = kind.bank.pose(attack, 0)[arm];
    kind.bank.pose(attack, attack.frames)[arm].forEach((value, i) => expect(value).toBeCloseTo(rest[i]));
  });

  it('keeps Surtr’s left grip behind his torso and returns the sword from contact to a low carry', () => {
    const kind = kindOf(foe(Family.Fire, FoeBody.Surtr), MonsterRank.Guardian);
    const { skin, attack } = kind.dress(0, MonsterRank.Guardian), { skeleton } = skin;
    const upper = skeleton.bone('weapon-arm'), elbow = skeleton.bone('weapon-forearm'), wrist = skeleton.bone('weapon-grip'), torso = skeleton.bone('spine');
    const joint = (bone: number): Point => [skeleton.restX[bone], skeleton.restY[bone]];
    const bladePoint: Point = [-23.16, -99.984];
    const bladeAngle = (pose: readonly Matrix[]) => {
      const [x, y] = at(pose[wrist], joint(wrist)), [tipX, tipY] = at(pose[wrist], bladePoint);
      return Math.atan2(tipY - y, tipX - x) * 180 / Math.PI;
    };
    const idle = kind.bank.pose(kind.idle, 0), walk = kind.bank.pose(kind.walk, kind.walk.frames * 0.38);
    expect(skeleton.restX[upper]).toBeLessThan(skeleton.restX[torso]);
    skin.pose(idle);
    expect(skin.node.children.at(-1)!.matrix).toEqual(idle[torso]);
    expect(bladeAngle(idle)).toBeGreaterThan(10);
    expect(bladeAngle(walk)).toBeLessThan(30);
    const raised = kind.bank.pose(attack, attack.markers.raised);
    expectPoint(at(raised[wrist], bladePoint), at(raised[torso], bladePoint));
    const strike = kind.bank.pose(attack, attack.markers.contact);
    expect(bladeAngle(strike)).toBeGreaterThan(40);
    for (let frame = 0; frame <= attack.frames; frame++) {
      const pose = kind.bank.pose(attack, frame);
      expectPoint(at(pose[upper], joint(elbow)), at(pose[elbow], joint(elbow)));
      expectPoint(at(pose[elbow], joint(wrist)), at(pose[wrist], joint(wrist)));
      if (frame >= attack.markers.contact) expect(bladeAngle(pose)).toBeGreaterThan(10);
    }
    expect(bladeAngle(kind.bank.pose(attack, attack.frames))).toBeCloseTo(bladeAngle(idle));
  });

  it('draws Surtr’s contact as the hit lands inside a held animation frame', () => {
    const look = foe(Family.Fire, FoeBody.Surtr), body = new SceneNode(), rank = MonsterRank.Guardian;
    const kind = kindOf(look, rank), { skin, attack } = kind.dress(32, rank);
    monsterBody(body, DungeonKind.Cave, 32, rank, false, look);
    const blade = shapesOf(body).find(shape => shape.color?.slice(0, 3).join() === palette.fire.lit.join())!;
    const boss = { swing: true, start: 4, contact: 5.3, heading: { x: 1, y: 0 } };
    const before = { walking: false, moved: 0, blow: -1, clock: 5.2, boss };
    const impact = kind.bank.pose(attack, attack.markers.contact)[skin.skeleton.bone('weapon-grip')];
    poseMonster(body, before, 1);
    expect(blade.matrix).not.toEqual(impact);
    poseMonster(body, { ...before, clock: 5.3 - 1e-7 }, 1);
    expect(blade.matrix).toEqual(impact);
  });

  it('moves the rime giant’s hand and replaces its club while it swings a tree', () => {
    const body = new SceneNode();
    monsterBody(body, DungeonKind.GiantHall, 42, MonsterRank.Guardian);
    const hand = monsterHand(body), club = (body.children[0] as SceneNode).children.at(-2)!;
    expect(club.alpha).toBe(255);
    const boss = { swing: true, start: 4, contact: 5, heading: { x: 1, y: 0 } };
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 5, boss, carryingTree: true });
    expect(monsterHand(body)).not.toEqual(hand);
    expect(club.alpha).toBe(0);
    poseMonster(body, { walking: false, moved: 0, blow: -1, clock: 6 });
    expect(club.alpha).toBe(255);
  });
});
