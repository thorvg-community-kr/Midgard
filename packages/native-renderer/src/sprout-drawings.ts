// Paper coordinates, 177 units from crown to ground. Each entry is a drawing position,
// shared by the garment, the limbs underneath it and the tool in the hands.
import fit from './assets/sprout-head-fit.json';
import coordinates from './assets/sprout-guides.json';
import { rig, type Exposure } from './sprout-skeleton';
import { add, angle, lerp, mag, norm, offset, point, rad, sub, turn, type Point } from './sprout-curves';
export interface Guide {
  neck: Point;
  headScale: Point;
  hip: Point;
  back: Point;
  front: Point;
  hand: Point;
  other: Point;
  tip: Point;
  knees: Point;
  tool: number;
  reach: number;
  spread: number;
  head: number;
  released?: boolean;
}
const headScales: Record<string, number[]> = fit.keys;
const headAngles: Record<string, number> = fit.angles;
const coords: Record<string, number[]> = coordinates;
// The contacts below come from the old drawing's ground line. The lifted ends use
// the paper registration; at the top of the newborn hop both tuck under the hips.
const contacts: Record<string, readonly [number, number, number, number]> = {
  'breathe-out': [-13.16, -2.32, 24.19, -3.66],
  'breathe-in': [-13.24, -2.4, 24.29, -4.65],
  'walk-contact': [-23.69, -2.81, 32.81, -2.06],
  'walk-down': [-21.85, -3.3, 40.39, -7.76],
  'walk-pass': [-12.09, -8.53, 39.38, -28.23],
  'walk-rise': [-17.43, 1.44, 20.83, -48.55],
  'run-catch': [-52.16, -9.22, 38.82, -3.57],
  'run-compress': [-44.16, -41.52, 27.55, -3.87],
  'run-toeoff': [-48, -4, 37, -38],
  'run-flight': [-18, -44, 13, -54],
  'carry-near': [-16.99, 3.12, 23.32, -4.62],
  'carry-far': [-13.29, -3.4, 54.28, -21.54],
  'axe-windup': [-17.99, -1.46, 16.47, -6.47],
  'axe-overhead': [-21.13, -1.04, 17.25, -6.62],
  'axe-strike': [-25.56, -0.83, 14.62, -6.28],
  'axe-follow': [-41.66, 0.99, 13.89, -5.85],
  'kneel-reach': [-62.22, -5.85, 12.97, -4.46],
  'kneel-tend': [-60.22, -3.85, 1.77, -3.77],
  'sword-gather': [-17.74, -3.38, 33.32, -4.82],
  'sword-lift': [-19.59, -3.49, 47.81, -17.48],
  'sword-cut': [-31.46, -3.32, 33.95, -4.68],
  'sword-finish': [-29.75, -1.64, 19.35, -4.51],
  'brace-raise': [-21.11, -4.12, 26.25, -5.66],
  'brace-plant': [-51.07, -1.54, 19.04, -4.79],
  'struck-recoil': [-15.76, -2.73, 61.42, -23.57],
  'struck-settle': [-36.38, -2, 14.43, -4.81],
  'spear-chamber': [-32.27, -2.26, 24.6, -3.79],
  'spear-thrust': [-43.55, -2.95, 39.77, -4.13],
  'spear-retract': [-29.14, -2.51, 30.51, -4.02],
  'bow-nock': [-19.72, -2.98, 24.28, -4.6],
  'bow-draw': [-23.11, -3.12, 20.42, -5.59],
  'bow-loose': [-13.94, -3.02, 33.43, -4.62],
  'bow-recover': [-15.65, -2.95, 29.46, -4.47],
  'maul-gather': [-24.13, 0.59, 35.9, -2.33],
  'maul-overhead': [-34.41, -4.68, 37.38, -5.05],
  'maul-strike': [-63.41, -1.82, 5.04, -5.06],
  'maul-follow': [-76.14, -0.62, 11.27, -5.6],
  'hammer-gather': [-35.84, -3.92, 48.92, -5.22],
  'hammer-up': [-39.33, -4.51, 55.49, -4.86],
  'hammer-hit': [-30.33, -3.62, 42.47, -5.04],
  'hammer-follow': [-40.21, -4.5, 51.55, -4.88],
  'pick-set': [-23.79, -3.93, 38.91, -5.03],
  'pick-up': [-29.84, -3.7, 47.99, -5.23],
  'pick-hit': [-24.12, -1.84, 16.08, -4.58],
  'pick-pull': [-8.47, -1.9, 35.69, -3.46],
  'hop-crouch': [-21, -2.5, 17, -2.5],
  'hop-air': [-16, -44, 9, -44],
  'hop-land': [-21, -2.5, 17, -2.5],
  'offer-reach': [-22.68, -2.39, 19.52, -3.65],
  'offer-share': [-27.73, -2.46, 21.2, -3.62],
  'offer-release': [-23.54, -2.28, 16.78, -3.69],
  'gone-last': [-5.31, -3.74, 18.18, -5.62],
  'axe-cloth': [-10.53, -3.4, 20.71, -4.64],
  'pick-cloth': [-20.17, -3.88, 29.89, -4.89],
  'hammer-cloth': [-16.02, -2.78, 26.7, -3.9],
  'maul-cloth': [-29.89, -3.46, 42.18, -3.91],
  'club-cloth': [-12.49, -2.83, 27.15, -4.71],
  'sword-cloth': [-30.76, -3.45, 30.16, -3.78],
  'spear-cloth': [-25.82, -3.5, 34.3, -3.75],
  'bow-cloth': [-20.48, -3.31, 37.09, -3.84],
  'load-cloth': [-15.98, -3.12, 24.04, -4.73],
};
const kneeLead: Record<string, Point> = {
  'walk-contact': [1,3], 'walk-down': [13,18], 'walk-pass': [2,19], 'walk-rise': [5,20],
  'run-catch': [3,6], 'run-compress': [19,25], 'run-toeoff': [4,25], 'run-flight': [25,24],
  'axe-strike': [2,12], 'axe-follow': [0,16], 'kneel-reach': [28,15], 'kneel-tend': [31,17],
  'carry-near': [10,6], 'carry-far': [7,19], 'maul-follow': [5,17], 'struck-recoil': [5,11],
  'hop-crouch': [20,16], 'hop-air': [28,24], 'hop-land': [22,18],
};
function guide(name: string): Guide {
  const c = coords[name], p = (i: number) => point(c[i * 2], c[i * 2 + 1]);
  const neck = p(0), hand = p(5), other = p(6), tip = p(7), shaft = sub(tip, hand);
  const ends = contacts[name], grip = sub(other, hand);
  return {
    neck, headScale: point(headScales[name][0], headScales[name][1]), hip: p(2), back: ends ? point(ends[0],ends[1]) : p(3), front: ends ? point(ends[2],ends[3]) : p(4), hand, other, tip, knees: kneeLead[name] ?? point(3, 4),
    tool: angle(shaft), reach: mag(shaft), spread: grip[0] * norm(shaft)[0] + grip[1] * norm(shaft)[1],
    head: headAngles[name]
  };
}
const drawings = new Map(Object.keys(coords).map(n => [n, guide(n)]));
export function betweenGuides(a: Guide, b: Guide, t: number): Guide {
  const mix = (x: Point, y: Point) => lerp(x, y, t), scalar = (x: number, y: number) => x + (y - x) * t;
  const tool = a.tool + turn(a.tool, b.tool) * t;
  return {
    neck: mix(a.neck, b.neck), headScale: mix(a.headScale, b.headScale), hip: mix(a.hip, b.hip), back: mix(a.back, b.back),
    front: mix(a.front, b.front), hand: mix(a.hand, b.hand), other: mix(a.other, b.other), tip: mix(a.tip, b.tip),
    knees: mix(a.knees, b.knees), tool, reach: scalar(a.reach, b.reach),
    spread: scalar(a.spread, b.spread), head: scalar(a.head, b.head)
  };
}
// The two wrists pass at different heights over a whole step, one near the hem and
// one beside the collar. At the next catch the arms and the legs have exchanged.
for (const [key,left,right] of [
  ['run-compress',[-36,34],[30,4]],
  ['run-toeoff',[-10,43],[5,4]],
  ['run-flight',[28,24],[-40,15]],
] as const) {
  const g=drawings.get(key)!;
  g.hand=add(g.neck,left);g.other=add(g.neck,right);
}
const keys = new Map<string, {
  at: number;
  guide: Guide;
}[]>();
for (const [name, names] of Object.entries(rig.clips))
  keys.set(name, names.map(k => ({ at: rig.keys[k].phase, guide: drawings.get(k)! })));
