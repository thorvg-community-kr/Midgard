// The giant of the family, built to the sheet: long upright legs and immense shoulders under a mantle of rime,
// the cleft brow sunk between them. Torso, brow and mantle are the trace; arms and legs ride the skeleton.
import { MonsterRank } from '../../engine/src/combat-events';
import type { Rgb } from './paint';
import { humanoidClips, humanoidFigure, hunch } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { capsules, RigSkin } from './rig-skin';
import { monsterTrait, type MonsterKind } from './monster-look';
import { boughClub, crest, lump, thought, traced } from './thought-parts';

const degrees = Math.PI / 180;
let kind: MonsterKind | undefined;
export function jotunnKind(): MonsterKind {
  if (kind) return kind;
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
  const bank = new PoseBank(figure, (pose) => {
    hunch(figure, pose, 2 * degrees, 3 * degrees);
    pose.angle[head] += 3 * degrees;
  });
  kind = {
    bank,
    top: 41,
    shadow: [13, 5],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 11,
    dress(id, rank) {
      const skin = new RigSkin(figure.skeleton),
        armed = rank === MonsterRank.Brute || rank === MonsterRank.Guardian || monsterTrait(id, 2) < 0.3,
        arm = (x: number, color: Rgb) => {
          skin.piece(x < 0 ? 'arm.l.1' : 'arm.r.1', capsules(6.8, color, [x, -31, x, -23]));
          return capsules(6.4, color, [x, -22.6, x, -14]).appendCircle(x, -12.8, 1.4, 1.4).fill(...color);
        },
        leg = (side: 'l' | 'r', x: number, color: Rgb) => {
          skin.piece(`leg.${side}.1`, capsules(6.6, color, [x, -15.8, x, -8.6]));
          skin.piece(
            `leg.${side}.2`,
            lump(color, [[x - 3, -8.4], [x + 3, -8.4], [x + 4.6, -1.4], [x + 3.8, 0, 1], [x - 2.8, 0, 1]]),
          );
        };
      skin.piece('arm.l.2', arm(-8.6, thought.deep));
      leg('l', -3.4, thought.deep);
      leg('r', 3.4, thought.body);
      skin.piece('spine', traced('giant', 'body', 41));
      skin.piece('chest', traced('giant', 'mantle', 41));
      const face = [traced('giant', 'brow', 41), traced('giant', 'cleft', 41)];
      if (rank === MonsterRank.Brute) face.push(crest(-1.5, -38.6, 4.4));
      skin.piece('head', ...face);
      const forearm = arm(8.6, thought.body);
      const weapon = armed ? skin.piece('hand.r', ...boughClub(8.6, -12.6, 17, 6)) : undefined;
      skin.piece('arm.r.2', forearm);
      return { skin, attack: armed ? humanoidClips.chop : humanoidClips.slam, weapon };
    },
  };
  return kind;
}
