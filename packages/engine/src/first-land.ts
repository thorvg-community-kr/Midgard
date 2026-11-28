// Relief of the body becoming Midgard, in the projected map plane. The rib tips curl toward the coast.
import { clamp, hash01 } from './numeric';

const ribs = [
  { y: -.25, left: .27, right: .21, bend: .082 },
  { y: -.105, left: .35, right: .26, bend: .115 },
  { y: .047, left: .38, right: .31, bend: .128 },
  { y: .197, left: .32, right: .26, bend: .099 },
] as const;

const smooth = (a: number, b: number, x: number): number => {
  const t = clamp((x - a) / (b - a), 0, 1);
  return t * t * (3 - 2 * t);
};
const band = (distance: number, width: number) => 1 - smooth(width * .3, width, Math.abs(distance));
const spine = (y: number) => -.085 + .065 * Math.sin(4.3 * y + .65);
export const landShift = (seed: number): number => (hash01(seed, 0, 0, 876) - .5) * .042;
/** The two passes open beyond the inhabited basin. Small maps scale down its outer edge. */
export const foundingBasinRadius = (width: number, height: number): number => Math.min(20, Math.min(width, height) * .30);

/** The same folded limestone courses decide the raised ground and where its ribs break the surface. */
export function boneRelief(x: number, y: number, shift: number): number {
  if (y < -.43 || y > .38) return 0;
  const across = x - spine(y) - shift;
  const vertebra = .5 + .5 * Math.cos((y + shift) * 57);
  let rise = band(across, .032 + .009 * vertebra) * smooth(-.43, -.32, y) *
    (1 - smooth(.25, .38, y)) * smooth(.06, .47, vertebra);
  for (const rib of ribs) {
    const u = Math.abs(across) / (across < 0 ? rib.left : rib.right);
    if (u >= 1) continue;
    const arc = rib.y + shift + rib.bend * (2.2 * u - 1.65 * u * u) + (across < 0 ? -.01 : .012) * u;
    const pass = smooth(.015, .095, Math.abs(u - (across < 0 ? .58 : .46)));
    const shoulder = smooth(.045, .19, u) * (1 - smooth(.80, 1, u));
    rise = Math.max(rise, band(y - arc, .027 - .011 * u) * shoulder * pass);
  }
  return rise;
}

/** Two folded ice shelves on the northern brow, and lava seams running west from the southern furnace. */
export function iceShelf(x: number, y: number, shift: number): number {
  if (y > -.24) return 0;
  const edge = -.46 + .055 * Math.sin(10 * (x + shift)) - .15 * x;
  return Math.max(band(y - edge, .046), band(y - edge - .112, .031)) *
    (1 - smooth(.28, .46, Math.abs(x + .065)));
}
export function fireSeam(x: number, y: number, shift: number): number {
  const run = -x + .018;
  if (run < 0 || run > .35 || y < .23 || y > .62) return 0;
  const branch = Math.sin(12 * run + shift * 6);
  const upper = .504 - run * .85 - .041 * branch, lower = .512 - run * .19 + .032 * branch;
  return Math.max(band(y - upper, .023), band(y - lower, .019)) * (1 - smooth(.26, .35, run));
}
