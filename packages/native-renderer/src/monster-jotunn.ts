// The giant of the family, built to the sheet: long upright legs and immense shoulders under a mantle of rime,
// the cleft brow sunk between them. Torso, brow and mantle are the trace; arms and legs ride the skeleton.
import { MonsterRank } from '../../engine/src/combat-events';
import type { PaintNode, Rgb, ShapeNode } from './paint';
import { humanoidClips, humanoidFigure, hunch } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { capsules, RigSkin } from './rig-skin';
import { monsterTrait, type MonsterKind } from './monster-look';
import { boughClub, boughClubAngle, crest, lump, thought, traced } from './thought-parts';
import { rimeGiantWrap } from './foe-giant-wrap';

const degrees = Math.PI / 180;
let kind: MonsterKind | undefined;
export function jotunnKind(): MonsterKind {
  return kind ??= makeJotunn();
}

interface JotunnAppearance {
  head(): ShapeNode[];
  hand(side: 'l' | 'r', x: number, y: number, tone: Rgb): ShapeNode;
  sword(x: number, y: number): { paint: PaintNode; animate?: (frame: number) => void };
}

/** A left-handed outfit on the rime giant's body and motion. */
export function jotunnWithParts(appearance: JotunnAppearance): MonsterKind {
  return makeJotunn(appearance);
}

function makeJotunn(appearance?: JotunnAppearance): MonsterKind {
  const figure = humanoidFigure({
      hip: 15.8,
      chest: 25,
      neck: 34,
      shoulder: 8.6,
      shoulderDrop: 1.2,
      upperArm: 10.2,
      forearm: 10.2,
      stance: 3.4,
      knee: 8,
      ankle: 1.8,
    }),
    head = figure.skeleton.bone('head');
  // Its own weight bows it a little.
  const bank = new PoseBank(figure, (pose, clip, frame) => {
    if (appearance) for (const [left, right] of [['arm.l.1', 'arm.r.1'], ['arm.l.2', 'arm.r.2'], ['hand.l', 'hand.r']]) {
      const l = figure.skeleton.bone(left), r = figure.skeleton.bone(right);
      [pose.angle[l], pose.angle[r]] = [pose.angle[r], pose.angle[l]];
      [pose.stretch[l], pose.stretch[r]] = [pose.stretch[r], pose.stretch[l]];
    }
    if (appearance) {
      // Bring the sword hand beyond the far edge of the chest while leaving the club's angle in place.
      const carrying = clip === humanoidClips.idle || clip === humanoidClips.walk,
        blend = carrying ? 1 : clip === humanoidClips.chop ? Math.max(0, 1 - Math.min(frame, clip.frames - frame) / 5) : 0;
      if (blend > 0) {
        const { skeleton } = figure,
          arm = skeleton.bone('arm.l.1'), elbow = skeleton.bone('arm.l.2'), hand = skeleton.bone('hand.l'),
          turn = carrying ? pose.angle[arm] + pose.angle[elbow] + pose.angle[hand]
            : -58 * degrees - boughClubAngle - pose.angle[skeleton.bone('spine')] - pose.angle[skeleton.bone('chest')],
          shoulderCarry = -54 * degrees + (carrying ? pose.angle[arm] * 0.12 : 0), elbowCarry = -4 * degrees,
          weight = blend * blend * (3 - 2 * blend);
        pose.angle[arm] += (shoulderCarry - pose.angle[arm]) * weight;
        pose.angle[elbow] += (elbowCarry - pose.angle[elbow]) * weight;
        pose.angle[hand] += (turn - shoulderCarry - elbowCarry - pose.angle[hand]) * weight;
      }
    }
    hunch(figure, pose, 2 * degrees, 3 * degrees);
    pose.angle[head] += 3 * degrees;
  });
  return {
    bank,
    top: 41,
    shadow: [13, 5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 11,
    dress(id, rank) {
      const skin = new RigSkin(figure.skeleton),
        armed = !!appearance || rank === MonsterRank.Brute || rank === MonsterRank.Guardian || monsterTrait(id, 2) < 0.3,
        arm = (x: number, color: Rgb) => {
          skin.piece(x < 0 ? 'arm.l.1' : 'arm.r.1', capsules(6.8, color, [x, -31, x, -23]));
          const forearm = capsules(6.4, color, [x, -22.6, x, -14]);
          return appearance ? forearm : forearm.appendCircle(x, -12.8, 1.4, 1.4).fill(...color);
        },
        leg = (side: 'l' | 'r', x: number, color: Rgb) => {
          skin.piece(`leg.${side}.1`, capsules(6.6, color, [x, -15.8, x, -8.6]));
          skin.piece(
            `leg.${side}.2`,
            lump(color, [[x - 3, -8.4], [x + 3, -8.4], [x + 4.6, -1.4], [x + 3.8, 0, 1], [x - 2.8, 0, 1]]),
          );
        };
      skin.piece('arm.l.2', arm(-8.6, thought.deep));
      const sword = appearance?.sword(-8.6, -12.6);
      if (appearance && sword) {
        skin.piece('hand.l', sword.paint);
        skin.piece('hand.l', appearance.hand('l', -8.6, -12.6, thought.deep));
      }
      leg('l', -3.4, thought.deep);
      leg('r', 3.4, thought.body);
      skin.piece('spine', traced('giant', 'body', 41));
      if (appearance) skin.piece('hips', rimeGiantWrap());
      skin.piece('chest', traced('giant', 'mantle', 41));
      const face = appearance?.head() ?? [traced('giant', 'brow', 41), traced('giant', 'cleft', 41)];
      if (rank === MonsterRank.Brute) face.push(crest(-1.5, -38.6, 4.4));
      skin.piece('head', ...face);
      const forearm = arm(8.6, thought.body);
      const weapon = armed && !appearance ? skin.piece('hand.r', ...boughClub(8.6, -12.6, 17, 6)) : undefined;
      skin.piece('arm.r.2', forearm);
      if (appearance) skin.piece('hand.r', appearance.hand('r', 8.6, -12.6, thought.body));
      return { skin, attack: armed ? humanoidClips.chop : humanoidClips.slam, weapon, animate: sword?.animate };
    },
  };
}
