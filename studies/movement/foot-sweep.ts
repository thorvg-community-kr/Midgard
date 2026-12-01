// How far a monster's planted foot sweeps back in the art over its gait, against how far the ground goes by in that
// time by its `pace` (frames a tile), at the size the art is drawn beside residents: 1 is a foot that stays put, less
// is a foot that glides. Shrunk among tree children (`monsterSize`) the sweep shrinks with the figure. Not a test.
//   studies/movement/run.sh foot-sweep
import { wargKind } from '../../packages/native-renderer/src/monster-warg';
import { goblinKind } from '../../packages/native-renderer/src/monster-goblin';
import { impKind } from '../../packages/native-renderer/src/monster-imp';
import { draugrKind } from '../../packages/native-renderer/src/monster-draugr';
import { jotunnKind } from '../../packages/native-renderer/src/monster-jotunn';
import { tileHalfWidth } from '../../packages/engine/src/geometry';

// A tile walked across the screen, in world pixels at zoom 1.
const tilePx = tileHalfWidth * Math.SQRT2;
for (const [name, kind] of [['hound', wargKind()], ['creeper', goblinKind()], ['flitter', impKind()], ['dead', draugrKind()], ['giant', jotunnKind()]] as const) {
  const clip = kind.walk,
    skeleton = (kind.bank as unknown as { figure: { skeleton: { names: string[]; restX: Float32Array; restY: Float32Array } } }).figure.skeleton,
    feet = skeleton.names.map((n, i) => [n, i] as const).filter(([n]) => n.includes('foot'));
  let sweep = 0;
  for (const [, bone] of feet) {
    const track = Array.from({ length: clip.frames }, (_, f) => {
      const m = kind.bank.pose(clip, f)[bone], x = skeleton.restX[bone], y = skeleton.restY[bone];
      return { x: m[0] * x + m[1] * y + m[2], y: m[3] * x + m[4] * y + m[5] };
    });
    // Planted: near its lowest; the sweep is how far back it goes while planted.
    const low = Math.max(...track.map((p) => p.y));
    for (let f = 1; f < track.length; ++f) if (track[f].y > low - 0.6 && track[f - 1].y > low - 0.6) sweep += Math.max(0, track[f - 1].x - track[f].x);
  }
  const perFrame = feet.length ? sweep / feet.length / clip.frames : 0, ground = tilePx / kind.pace;
  console.log(`${name.padEnd(8)} frames ${clip.frames} pace ${kind.pace}: foot sweeps ${perFrame.toFixed(2)} px a frame, ground ${ground.toFixed(2)}: ratio ${(perFrame / ground).toFixed(2)}`);
}
