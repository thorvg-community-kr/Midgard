import { palette } from '../../packages/content/src/midgard-palette';
import { surtrSwordPaint } from '../../packages/native-renderer/src/foe-families';
import { jotunnWithParts } from '../../packages/native-renderer/src/monster-jotunn';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { surtrBlade, surtrBladeAngle } from '../../packages/native-renderer/src/surtr-arm';
import { boughClubAngle, lump, type Knot } from '../../packages/native-renderer/src/thought-parts';

const closedHand: readonly Knot[] = [[-2.9, -1.8], [-0.6, -3.2], [1.9, -2.8],
  [3.15, -0.9], [2.95, 1.5], [1.25, 2.8], [-1.45, 2.6], [-2.95, 1.1]];

/** Compare a fire head and hands on the round-three boss's own body, mantle, and gait. */
export function rimeSurtrKind() {
  return jotunnWithParts({
    head: () => [
      lump(palette.ash.shade, [[-7.9, -38.4], [-6.5, -42], [-2.6, -44.5], [1.4, -44.1],
        [4.4, -41.6], [5.9, -37.3], [5.15, -34.4], [6.4, -31.8, 1], [2.0, -32.5],
        [-1.4, -34.6], [-6.7, -35.0], [-9.1, -33.2, 1]]),
      lump(palette.ash.lit, [[1.1, -43.2], [3.8, -41.6], [5.15, -38.6], [4.2, -36.1],
        [2.65, -36.5], [1.55, -38.7], [0.0, -40.7]]),
    ],
    hand: (side, x, y, tone) => lump(tone, closedHand.map(([dx, dy]): Knot =>
      [x + dx * (side === 'l' ? 1 : 0.94), y + dy])),
    sword: (x, y) => {
      const { blade, hilt, animate } = surtrSwordPaint(), angle = boughClubAngle - surtrBladeAngle;
      const c = Math.cos(angle) * 0.64, s = Math.sin(angle) * 0.64, guard = surtrBlade.guard;
      const gx = guard.x - Math.cos(surtrBladeAngle) * 5.6, gy = guard.y - Math.sin(surtrBladeAngle) * 5.6;
      const sword = new SceneNode().transform([c, -s, x - c * gx + s * gy, s, c, y - s * gx - c * gy, 0, 0, 1]);
      for (const part of [...blade, ...hilt]) sword.add(part);
      return { paint: new SceneNode().add(sword), animate };
    },
  });
}
