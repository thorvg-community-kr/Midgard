import { describe, expect, it } from 'vitest';
import { aesirParts, AesirPose, aesirPoseSpan, poseAesir, type AesirParts } from '../../packages/native-renderer/src/aesir-figures';
import { SceneNode, ShapeNode } from '../../packages/native-renderer/src/paint';

const melee = ['thor', 'loki', 'tyr'] as const;
const heroes = [...melee, 'freyja'] as const;

function weaponEnd(parts: AesirParts): number {
  const weapon = parts.held.children[0];
  if (!(weapon instanceof SceneNode)) throw new Error('Expected the weapon mounted at its grip');
  const ys = weapon.children.flatMap((paint) => paint instanceof ShapeNode
    ? paint.commands.flatMap((command) => {
      if (command[0] === 'M' || command[0] === 'L') return [command[2]];
      if (command[0] === 'C') return [command[6]];
      return [];
    })
    : []);
  const top = Math.min(...ys), bottom = Math.max(...ys);
  return -top > bottom ? top : bottom;
}

describe('the companion hero rigs', () => {
  it.each(heroes)('draws %s’s weapon arm behind the torso and the other arm in front', (id) => {
    const parts = aesirParts(id), { frame, skeleton } = parts.figure;
    poseAesir(parts, AesirPose.Strike, 0.18, 0, 1);
    const layers = parts.skin.node.children;
    const layer = (bone: string, group = false) => {
      const matrix = frame.matrix(skeleton.bone(bone)).map(Math.fround);
      return layers.findIndex((paint) =>
        (paint instanceof SceneNode) === group && paint.matrix.every((value, index) => value === matrix[index]));
    };
    const farCuff = layer('arm.r.2'), torso = layer('spine');
    const nearCuff = layer('arm.l.2'), weapon = layers.indexOf(parts.held);
    expect(farCuff).toBeGreaterThanOrEqual(0);
    expect(weapon).toBeGreaterThan(farCuff);
    expect(torso).toBeGreaterThan(weapon);
    expect(nearCuff).toBeGreaterThan(torso);
    if (id === 'tyr') expect(layer('arm.l.2', true)).toBeGreaterThan(nearCuff);
  });

  it.each(heroes)('keeps %s’s weapon in the hand through locomotion and combat', (id) => {
    const parts = aesirParts(id), { frame, skeleton } = parts.figure;
    const hand = skeleton.bone('hand.r');
    const [, , x, , , y] = parts.held.children[0].matrix;
    for (const [pose, seconds, speed] of [
      [AesirPose.Idle, 0.25, 1],
      [AesirPose.Walk, 0.85, 30],
      [AesirPose.Run, 0.55, 30],
      [AesirPose.Strike, aesirPoseSpan.strike, 1],
      [AesirPose.Call, aesirPoseSpan.call, 1],
    ] as const) {
      for (let t = 0; t < seconds; t += 1 / 24) {
        poseAesir(parts, pose, t * speed, t, 1 / 24);
        const [a, b, tx, c, d, ty] = parts.held.matrix;
        expect(a * x + b * y + tx).toBeCloseTo(frame.jointX[hand], 5);
        expect(c * x + d * y + ty).toBeCloseTo(frame.jointY[hand], 5);
      }
    }
  });

  it.each(melee)('swings %s’s weapon ahead of the grip at contact', (id) => {
    const parts = aesirParts(id);
    poseAesir(parts, AesirPose.Strike, aesirPoseSpan.strike * 0.22, 0, 1);
    expect(parts.held.matrix[1] * Math.sign(weaponEnd(parts))).toBeGreaterThan(0.8);
  });

  it.each([['thor', 6], ['tyr', 12]] as const)('keeps %s’s working end above the grip at rest', (id, reach) => {
    const parts = aesirParts(id);
    poseAesir(parts, AesirPose.Idle, 0, 0, 1);
    const end = weaponEnd(parts);
    expect(end).toBeLessThan(-reach);
    expect(parts.held.matrix[4] * end).toBeLessThan(-2);
  });

  it('keeps Freyja’s staff shaft in front of her face through the running cycle', () => {
    const parts = aesirParts('freyja'), { frame, skeleton } = parts.figure;
    const head = skeleton.bone('head'), hand = skeleton.bone('hand.r');
    for (let phase = 0; phase <= 16; phase += 0.5) {
      poseAesir(parts, AesirPose.Run, phase, phase / 30, 1 / 24);
      const face = frame.carry(head, 5.5, -24.5);
      const [, b, , , d] = parts.held.matrix;
      const staffX = frame.jointX[hand] + b * (face.y - frame.jointY[hand]) / d;
      expect(staffX).toBeGreaterThan(face.x);
    }
  });
});
