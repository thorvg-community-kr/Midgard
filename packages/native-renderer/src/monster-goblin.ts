// The small swarm creature of the ruins: the traced lump under the cleft brow, on two skeleton legs.
import { MonsterRank } from '../../engine/src/combat-events';
import { humanoidClips, humanoidFigure, hunch } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import { monsterBuild, monsterTrait, type MonsterKind } from './monster-look';
import { crest, limb, rimeBlade, thought, traced } from './thought-parts';

const degrees = Math.PI / 180;
let kind: MonsterKind | undefined;
export function goblinKind(): MonsterKind {
  if (kind) return kind;
  const figure = humanoidFigure({
      hip: 3.4,
      chest: 5.6,
      neck: 7.6,
      shoulder: 2.5,
      shoulderDrop: 0.7,
      upperArm: 2.2,
      forearm: 2.4,
      stance: 1.3,
      knee: 1.8,
      ankle: 0.6,
    }),
    head = figure.skeleton.bone('head');
  // It never stands straight: the back rounds forward and the brow leads.
  const bank = new PoseBank(figure, (pose) => {
    hunch(figure, pose, 5 * degrees, 6 * degrees);
    pose.angle[head] += 3 * degrees;
  });
  kind = {
    bank,
    top: 13.5,
    shadow: [5.4, 2.2],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    run: humanoidClips.run,
    fall: humanoidClips.fall,
    pace: 26,
    dress(id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A swarm is the bare creature: lump, legs and brow.
        swarm = rank === MonsterRank.Swarmer,
        armed = !swarm && rank !== MonsterRank.Spitter,
        tall = 12.6 + monsterBuild(id, 1) * 1.4;
      skin.piece('leg.l.1', limb(thought.deep, 2, [-1.3, -3.6], [-1.3, -0.9], [0.3, -0.9]));
      skin.piece('leg.r.1', limb(thought.body, 2, [1.3, -3.6], [1.3, -0.9], [2.9, -0.9]));
      skin.piece('spine', traced('swarm', 'body', tall, 0.4));
      const face = [traced('swarm', 'brow', tall, 0.4), traced('swarm', 'rime', tall, 0.4)];
      if (rank === MonsterRank.Brute) face.push(crest(-0.6, -tall * 0.93, 2.6));
      skin.piece('head', ...face);
      if (armed) {
        skin.piece('arm.r.1', limb(thought.body, 1.7, [2.5, -6.2], [2.5, -4.6]));
        skin.piece('hand.r', rimeBlade(2.5, -2.3, rank === MonsterRank.Brute ? 6.4 : 5.2, 2.2));
        skin.piece('arm.r.2', limb(thought.body, 1.7, [2.5, -4.6], [2.5, -2.3]));
      }
      return {
        skin,
        attack: !armed ? humanoidClips.claw : monsterTrait(id, 2) < 0.5 || rank === MonsterRank.Brute ? humanoidClips.chop : humanoidClips.slash,
      };
    },
  };
  return kind;
}
