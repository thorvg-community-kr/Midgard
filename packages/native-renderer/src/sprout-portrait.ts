import { contour, ellipse, mapped, type Cubic, type DrawingPart, type Knot, type MapPoint } from './sprout-curves';
// The lower edge of the cap of hair describes the hairline, temple and locks in one
// return stroke. The face does not depend on a hole cut in the hair.
const shape = (...k: Knot[]) => contour(k);
const face = shape([-14, -36], [4, -45], [27, -39], [37, -29], [36, -16], [37, -6, .67], [35, -3, .45], [34, 5], [23, 12], [9, 13], [-6, 8], [-13, 0], [-17, -15]);
const ear = ellipse(-1, -10, 6.6, 8.1);
const eye = ellipse(30, -14, 2.05 * 1.15, 4.1 * 1.15);
const locks = shape([-35, -14, .12], [-23, -20], [-29, -29, .15], [-21, -40], [-3, -47], [18, -45], [35, -33], [20, -21], [4, -18], [-1, -5], [-15, 4], [-31, -2, .10], [-23, -7]);
const sweep = shape([-30, -31, .10], [-20, -33], [-10, -46], [3, -53], [18, -54], [35, -48], [42, -54, .06], [46, -46], [43, -37], [35, -32], [23, -35], [12, -27], [1, -23], [-8, -16], [-16, -20], [-26, -22]);
const beard = shape([0, -14, .20], [6, -8], [13, -3], [24, -4], [32, -2], [37, 1], [36, 10], [29, 17], [17, 18], [8, 14], [2, 8], [-1, 0]);
// The sixteen perimeter knots run from the left temple up over the crown and return
// along the fringe. Short crop, parted hair and tied hair use the same pen order.
const crop = shape([-29, -25], [-33, -32], [-24, -40], [-17, -48], [-4, -50], [7, -53], [19, -50], [25, -51], [34, -43], [38, -36], [36, -28], [28, -26], [24, -31], [17, -23], [6, -21], [-8, -10]);
const part = shape([-30, -24], [-29, -36], [-21, -46], [-8, -52], [7, -52], [22, -49], [32, -43], [38, -38], [40, -31], [37, -22], [34, -26], [29, -38, .18], [24, -31], [14, -23], [2, -16], [-13, -9]);
const knotHair = shape([-31, -24], [-28, -36], [-19, -45], [-8, -51], [4, -53], [19, -50], [28, -46], [36, -42], [40, -38], [39, -29], [36, -21], [32, -30], [28, -35, .15], [19, -25], [4, -16], [-14, -8]);
const widow = shape([-28, -23], [-26, -35], [-17, -46], [-3, -50], [12, -50], [25, -48], [35, -44], [41, -39], [43, -33], [40, -25], [35, -28], [30, -35, .12], [26, -27], [19, -20], [6, -17], [-12, -9]);
const rearCrop = shape([-30, -26], [-25, -35], [-11, -40], [15, -38], [29, -29], [16, -21], [3, -17], [-1, -7], [-3, 1], [-13, 5], [-21, 1], [-29, 0], [-32, -9]);
const rearBun = shape([-23, -27], [-36, -28], [-45, -22], [-47, -12], [-43, -6], [-47, 1], [-44, 13], [-34, 20], [-23, 18], [-15, 10], [-9, -4], [-3, -14], [-6, -24]);
const pony = shape([-20, -34], [-35, -38], [-45, -30], [-43, -17], [-51, -6], [-51, 8], [-42, 15], [-46, 25, .16], [-32, 22], [-24, 13], [-21, 0], [-13, -9], [-8, -24]);
const braid = shape([-17, -30], [-34, -29], [-43, -18], [-41, -7], [-48, 4], [-46, 13], [-52, 25], [-50, 32], [-53, 43], [-44, 48], [-33, 37], [-25, 13], [-6, -15]);
const longBeard = shape([-2, -14, .18], [5, -8], [13, -4], [23, -5], [33, -4], [39, 1], [40, 10], [34, 19], [24, 22], [13, 18], [3, 8], [-2, 0]);
const moustache = shape([7, -3], [12, -8], [22, -7], [28, -8], [34, -6], [38, -1], [37, 4], [32, 5], [25, 2], [18, 4], [10, 6], [5, 3]);
const napeGrey = shape([-34, -23, .15], [-24, -21], [-20, -29], [-8, -32], [4, -26], [9, -17], [5, -7], [-2, -2], [-8, 4], [-19, 6], [-29, 2, .15], [-22, -4], [-32, -7, .18]);
const hoodBack = shape([-36, -31, .2], [-22, -46], [-4, -54], [14, -55], [31, -49], [42, -37], [45, -20], [42, -3], [32, 8], [15, 16], [-5, 14], [-27, 6], [-40, -2, .18]);
const hoodRim = shape([-36, -31, .15], [-22, -46], [-4, -54], [14, -55], [31, -49], [42, -37], [45, -20], [42, -4], [34, 5], [39, -9], [36, -28], [31, -37, .16], [19, -30], [5, -17], [-8, -2], [-34, -10]);
const scarf = shape([-40, -26, .14], [-29, -40], [-13, -49], [2, -52], [15, -50], [27, -46], [34, -40], [38, -34], [38, -28], [34, -27], [29, -36, .15], [15, -32], [3, -22], [-7, -14], [-15, -5], [-25, -21]);
const bonnet = shape([-32, -25], [-29, -37], [-18, -48], [-4, -53], [8, -53], [19, -50], [28, -46], [34, -39], [39, -30], [41, -23], [30, -24], [15, -21], [3, -17], [-10, -13], [-24, -11], [-33, -14]);
const softCap = shape([-33, -22], [-36, -33], [-31, -43], [-19, -49], [-7, -49], [6, -46], [21, -45], [29, -40], [34, -33], [38, -23], [28, -22], [14, -20], [0, -16], [-12, -12], [-25, -10], [-33, -13]);
const brim = shape([-33, -17], [-21, -21], [1, -25], [26, -30], [39, -30], [41, -23], [23, -21], [3, -17], [-15, -12], [-30, -10], [-34, -11]);
const hairCaps = [sweep, crop, part, widow, knotHair, sweep, knotHair, sweep, hoodRim, scarf, crop, part];
const hairBack = [locks, rearCrop, rearBun, rearCrop, pony, locks, pony, locks, hoodBack, pony, napeGrey, braid];
export function portrait(parts: DrawingPart[], f: MapPoint, person: number, head?: string | null): void {
  const put = (name: string, ink: string, path: Cubic) => parts.push({ name, ink, path: mapped(path, f) });
  const hood = person === 8, kerchief = person === 9, bald = person === 10, swept = person === 0 || person === 5 || person === 7;
  put('nape', hood && !head ? 'cloth.shade' : kerchief ? 'folkBoot.shade' : 'hair.shade', head && (hood || kerchief) ? rearCrop : hairBack[person]);
  if (!head && [2, 4, 6, 11].includes(person)) {
    const plait = person === 11, height = plait ? 28 : 10;
    put('hair-tie', person === 6 ? 'folkWood' : 'hair', shape([-36, -24], [-30, -27], [-23, -23], [-22, -15], [-28, -10], [-33, -15]));
    put('back-lock', 'hair', shape([-39, -6], [-33, -10], [-27, -5], [-28, 4], [-35, height], [-42, height + 3], [-42, height - 4], [-38, 2]));
  }
  put('face', 'skin', face);
  if (head) {
    put('headgear', 'cap', head === 'cap' ? softCap : bonnet);
    put('headgear-band', 'cap.shade', brim);
  }
  else if (hood || kerchief) {
    put('headgear', hood ? 'cloth' : 'folkOat', hairCaps[person]);
    put('temple', hood ? 'cloth.shade' : 'folkOat.shade', shape([-32, -12], [-23, -9], [-11, -4], [0, 3], [9, 8], [3, 11], [-13, 6], [-26, -1]));
  }
  else if (bald) {
    put('crown', 'skin', shape([-28, -27], [-22, -41], [-9, -49], [9, -51], [25, -43], [34, -29], [36, -19], [15, -18], [-6, -9], [-22, -13]));
    put('temple', 'hair', shape([-34, -24, .12], [-25, -21], [-16, -29], [-6, -30], [5, -25], [11, -21], [4, -13], [-10, -9], [-24, -13]));
  }
  else {
    put('hair', 'hair.shade', hairCaps[person]);
  }
  if (!head) {
    if (person === 2 || person === 4 || person === 11)
      put('fringe-turn', 'hair.shade', shape([22, -43, .14], [28, -45], [34, -41], [37, -35], [37, -29, .12], [32, -37], [28, -39], [24, -35, .15]));
    if (person === 1)
      put('curl', 'hair', shape([-24, -36], [-18, -41], [-10, -41], [-8, -36], [-13, -31], [-21, -30]));
    if (hood)
      put('hood-facing', 'folkWood', shape([27, -37, .18], [32, -38], [34, -32], [30, -28], [17, -17], [13, -6], [7, -10], [9, -18]));

  }
  if (!hood && !kerchief)
    put('ear', 'skin', ear);
  put('eye', 'ink', eye);
  if (swept) {
    put('beard', 'hair.shade', person === 0 ? beard : longBeard);
  }
  else if (bald)
    put('moustache', 'hair', moustache);
}
