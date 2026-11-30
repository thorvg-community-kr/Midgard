// The small swarm creature of the standing gates: the same lump under the cleft brow, lifted off the ground on two
// fins of rime that beat like wings.
import { MonsterRank } from '../../engine/src/combat-events';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import { monsterBuild, type MonsterKind } from './monster-look';
import { crest, limb, lump, thought, traced, type Knot } from './thought-parts';
import type { Rgb } from './paint';

const degrees = Math.PI / 180,
  turn = Math.PI * 2;
let kind: MonsterKind | undefined;
export function impKind(): MonsterKind {
  if (kind) return kind;
  const figure = humanoidFigure({
      hip: 2.6,
      chest: 4.6,
      neck: 6.4,
      shoulder: 1.9,
      shoulderDrop: 0.6,
      upperArm: 2,
      forearm: 2.2,
      stance: 0.9,
      knee: 1.4,
      ankle: 0.5,
      extra: [
        { name: 'wing.l', parent: 'chest', x: -1.1, y: -5.5 },
        { name: 'wing.r', parent: 'chest', x: 0.1, y: -5.7 },
        { name: 'tail', parent: 'hips', x: -0.8, y: -2.9 },
      ],
    }),
    { skeleton } = figure,
    wings = [skeleton.bone('wing.l'), skeleton.bone('wing.r')],
    tail = skeleton.bone('tail'),
    legs = ['leg.l.1', 'leg.r.1'].map((name) => skeleton.bone(name)),
    spine = skeleton.bone('spine');
  figure.hover = 3.4;
  const bank = new PoseBank(figure, (pose, clip, frame) => {
    // The fins beat a whole number of times per clip so every loop closes; the body rides each beat.
    const beats = clip === humanoidClips.idle ? 9 : clip === humanoidClips.walk ? 2 : 3,
      beat = Math.sin((turn * beats * frame) / clip.frames);
    pose.angle[wings[0]] = (14 + 26 * beat) * degrees;
    pose.angle[wings[1]] = (8 + 30 * beat) * degrees;
    pose.angle[tail] = (10 * Math.sin((turn * frame) / clip.frames) - 6 * beat) * degrees;
    pose.shiftY[skeleton.bone('hips')] += 0.35 * beat;
    // Legs trail under a flier instead of stepping.
    pose.angle[legs[0]] = (18 - 6 * beat) * degrees;
    pose.angle[legs[1]] = (8 - 6 * beat) * degrees;
    pose.angle[spine] += 8 * degrees;
  });
  const wing = (color: Rgb, x: number, y: number, reach: number) => {
    const knots: Knot[] = [
      [x, y, 1],
      [x - 2.6 * reach, y - 4.4 * reach],
      [x - 6.2 * reach, y - 4.6 * reach],
      [x - 4.4 * reach, y - 1.4 * reach],
      [x - 1.2, y + 1.4, 1],
    ];
    return lump(color, knots);
  };
  kind = {
    bank,
    top: 17,
    shadow: [3.6, 1.5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 24,
    idleHold: 1,
    dress(id, rank) {
      const skin = new RigSkin(skeleton),
        long = 0.94 + monsterBuild(id, 3) * 0.12,
        swarm = rank === MonsterRank.Swarmer;
      skin.piece('wing.l', wing(thought.crestShade, -1.1, -5.5, 0.92));
      skin.piece('wing.r', wing(thought.crest, 0.1, -5.7, 1));
      if (!swarm) skin.piece('leg.l.1', limb(thought.deep, 1.1, [-0.9, -2.6], [-0.9, -0.4]));
      skin.piece('leg.r.1', limb(thought.body, 1.1, [0.9, -2.6], [0.9, -0.4]));
      // The same traced creature, narrower and lifted off the ground.
      skin.piece('spine', traced('swarm', 'body', 11.4 * long, 0.2, 0.9, undefined, 0.86));
      const face = [traced('swarm', 'brow', 11.4 * long, 0.2, 0.9, undefined, 0.86), traced('swarm', 'rime', 11.4 * long, 0.2, 0.9, undefined, 0.86)];
      if (rank === MonsterRank.Brute) face.push(crest(-0.4, -9.8 * long, 2.3));
      skin.piece('head', ...face);
      if (!swarm) {
        skin.piece('arm.r.1', limb(thought.deep, 1.1, [1.9, -5.8], [1.9, -3.8]));
        skin.piece('arm.r.2', limb(thought.deep, 1.1, [1.9, -3.8], [1.9, -1.6]));
      }
      return { skin, attack: humanoidClips.claw };
    },
  };
  return kind;
}
