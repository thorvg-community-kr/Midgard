// The four-legged hunter: low and long-backed, the cleft brow on its head and a pale jaw under it.
import { MonsterRank } from '../../engine/src/combat-events';
import { PoseBank } from './rig-pose-bank';
import { quadrupedClips, quadrupedFigure } from './quadruped-rig';
import { RigSkin } from './rig-skin';
import { monsterTrait, type MonsterKind } from './monster-look';
import { crest, limb, thought, traced } from './thought-parts';
import type { Rgb } from './paint';

const leg = (color: Rgb, x: number, bend: number) => limb(color, 1.9, [x, -5.6], [x + bend, -2.8], [x, -0.75], [x + 1.1, -0.75]);
let kind: MonsterKind | undefined;
export function wargKind(): MonsterKind {
  if (kind) return kind;
  const figure = quadrupedFigure();
  kind = {
    bank: new PoseBank(figure),
    top: 14,
    shadow: [9.5, 3.2],
    idle: quadrupedClips.idle,
    walk: quadrupedClips.run,
    fall: quadrupedClips.fall,
    pace: 13,
    dress(id, rank) {
      const skin = new RigSkin(figure.skeleton),
        // A pack reads by its backs and brows: a swarm drops the far legs and the rime.
        swarm = rank === MonsterRank.Swarmer,
        tall = 11.6 + monsterTrait(id, 1) * 0.8;
      if (!swarm) {
        skin.piece('leg.hl.1', leg(thought.deep, -5.6, -1));
        skin.piece('leg.fl.1', leg(thought.deep, 1.8, 0.2));
      }
      // The traced mass in three overlapping lengths, so the back can bend at the shoulder and the neck.
      const rump = [traced('hunter', 'rear', tall)];
      if (!swarm) rump.push(traced('hunter', 'rimeRear', tall));
      skin.piece('hips', ...rump);
      skin.piece('leg.hr.1', leg(thought.body, -4.6, -1));
      const fore = [traced('hunter', 'front', tall)];
      if (!swarm) fore.push(traced('hunter', 'rimeFront', tall));
      skin.piece('chest', ...fore);
      skin.piece('leg.fr.1', leg(thought.body, 2.8, 0.2));
      const face = [traced('hunter', 'head', tall), traced('hunter', 'brow', tall), traced('hunter', 'cleft', tall)];
      if (rank === MonsterRank.Brute) face.push(crest(7.4, -tall * 0.94, 2.6));
      skin.piece('head', ...face);
      return { skin, attack: quadrupedClips.bite };
    },
  };
  return kind;
}
