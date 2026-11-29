import { sproutModulePath, sproutModules, type SproutModule } from '../../packages/native-renderer/src/sprout-modular-art';
import { ModularSproutMotion, sproutBones, sproutRelativeMatrix } from '../../packages/native-renderer/src/sprout-modular-motion';
import { newPose } from '../../packages/native-renderer/src/sprout-skeleton';
import { lottieStage, reviewFps, reviewPose, type ReviewClip } from './clips';

const round = (value: number) => Math.round(value * 1000) / 1000;
const fixed = <T>(k: T) => ({ a: 0, k });
type Values = number | number[];
function track(values: Values[]) {
  const keys = values.map(value => typeof value === 'number' ? [round(value)] : value.map(round));
  const equal = (a: number[], b: number[]) => a.every((value, i) => value === b[i]);
  if (keys.every(value => equal(value, keys[0]))) {
    return fixed(typeof values[0] === 'number' ? keys[0][0] : keys[0]);
  }
  return {
    a: 1,
    k: keys.flatMap((s, t) => t > 0 && equal(s, keys[t - 1]) ? [] : [{ t, s, h: 1 }]),
  };
}

function pathShape(path: number[]) {
  const vertices = [[path[0], path[1]]], incoming: number[][] = [], outgoing: number[][] = [];
  for (let at = 2; at < path.length; at += 6) {
    const [x, y] = vertices.at(-1)!;
    const [a, b, c, d, ex, ey] = path.slice(at, at + 6);
    outgoing.push([round(a - x), round(b - y)]);
    incoming[at + 6 === path.length ? 0 : vertices.length] = [round(c - ex), round(d - ey)];
    if (at + 6 !== path.length) vertices.push([ex, ey]);
  }
  return { c: true, i: incoming, o: outgoing, v: vertices };
}

/** Export the shared bones and fitted cloth at each displayed 24 fps frame. */
export function lottieClip(clip: ReviewClip, cape: boolean): string {
  const parts = sproutModules({ person: 0, tree: 0 }, clip.item, 'wood', null, cape);
  const transforms = sproutBones.names.map(() => ({ position: [] as number[][], scale: [] as number[][], angle: [] as number[] }));
  type PathKey = { t: number; s: [ReturnType<typeof pathShape>]; h: 1 };
  const drapes = new Map<SproutModule, PathKey[]>();
  for (const part of parts) if (part.drape) drapes.set(part, []);
  const motion = new ModularSproutMotion(), pose = newPose();
  const { width, height, x, y } = lottieStage;
  for (let f = 0; f < clip.frames; f++) {
    motion.sample(reviewPose(pose, clip, f / clip.frames), clip.item, false);
    for (const [part, keys] of drapes)
      keys.push({ t: f, s: [pathShape(sproutModulePath(part, motion).map(round))], h: 1 });
    transforms.forEach((transform, index) => {
      const matrix = sproutRelativeMatrix(motion.frame, index, sproutBones.parents[index]);
      const ax = sproutBones.restX[index], ay = sproutBones.restY[index], root = sproutBones.parents[index] < 0;
      transform.position.push([
        (root ? x : 0) + matrix[0] * ax + matrix[1] * ay + matrix[2],
        (root ? y : 0) + matrix[3] * ax + matrix[4] * ay + matrix[5], 0,
      ]);
      transform.scale.push([Math.hypot(matrix[0], matrix[3]) * 100, Math.hypot(matrix[1], matrix[4]) * 100, 100]);
      transform.angle.push(Math.atan2(matrix[3], matrix[0]) * 180 / Math.PI);
    });
  }
  const common = { ip: 0, op: clip.frames, st: 0, sr: 1, bm: 0 };
  const joints = transforms.map(({ position, scale, angle }, joint) => ({
    ...common, ty: 3, ind: joint + 1, nm: sproutBones.names[joint],
    parent: sproutBones.parents[joint] >= 0 ? sproutBones.parents[joint] + 1 : undefined,
    ks: {
      a: fixed([sproutBones.restX[joint], sproutBones.restY[joint], 0]),
      p: track(position), s: track(scale), r: track(angle), o: fixed(100),
    },
  }));
  const neutral = { a: fixed([0, 0, 0]), p: fixed([0, 0, 0]), s: fixed([100, 100, 100]), r: fixed(0), o: fixed(100) };
  const layers = parts.map((part, index) => {
    if (typeof part.binding !== 'number' || part.visibility)
      throw new Error(`The review clip needs a Lottie binding for ${part.name}`);
    const keys = drapes.get(part);
    return {
      ...common, ty: 4, ind: joints.length + index + 1, parent: part.binding + 1, nm: part.name, ks: neutral,
      shapes: [
        { ty: 'sh', ks: keys ? { a: 1, k: keys } : fixed(pathShape(part.path)), nm: part.name },
        { ty: 'fl', c: fixed([...part.ink.map(value => value / 255), 1]), o: fixed(100), r: 1 },
      ],
    };
  }).reverse();
  return JSON.stringify({
    v: '5.12.2', nm: `Midgard tree child · ${clip.label}`, fr: reviewFps,
    w: width, h: height, ip: 0, op: clip.frames, assets: [], layers: [...layers, ...joints],
  });
}
