// The dead warrior of rime and bone: upright, the cleft brow worn like a helm, one fused rib bib and a broken blade.
import { MonsterRank } from '../../engine/src/combat-events';
import { humanoidClips, humanoidFigure } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { RigSkin } from './rig-skin';
import { monsterBuild, monsterTrait, type MonsterKind } from './monster-look';
import { crest, limb, thought, traced } from './thought-parts';

let kind: MonsterKind | undefined;
export function draugrKind(): MonsterKind {
  if (kind) return kind;
  const figure = humanoidFigure({
    hip: 5.2,
    chest: 8,
    neck: 10.6,
    shoulder: 2.6,
    shoulderDrop: 0.8,
    upperArm: 2.8,
    forearm: 3,
    stance: 1.2,
    knee: 3,
    ankle: 0.8,
  });
  kind = {
    bank: new PoseBank(figure),
    top: 17,
    shadow: [4.6, 1.9],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    run: humanoidClips.run,
    fall: humanoidClips.fall,
    pace: 21,
    dress(id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A swarm is the bare dead: no bib, no blade.
        swarm = rank === MonsterRank.Swarmer,
        armed = !swarm && rank !== MonsterRank.Spitter,
        pick = monsterTrait(id, 2),
        // The traced blade is as long as the sheet draws it against a creature of this height; a brute's is longer.
        long = rank === MonsterRank.Brute ? 21 : rank === MonsterRank.Stalker ? 20 : 17 + monsterBuild(id, 5) * 2;
      if (!swarm) skin.piece('arm.l.1', limb(thought.deep, 1.9, [-2.6, -9.6], [-2.7, -4.4]));
      skin.piece('leg.l.1', limb(thought.deep, 2.1, [-1.3, -4.6], [-1.3, -0.9], [0.5, -0.9]));
      skin.piece('leg.r.1', limb(thought.body, 2.1, [1.3, -4.6], [1.3, -0.9], [3.1, -0.9]));
      // Head and torso are one traced mass; the rib bib lies on it, fused.
      const torso = [traced('warrior', 'body', 17, 0.2)];
      if (!swarm) torso.push(traced('warrior', 'bib', 17, 0.2), traced('warrior', 'ribs', 17, 0.2));
      skin.piece('spine', ...torso);
      const face = [traced('warrior', 'brow', 17, 0.2), traced('warrior', 'rime', 17, 0.2)];
      if (rank === MonsterRank.Brute) face.push(crest(-0.8, -16.2, 2.8));
      skin.piece('head', ...face);
      skin.piece('arm.r.1', limb(thought.body, 1.9, [2.6, -9.6], [2.6, -7]));
      if (armed) skin.piece('hand.r', traced('warrior', 'blade', long, 2.6, -4));
      if (!swarm) skin.piece('arm.r.2', limb(thought.body, 1.9, [2.6, -7], [2.6, -4]));
      return {
        skin,
        attack: !armed
          ? humanoidClips.claw
          : rank === MonsterRank.Stalker || (rank !== MonsterRank.Brute && pick >= 0.7)
            ? humanoidClips.thrust
            : rank === MonsterRank.Brute || pick < 0.3
              ? humanoidClips.chop
              : humanoidClips.slash,
      };
    },
  };
  return kind;
}