for (const n of Object.keys(coords).filter(n => n.endsWith('-cloth'))) {
  const a = drawings.get(n)!, up = point(0, -1.8);
  keys.set(n, [{ at: 0, guide: a }, {
    at: .5, guide: {
      ...a, neck: add(a.neck, up),
      hand: offset(a.hand, up, .65), other: offset(a.other, up, .65), tip: offset(a.tip, up, .65)
    }
  }]);
}
// The unarmed people on sheet 01 stand squarely with relaxed wrists and a short neck.
const portrait = drawings.get('breathe-out')!;
const portraitA: Guide = {
  ...portrait, neck: point(-5, -117), headScale: point(1, 1), hip: point(0, -63),
  back: point(-19, 2), front: point(19, 2), hand: point(-34, -45), other: point(32, -49), knees: point(1, 2), head: 0
};
const portraitB: Guide = { ...portraitA, neck: offset(portraitA.neck, point(0, -1), 2), hand: point(-33, -46) };
keys.set('portrait', [{ at: 0, guide: portraitA }, { at: .5, guide: portraitB }]);
// The arc travels across clear air above the brow. Two passing drawings describe the
// long change of bearing; both hands rotate around the same haft.
function breakdown(clip: string, at: number, base: number, over: Partial<Guide>) {
  const line = keys.get(clip)!, idx = line.findIndex(v => v.at > at);
  const i = idx < 0 ? line.length - 1 : idx - 1;
  const pose = betweenGuides(line[i].guide, line[(i + 1) % line.length].guide, base);
  line.splice(i + 1, 0, { at, guide: { ...pose, ...over } });
}
breakdown('axe', .46, .27, { hand: point(4, -151), tool: rad(-105), reach: 72, spread: 23 });
breakdown('axe', .54, .56, { hand: point(31, -113), tool: rad(-44), reach: 72, spread: 23 });
breakdown('axe', .95, .49, { hand: point(24, -81), tool: rad(-50), reach: 72, spread: 24 });
// Working and fighting implements have different pivot radii. Place the passing grips
// and bearings between their named gathering and contact drawings and give recovery its own arc.
breakdown('maul', .49, .27, { hand: point(18, -153), tool: rad(-115), reach: 107, spread: 48 });
breakdown('maul', .58, .54, { hand: point(35, -100), tool: rad(-48), reach: 88, spread: 30 });
// The heavy face stays just above the ground while the hands bring the haft back over it.
breakdown('maul', .89, .48, { hand: point(5, -126), tool: rad(94), reach: 85, spread: 29 });
breakdown('maul', .82, .5, { hand: point(29, -105), tool: rad(59), reach: 80, spread: 21 });
breakdown('maul', .945, .52, { hand: point(3, -99), tool: rad(137), reach: 88, spread: 32 });
breakdown('pick', .42, .32, { hand: point(-6, -145), tool: rad(-104), reach: 100, spread: 50 });
breakdown('pick', .52, .52, { hand: point(18, -98), tool: rad(-39), reach: 98, spread: 41 });
breakdown('hammer', .44, .47, { hand: point(28, -127), tool: rad(-62), reach: 51 });
breakdown('cut', .43, .48, { hand: point(28, -142), tool: rad(-39), reach: 98 });
breakdown('cut', .92, .52, { hand: point(-22, -89), tool: rad(-49), reach: 93 });
export const tracks = keys;
const stepCount: Record<string, number> = { idle: 12, walk: 22, run: 36, axe: 22, pick: 34, struck: 26 };
export interface Address {
  track: string;
  index: number;
  next: number;
  t: number;
  opposite: boolean;
}
export function intervals(track: string): number[] {
  const stored = times.get(track);
  if (stored)
    return stored;
  const guides = keys.get(track)!, out: number[] = [];
  for (const [i, k] of guides.entries()) {
    const end = guides[i + 1]?.at ?? 1, current = k.guide;
    let next = guides[(i + 1) % guides.length].guide;
    if (i === guides.length - 1 && (track === 'walk' || track === 'run'))
      next = swapped(next);
    const travel = Math.max(mag(sub(current.hand, next.hand)), mag(sub(current.other, next.other)), mag(sub(current.back, next.back)), mag(sub(current.front, next.front)));
    const arc = ['axe', 'pick', 'cut', 'hammer', 'maul'].includes(track) ? Math.abs(turn(current.tool, next.tool)) * Math.min(100, current.reach) : 0;
    const count = guides.length === 1 ? 1 : Math.max(1, Math.round((end - k.at) * (stepCount[track] ?? (track.endsWith('-cloth') || track === 'portrait' ? 8 : 19))), Math.ceil(travel / (track === 'maul' ? 8 : 12)), Math.ceil(arc / (track === 'maul' ? 16 : 23)));
    for (let j = 0; j < count; j++)
      out.push(k.at + (end - k.at) * j / count);
  }
  times.set(track, out);
  return out;
}
const times = new Map<string, number[]>();
function swapped(g: Guide): Guide {
  return { ...g, back: g.front, front: g.back, knees: point(g.knees[1], g.knees[0]), hand: g.other, other: g.hand };
}
export function guideAt(track: string, t: number, opposite = false): Guide {
  const line = keys.get(track)!;
  let i = line.length - 1;
  while (i > 0 && line[i].at > t + .000001)
    i--;
  const a = line[i], last = i === line.length - 1, b = line[(i + 1) % line.length];
  const gait = track === 'walk' || track === 'run' || track === 'carry';
  let u = (t - a.at) / ((last ? 1 : b.at) - a.at || 1);
  u = Math.max(0, Math.min(1, u));
  if (!gait)
    u = u * u * (3 - 2 * u);
  const reverse = (k: Guide) => track === 'carry' ? { ...k, back: k.front, front: k.back, knees: point(k.knees[1], k.knees[0]) } : swapped(k);
  const pose = betweenGuides(opposite && gait ? reverse(a.guide) : a.guide, (opposite !== last) && gait ? reverse(b.guide) : b.guide, u);
  pose.released = track === 'bow' && t >= rig.keys['bow-loose'].phase - 1e-6;
  return pose;
}
export function address(p: Exposure, track = p.clip): Address {
  const clock = intervals(track);
  let phase = p.phase;
  const last = keys.get(track)!.at(-1)!.at;
  if (!p.loop && phase > last)
    phase = last;
  let i = clock.length - 1;
  while (i && clock[i] > phase + .000001)
    i--;
  const next = (i + 1) % clock.length, t = Math.max(0, Math.min(1, (phase - clock[i]) / ((clock[i + 1] ?? 1) - clock[i])));
  return { track, index: i, next, t, opposite: p.opposite };
}
