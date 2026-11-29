import { betweenGuides, guideAt, type Guide } from './sprout-drawings';
import { bow, equipment, pack, shield } from './sprout-equipment';
import headFit from './assets/sprout-head-fit.json';
import { portrait } from './sprout-portrait';
import { add, contour, frame, lerp, limit, mag, mapped, norm, normal, offset, point, polar, rad, sub, turn, type Cubic, type Drawing, type DrawingPart, type Knot, type MapPoint, type Point } from './sprout-curves';
export interface Costume {
  person: number;
  item: string | null;
  head?: string | null;
  mail?: boolean;
  shield?: boolean;
  load?: string | null;
}
const curve = (...knots: Knot[]) => contour(knots);
type Put = (name: string, ink: string, path: Cubic) => void;
/** An eight-knot leg wraps from hip through knee to a semicircular end. The end
 * circle rests on the ground mark even when the shin lies sideways in a kneel. */
function leg(put: Put, side: string, hip: Point, contact: Point, lead: number, kneel: number): Point {
  const radius = 8.2;
  const end = add(contact, point(0, -radius));
  const delta = sub(end, hip), length = Math.max(1, mag(delta));
  // Deflect across the hip-to-end line. A lifted shin can approach horizontal;
  // pushing in screen X there would collapse the thigh to the width of its cap.
  const sideBend = point(delta[1] / length, -delta[0] / length);
  const knee = lerp(offset(lerp(hip, end, .48), sideBend, limit(lead, 0, length * .39)),
    point(hip[0] + 5, end[1]), kneel);
  const upper = norm(sub(knee, hip)), lower = norm(sub(end, knee));
  const outside = (p: Point): Point => point(p[1], -p[0]);
  const thigh = outside(upper), shin = outside(lower), bend = norm(add(thigh, shin));
  const k = Math.min(11, length * .21);
  const pts: Knot[] = [offset(hip, thigh, -9), offset(hip, thigh, 9), offset(knee, bend, k),
    offset(end, shin, radius), offset(end, lower, radius), offset(end, shin, -radius),
    offset(knee, bend, -k), offset(lerp(hip, knee, .37), thigh, -9)];
  const path = contour(pts);
  // Both quarter circles use the exact tangent at the join to the shin.
  const h=radius*.55228475, a=pts[3] as Point, tip=pts[4] as Point, b=pts[5] as Point;
  path.splice(20,12,...offset(a,lower,h),...offset(tip,shin,h),...tip,
    ...offset(tip,shin,-h),...offset(b,lower,h),...b);
  put(side + '-leg', side === 'far' ? 'folkLeather.shade' : 'folkLeather', path);
  return end;
}
function sleeve(put: Put, side: string, shoulder: Point, hand: Point, front: boolean) {
  const delta = sub(hand, shoulder), len = mag(delta), d = len > .001 ? norm(delta) : point(0, 1), n = normal(d);
  const local = frame(shoulder, n, d), wrist = Math.max(3, len - 5);
  const bend = Math.min(wrist * .31, limit(30 - len * .23, 6, 21)) * (-.50 * n[0] + .85 * n[1]);
  const sleeve = curve([-12, -4], [-6, -10], [6, -10], [12, -3], [bend + 14, wrist * .47], [11, wrist, .18], [-10, wrist, .18], [bend - 13, wrist * .47]);
  put(side + '-sleeve', front ? 'sleeve' : 'sleeve.shade', mapped(sleeve, local));
  const cuffStart = Math.max(-2, wrist - 11);
  put(side + '-cuff', front ? 'cuff' : 'cuff.shade', mapped(curve([-10, cuffStart, .24], [11, cuffStart + 1, .22], [10, wrist + 1, .2], [-10, wrist, .2]), local));
}
const mitten = curve([-9, -7], [-3, -11], [4, -11], [9, -7], [12, -1], [11, 6], [4, 11], [-4, 10], [-10, 6], [-11, -1]);
const thumb = curve([2, -7], [7, -7], [11, -3], [10, 1], [7, 3], [4, 1], [2, -3]);
function hand(put: Put, side: string, p: Point, far: boolean, grip: boolean) {
  const at = frame(p, point(1, 0));
  put(side + '-mitten', 'skin', mapped(mitten, at));
  if (grip)
    put(side + '-thumb', far ? 'skin' : 'skin.shade', mapped(thumb, at));
}
function gripFor(g: Guide, track: string, item: string | null) {
  const { neck, hip } = g, held = !!item && item !== 'load';
  const role = track.endsWith('-cloth'), two = !!item && ['axe', 'pick', 'maul', 'spear'].includes(item)
    && ((role && item !== 'spear') || ['axe', 'pick', 'maul', 'thrust'].includes(track));
  const bowHeld = item === 'bow', travels = ['walk', 'run', 'carry'].includes(track);
  let near = g.hand, far = g.other, bearing = g.tool, reach = g.reach;
  if (held && !role && !['axe', 'pick', 'maul', 'thrust', 'hammer', 'cut', 'take', 'bow'].includes(track)) {
    const restAngle: Record<string, number> = { axe: 46, hammer: -43, pick: -40, club: -58, sword: -45, spear: -78, maul: -48 };
    const restLength: Record<string, number> = { axe: 39, hammer: 49, pick: 72, club: 55, sword: 80, spear: 110, maul: 77 };
    bearing = rad(restAngle[item!] ?? -47);
    reach = restLength[item!] ?? 60;
  }
  const carryingLong = travels && !!item && ['axe', 'maul', 'pick', 'hammer'].includes(item);
  if (travels && held && !bowHeld) {
    const carried = guideAt(item + '-cloth', 0), sway = limit((neck[0] - hip[0]) * .002, -.04, .07);
    near = add(neck, sub(carried.hand, carried.neck));
    far = add(neck, sub(carried.other, carried.neck));
    bearing = carried.tool + sway;
    reach = carried.reach;
    if (carryingLong)
      far = offset(near, polar(bearing), carried.spread);
  }
  if (two)
    far = offset(near, polar(bearing), g.spread);
  if (bowHeld && !role && track !== 'bow') {
    far = add(neck, point(54, 37));
    near = add(neck, point(15, 43));
  }
  const twoGrips = two || carryingLong;
  return { near, far, bearing, reach, twoGrips };
}
function costumePose(g: Guide, track: string, c: Costume) {
  const coat = ['cut', 'brace', 'maul', 'thrust', 'struck', 'bow'].includes(track);
  const width = coat ? 1.32 : track === 'portrait' ? 1.18 : 1.05;
  const hem = track === 'portrait' ? 7 : coat ? 9 : track === 'kneel' ? 4 : 0;
  const drop = track === 'portrait' ? 0 : track === 'walk' || track === 'run' ? 8 : 5;
  const legRoom = Math.max(g.back[1], g.front[1]) + drop - g.hip[1];
  const skirt = track === 'run' ? 26 + .12 * (legRoom - 50) : limit(legRoom * .47, 19, 37);
  const planted = ['brace', 'struck', 'cut', 'thrust', 'sword-cloth', 'spear-cloth'].includes(track);
  const stowed = !!c.shield && ['axe', 'maul', 'pick', 'hammer', 'bow'].includes(c.item ?? '') &&
    !['brace', 'struck'].includes(track);
  return {
    width, drop, kneel: track === 'kneel' ? 1 : 0, hem: hem + skirt, shieldAt: planted ? 1 : .43,
    shieldAngle: stowed ? .28 : track === 'struck' ? -.24 : .09, shieldBack: stowed ? 1 : 0,
    grip: gripFor(g, track, c.item),
  };
}
type CostumePose = ReturnType<typeof costumePose>;
function handSeparation(grip: CostumePose['grip']): number {
  return (grip.far[0] - grip.near[0]) * Math.cos(grip.bearing) +
    (grip.far[1] - grip.near[1]) * Math.sin(grip.bearing);
}
/** Resolve a passing drawing on the moving marks. The cloth covers the shoulders
 * and hips, and the two grips on an implement move along the same bearing. */
