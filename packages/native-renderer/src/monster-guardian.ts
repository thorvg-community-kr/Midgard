// A place's guardian: a fragment of Ymir himself, the profile of the family sheet (brow, nose, the dark mouth and
// the hanging beard, broken off behind) carried low on a dark body that walks on its knuckles.
import { humanoidClips, humanoidFigure, hunch } from './humanoid-rig';
import { PoseBank } from './rig-pose-bank';
import { capsules, RigSkin } from './rig-skin';
import type { MonsterKind } from './monster-look';
import { limb, thought, traced } from './thought-parts';

const degrees = Math.PI / 180;
let kind: MonsterKind | undefined;
export function guardianKind(): MonsterKind {
  if (kind) return kind;
  const figure = humanoidFigure({
    hip: 6,
    chest: 10.5,
    neck: 13.5,
    shoulder: 7.4,
    shoulderDrop: 1.6,
    upperArm: 5,
    forearm: 6,
    stance: 3.4,
    knee: 3,
    ankle: 1,
  });
  const bank = new PoseBank(figure, (pose) => hunch(figure, pose, 3 * degrees, 3 * degrees));
  kind = {
    bank,
    top: 35,
    shadow: [12, 4.6],
    idle: humanoidClips.idle,
    walk: humanoidClips.walk,
    fall: humanoidClips.fall,
    pace: 16,
    dress(_id, _rank, whole = false) {
      const skin = new RigSkin(figure.skeleton),
        // The last place's guardian is the fullest of them.
        tall = whole ? 40 : 35,
        arm = (side: 'l' | 'r', x: number, color: typeof thought.body) => {
          skin.piece(`arm.${side}.1`, limb(color, 5.2, [x, -11.9], [x, -7]));
          skin.piece(`arm.${side}.2`, capsules(5, color, [x, -6.9, x, -2.6]).appendCircle(x, -2, 2, 2).fill(...color));
        };
      // It walks on its knuckles: two heavy arms under the head, and no legs to see.
      arm('l', -6.4, thought.deep);
      arm('r', 6.4, thought.body);
      skin.piece(
        'chest',
        traced('guardian', 'mass', tall),
        traced('guardian', 'face', tall),
        traced('guardian', 'beard', tall),
        traced('guardian', 'rime', tall),
        traced('guardian', 'marks', tall),
      );
      return { skin, attack: humanoidClips.slam };
    },
  };
  return kind;
}
