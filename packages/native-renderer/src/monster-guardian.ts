// The fragment of Ymir keeps a broad, bowed head above its knuckle-walking arms.
import { giantHeadPaints, paintedForm, rimeGiant } from './foe-giant-art';
import { humanoidClips, humanoidFigure, hunch } from './humanoid-rig';
import { pen } from './outline-form';
import { PoseBank } from './rig-pose-bank';
import { capsules, RigSkin } from './rig-skin';
import type { MonsterKind } from './monster-look';
import { limb, thought } from './thought-parts';

const body = [pen(-13, -10)
  .cubic(-13, -18, -4, -21, 2, -20)
  .cubic(12, -19, 14, -14, 13, -8)
  .cubic(11, -4, 7, -3, 1, -3)
  .cubic(-5, -3, -12, -4, -13, -10).close()];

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
        arm = (side: 'l' | 'r', x: number, color: typeof thought.body) => {
          skin.piece(`arm.${side}.1`, limb(color, 5.2, [x, -11.9], [x, -7]));
          skin.piece(`arm.${side}.2`, capsules(5, color, [x, -6.9, x, -2.6]).appendCircle(x, -2, 2, 2).fill(...color));
        };
      // It walks on its knuckles: two heavy arms under the head, and no legs to see.
      arm('l', -6.4, thought.deep);
      arm('r', 6.4, thought.body);
      skin.piece(
        'chest',
        paintedForm(thought.body, body),
        ...giantHeadPaints(rimeGiant, 1.5, whole ? -20 : -18.8, whole ? .37 : .33, whole ? .37 : .30),
      );
      return { skin, attack: humanoidClips.slam };
    },
  };
  return kind;
}