export function drawTransfer(a: Guide, from: string, b: Guide, to: string, c: Costume, t: number): Drawing {
  const old = costumePose(a, from, c), next = costumePose(b, to, c);
  const mix = (x: number, y: number) => x + (y - x) * t;
  const first = old.grip, last = next.grip;
  const bearing = first.bearing + turn(first.bearing, last.bearing) * t;
  const near = lerp(first.near, last.near, t);
  const twoGrips = first.twoGrips && last.twoGrips;
  const far = twoGrips ? offset(near, polar(bearing), mix(handSeparation(first), handSeparation(last))) :
    lerp(first.far, last.far, t);
  const guide = betweenGuides(a, b, t);
  guide.released = t < .5 ? a.released : b.released;
  return drawGuide(guide, t < .5 ? from : to, c, {
    width: mix(old.width, next.width),
    drop: mix(old.drop, next.drop), kneel: mix(old.kneel, next.kneel), hem: mix(old.hem, next.hem),
    shieldAt: mix(old.shieldAt, next.shieldAt), shieldAngle: mix(old.shieldAngle, next.shieldAngle),
    shieldBack: mix(old.shieldBack, next.shieldBack),
    grip: { near, far, bearing, reach: mix(first.reach, last.reach), twoGrips },
  });
}
export function drawGuide(g: Guide, track: string, c: Costume, style = costumePose(g, track, c)): Drawing {
  const parts: DrawingPart[] = [], marks: Record<string, Point> = {};
  const put: Put = (name, ink, path) => { parts.push({ name, ink, path }); };
  const hip = g.hip, neck = g.neck, len = Math.max(28, hip[1] - neck[1]);
  const lean = limit((hip[0] - neck[0]) / len, -1.25, 1.25);
  const bulk = style.width;
  const collarOffset = neck[0] - (hip[0] - lean * len);
  const cloth: MapPoint = (x, y) => [
    hip[0] + x * bulk + lean * Math.min(0, y) + collarOffset * limit((-y - 12) / (len - 12), 0, 1),
    hip[1] + y,
  ];
  const at = (name: string, ink: string, path: Cubic) => put(name, ink, mapped(path, cloth));
  const mantle = [3, 6, 8, 9, 10, 11].includes(c.person);
  const gown = [2, 4, 6, 9, 11].includes(c.person);
  const under = [3, 4].includes(c.person) ? 'folkGreen' : [6, 9, 11].includes(c.person) ? 'folkOat' : c.person === 8 ? 'folkRusset' : 'cloth';
  const farShoulder = cloth(13, -len + 9), nearShoulder = cloth(-10, -len + 12);
  const shieldCenter = lerp(lerp(farShoulder, style.grip.far, style.shieldAt), add(neck, point(-21, 27)), style.shieldBack);
  if (c.shield && style.shieldBack >= .5)
    shield(put, shieldCenter, style.shieldAngle);
  if (c.load || c.item === 'load' || c.item === 'bow')
    pack(put, neck, c.load === 'logs', c.item === 'bow' && !c.load);
  const backHip = add(hip, point(-9, 12)), frontHip = add(hip, point(8, 12));
  const drop = style.drop;
  const backFoot = add(g.back, point(0, drop)), frontFoot = add(g.front, point(0, drop));
  const frontEnd = leg(put, 'far', frontHip, frontFoot, g.knees[1], 0);
  const backEnd = leg(put, 'near', backHip, backFoot, g.knees[0], style.kneel);
  const { near, far, bearing, reach, twoGrips } = style.grip;
  const item = c.item, bowHeld = item === 'bow', held = !!item && item !== 'load';
  sleeve(put, 'far', farShoulder, far, false);
  hand(put, 'far', far, true, twoGrips || bowHeld);
  // All face details share the same collar registration, including in passing drawings.
  const [px, py, baseX, baseY] = headFit.people[c.person];
  const sx = baseX * g.headScale[0], sy = baseY * g.headScale[1];
  const cs = Math.cos(g.head), sn = Math.sin(g.head);
  const headMap: MapPoint = (x, y) => [
    neck[0] + sx * ((x - px) * cs - (y - py) * sn),
    neck[1] + sy * ((x - px) * sn + (y - py) * cs),
  ];
  marks.headAnchor = headMap(px, py);
  marks.neck = neck;
  const jaw = headMap(1, -5), collar = cloth(1, -len + 13);
  const neckDown = norm(sub(collar, jaw)), neckRight = point(neckDown[1], -neckDown[0]), throat = mag(sub(collar, jaw));
  put('neck', 'skin.shade', mapped(curve([-8, -4], [6, -5], [9, 1], [9, throat], [1, throat + 2], [-9, throat - 1]), frame(jaw, neckRight, neckDown)));
  // Collar, chest, waist and split skirt share this outside contour. The hem is free
  // to follow the legs while the waist and shoulder stay buried under their overlaps.
  const left = -26 + limit((g.back[0] - hip[0]) * .23, -15, 8), right = 25 + limit((g.front[0] - hip[0]) * .2, -7, 12);
  const hem = style.hem + (gown ? 10 : 0);
  at('tunic', under, curve([-10, -len - 1], [7, -len + 1], [20, -len * .73], [21, -len * .34], [17, 1], [right, hem - 4, .23], [8, hem - 2, .15], [4, hem - 22, .08], [1, hem, .16], [left, hem - 3, .2], [-22, 9], [-20, -len * .24], [-20, -len * .72]));
  at('hem-fold', under + '.shade', curve([4, hem - 22, .10], [10, hem - 10], [14, hem - 3, .15], [8, hem - 2, .10]));
  at('belt', 'folkBoot', curve([-20, -5, .20], [1, -5], [19, -6, .20], [19, 2, .2], [0, 4], [-21, 3, .2]));
  at('buckle', 'folkLeather', curve([7, -6, .2], [16, -6, .2], [16, 3, .2], [7, 3, .2]));
  at('buckle-inset', 'folkBoot.shade', curve([9, -4, .1], [14, -4, .1], [14, 1, .1], [9, 1, .1]));
  if (c.person === 4) {
    at('apron-bib', 'cloth', curve([-13, -len + 3, .18], [-7, -len + 6], [4, -len + 14], [13, -len + 8], [16, -22], [18, -6], [-17, -4]));
    for (const [i, x] of [-10, 1].entries())
      at('apron-tie-' + i, 'folkOat', curve([x, -4, .2], [x + 5, -4, .2], [x + 6, hem - 8, .12], [x, hem - 7, .15]));
  }
  if (c.person === 2)
    at('stole', 'folkOat.shade', curve([-15, -len + 1], [8, -len + 3], [22, -len + 9], [20, -len + 18], [2, -len + 15], [-17, -len + 8]));
  if (c.mail) {
    at('hauberk', 'mail', curve([-16, -len + 3], [6, -len], [21, -len + 11], [19, -15], [17, 2], [right - 3, hem - 9, .15], [8, hem - 7, .14], [4, hem - 22, .12], [0, hem - 5, .15], [left + 3, hem - 8, .2], [-19, 4], [-18, -17], [-23, -len + 17]));
    at('mail-yoke', 'mail.shade', curve([-14, -len + 1], [4, -len], [19, -len + 9], [18, -len + 15], [3, -len + 12], [-9, -len + 8]));
    for (const [i, x] of [-13, 0, 12].entries())
      at('links-' + i, 'mail.shade', curve([x - 4, -17, .2], [x, -14], [x + 4, -17, .2], [x + 3, -13], [x, -11], [x - 3, -13]));
    at('girdle', 'folkBoot', curve([-19, -3, .2], [19, -4, .2], [18, 2, .2], [-19, 3, .2]));
  }
  portrait(parts, headMap, c.person, c.head);
  if (c.shield && style.shieldBack < .5)
    shield(put, shieldCenter, style.shieldAngle);
  sleeve(put, 'near', nearShoulder, near, true);
  if (mantle) {
    const dye = c.person === 3 ? 'folkOat.shade' : c.person === 10 ? 'folkSlate' : 'cloth';
    at('mantle', '' + dye, curve([-16, -len], [-2, -len + 1], [17, -len + 7], [21, -len + 16], [4, -len + 23], [-14, -len + 38], [-34, -len + 49, .20], [-26, -len + 23]));
  }
  if (c.shield || item === 'maul') {
    at('shoulder-wrap', 'folkOat', curve([-16, -len + 2], [-4, -len + 2], [15, -len + 7], [22, -len + 18, .22], [9, -len + 24], [-3, -len + 18], [-20, -len + 14], [-31, -len + 24, .12], [-25, -len + 9]));
  }
  if (bowHeld)
    marks.string = bow(put, far, near, g.tip, !g.released);
  else if (held)
    equipment(put, item!, near, bearing, reach, twoGrips ? ((far[0] - near[0]) * Math.cos(bearing) + (far[1] - near[1]) * Math.sin(bearing)) : 0);
  if (twoGrips || bowHeld)
    hand(put, 'far-grip', far, true, true);
  hand(put, 'near', near, false, held);
  Object.assign(marks, { near, far, nearShoulder, farShoulder, waist: hip, backSole: backEnd, frontSole: frontEnd, backContact: backFoot, frontContact: frontFoot });
  if (held) {
    marks.grip = bowHeld ? far : near;
    marks.tip = bowHeld ? g.tip : offset(near, polar(bearing), reach);
    if (twoGrips)
      marks.secondGrip = far;
    if (bowHeld && !g.released)
      marks.nock = near;
  }
  return { parts, marks };
}
