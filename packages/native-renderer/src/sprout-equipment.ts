import { add, contour, ellipse, frame, mag, mapped, mul, normal, norm, offset, point, polar, sub, type Cubic, type Knot, type Point } from './sprout-curves';
type Put = (name: string, ink: string, path: Cubic) => void;
const curve = (...k: Knot[]) => contour(k);
const axeHead = curve([-7, -17, .22], [5, -18, .14], [7, -7], [11, 4], [19, 17, .10], [8, 22], [-10, 23, .14], [-9, 15], [-5, 2], [-9, -6]);
const hammer = curve([-11, -21, .23], [10, -21, .17], [11, -10], [11, 17, .16], [3, 20, .2], [-11, 19, .23], [-12, 6]);
const maul = curve([-19, -25, .27], [9, -25, .22], [19, -19, .22], [20, 15], [15, 25, .25], [-12, 24], [-20, 18, .21], [-21, 1]);
const pick = curve([-20, -45, .05], [-6, -31], [4, -13], [8, 2], [6, 18], [-4, 34], [-13, 44, .04], [-6, 23], [-6, 5], [-11, -5], [-5, -11], [-9, -28]);
const club = curve([-18, -4], [-13, -8], [-5, -13], [4, -13], [12, -7], [13, 2], [8, 12], [0, 14], [-10, 9], [-18, 5]);
const shovel = curve([-8, -3], [0, -4], [4, -10], [15, -11], [22, 0, .25], [15, 11], [4, 10], [0, 4], [-8, 3]);
const staffCollar = curve([-8, -5], [2, -6], [9, -8], [11, 0], [9, 8], [2, 6], [-8, 5]);
const staffCrown = curve([-1, -6], [5, -9], [12, -7], [16, 0], [12, 7], [5, 9], [-1, 6]);
const shapes: Record<string, Cubic> = { axe: axeHead, hammer, maul, pick, shovel };
export function equipment(put: Put, item: string, grip: Point, bearing: number, length: number, second: number): void {
  const at = frame(grip, polar(bearing)), l = length;
  const head = frame(at(l, 0), polar(bearing));
  const here = (n: string, ink: string, path: Cubic) => put(n, ink, mapped(path, at));
  if (item === 'sword') {
    here('haft', 'folkLeather', curve([-24, -3], [-1, -4, .2], [13, -4], [13, 4], [-1, 4, .2], [-24, 3]));
    here('guard', 'folkLeather', curve([7, -10], [12, -11], [15, -8], [15, 8], [12, 12], [8, 10]));
    here('blade', 'work', curve([14, -5, .2], [l - 11, -5, .14], [l, 0, .05], [l - 13, 6, .13], [15, 5, .16]));
    return;
  }
  const spear = item === 'spear', width = spear ? 3.6 : item === 'maul' ? 5 : 4;
  const heel = Math.min(spear ? -46 : -20, second - 12);
  here('haft', 'folkLeather', curve([heel, -width], [l, -width, .18], [l, width, .18], [heel, width]));
  if (spear) {
    put('tool-head', 'work', mapped(curve([-33, -4, .14], [-29, -9, .24], [-13, -7], [8, 0, .045], [-12, 7], [-28, 10, .18], [-33, 4, .12]), head));
  }
  else if (item === 'staff') {
    put('staff-collar', 'work', mapped(staffCollar, head));
    put('tool-head', 'crystal', mapped(staffCrown, head));
  }
  else if (item === 'club') {
    put('tool-head', 'folkWood.shade', mapped(club, head));
  }
  else if (shapes[item]) {
    put('tool-head', 'work', mapped(shapes[item], head));
  }
}
function cord(a: Point, b: Point, r: number): Cubic {
  const n = mul(normal(norm(sub(b, a))), r);
  return contour([add(a, n), add(b, n), sub(b, n), sub(a, n)].map(p => [p[0], p[1], .05]));
}
export function bow(put: Put, handle: Point, nock: Point, top: Point, arrow: boolean): Point {
  const u = norm(sub(handle, nock)), x = u[0] > .25 ? u : point(1, 0), y = normal(x);
  const span = Math.max(46, Math.min(74, mag(sub(top, handle))));
  const at = frame(handle, x, y), near = at(-27, -span), far = at(-27, span);
  const string = arrow ? nock : at(-27, 0);
  put('bow-string-upper', 'folkSlate.shade', cord(near, string, 1.2));
  put('bow-string-lower', 'folkSlate.shade', cord(string, far, 1.2));
  put('bow-stave', 'folkWood', mapped(curve([-27, -span], [-14, -span + 15], [-2, -span * .49], [4, -8], [4, 8], [-3, span * .53], [-15, span - 12], [-27, span], [-29, span - 3], [-21, span - 17], [-10, span * .43], [-6, 6], [-6, -6], [-11, -span * .46], [-20, -span + 16], [-29, -span + 4]), at));
  if (arrow) {
    const tip = offset(handle, x, 32);
    put('arrow', 'folkWood', cord(nock, tip, 2));
    put('arrowhead', 'work', mapped(curve([-6, -4, .12], [10, 0, .04], [-6, 4, .12]), frame(tip, x)));
  }
  return string;
}
export function shield(put: Put, hand: Point, bearing: number): void {
  const at = frame(hand, polar(bearing));
  put('shield-rim', 'cap.shade', mapped(ellipse(4, 0, 30, 47), at));
  put('shield-face', 'shield', mapped(ellipse(7, -1, 27, 45), at));
}
export function pack(put: Put, neck: Point, logs: boolean, quiver: boolean): void {
  const at = quiver ? frame(add(neck, point(-35, 15)), polar(-.42)) : frame(add(neck, point(-19, 10)), polar(.31));
  const putAt = (n: string, ink: string, c: Cubic) => put(n, ink, mapped(c, at));
  if (quiver) {
    for (let i = 0; i < 3; i++) {
      const x = -14 + i * 6;
      putAt('fletching-' + i, 'folkOat', curve([x - 2, -31 - i * 4, .16], [x + 2, -27 - i * 4, .15], [x + 5, -15], [x + 4, -4], [x, -6, .12], [x - 4, -17, .16]));
    }
    putAt('quiver', 'folkWood.shade', curve([-21, -7, .18], [-2, -11, .18], [4, 27], [0, 31], [-11, 27]));
    return;
  }
  if (logs) {
    for (let i = 0; i < 2; i++) {
      const y = i * 22 - 15;
      putAt('log-' + i, 'folkWood.shade', curve([-39, y - 10], [-13, y - 10], [-8, y - 3], [-13, y + 12], [-38, y + 12], [-42, y + 6]));
      putAt('end-grain-' + i, 'folkWood', ellipse(-39, y + 1, 8, 11));
    }
  }
  else {
    putAt('basket', 'folkWood.shade', curve([-40, -12, .22], [-6, -12, .2], [-8, 23], [-15, 35], [-33, 31], [-40, 21]));
    for (let i = 0; i < 3; i++) {
      const y = -8 + i * 11, x = -38 + i;
      putAt('basket-weave-' + i, 'folkWood', curve([x, y, .20], [-8, y + 1, .2], [-9, y + 5, .2], [x + 1, y + 4, .2]));
    }
  }
}
