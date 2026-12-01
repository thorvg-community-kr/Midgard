// Huginn and Muninn as they are drawn (the user, 2026-12-02: "The ravens jitter, maybe because they stick too close to
// Odin every time he moves. Just let them fly freely around him. And let them sit on the ground, or become children of
// Odin's layer and sit on his shoulders. (During battle always flying, fighting automatically, around Odin.)").
// Each raven flies its own smooth path in the picture: it steers toward a point that wanders round Odin, at its own
// pace and turn, so it lags when he walks off and catches up, never snapping to where he is drawn. Out of a fight they
// settle now and then: one on the ground beside him (folded, taking off when he walks away or a foe comes), the other
// on his shoulder, drawn as a part of his own figure so it moves with him exactly. In a fight both fly. The engine's
// feathers are unchanged (`odin-skills.ts`); a feather is drawn leaving the raven where it is drawn. Nothing is saved.
import { distance, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { creaturesNear } from '../../engine/src/nearby-units';
import { odinOf } from '../../engine/src/odin-identity';
import { skillLevel, skillRules } from '../../engine/src/odin-skills';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { SceneNode } from './paint';
import { inSight } from './particles/particle-emitters';
import { RavenFigure, type RavenKey, type RavenName } from './raven-figure';
import { cullAround, registerDepth, standingRow } from './world-depth';
import type { WorldRendererState } from './world-renderer-state';

export const ravenFlight = {
  /** Their top pace and how quickly they turn toward it (a share of the gap a second), in tiles. */
  pace: 3.4, steer: 2.6,
  /** The ring they wander on round Odin (tiles), how often a raven picks a new point on it (seconds), and its height
   * (pixels, with a slow rise and fall). */
  ring: [0.8, 1.7] as const, wander: 1.6, height: skillRules.ravens.height,
  /** Seconds of calm (no foe within their reach, no feather flung) before they settle; how far Odin may walk from a
   * raven on the ground before it takes off (tiles); the shoulder perch in his figure's own pixels. */
  calm: 3, leave: 2.2, shoulder: [-8, -26] as const,
  /** Wingbeats a second; a glide between bursts (seconds of each); how quickly the flight must turn (radians a
   * second) to bank; how long the hop on landing lasts. */
  beat: 4.2, burst: 1.4, glide: 0.9, bank: 1.6, hop: 0.22,
};
const names: readonly RavenName[] = ['huginn', 'muninn'];
type Mode = 'fly' | 'landing' | 'ground' | 'perching' | 'shoulder';
interface Raven {
  at: Point;
  lift: number;
  vel: Point;
  aim: Point;
  next: number;
  mode: Mode;
  side: 1 | -1;
  /** Its figure, where it stands among the world's rows, the heading it last flew, and when it touched down. */
  figure: RavenFigure;
  row: number;
  heading: number;
  turn: number;
  landed: number;
}
interface Flock {
  town: Town;
  /** The frame's own clock and the world's at the last frame, and the world's pace against the frame's, eased. */
  last: number;
  lastWorld: number;
  rate: number;
  /** The ravens' own smooth clock, for their rise and fall and their wingbeat. */
  t: number;
  calmSince: number;
  ravens: Raven[];
  perch?: SceneNode;
  perchFigure?: RavenFigure;
  rows: unknown;
}
const flocks = new WeakMap<WorldRendererState, Flock>();
const screen = (at: Point, lift = 0) => project(at.x, at.y, lift);

/** Where raven `i` is drawn now, for a feather leaving it; null when there is no flock. */
export function ravenDrawn(s: WorldRendererState, i: number): { at: Point; lift: number } | null {
  const raven = flocks.get(s)?.ravens[i];
  return raven ? { at: raven.at, lift: raven.lift } : null;
}
/** Each frame: steer, settle and draw the ravens about Odin. `feathered` is when the last feather was flung. */
export function flyRavens(s: WorldRendererState, town: Town, feathered: number): void {
  const level = skillLevel(town as unknown as CombatTown, 'ravens'), odin = odinOf(town), now = town.clock();
  let flock = flocks.get(s);
  if (flock && (flock.town !== town || flock.rows !== s.rows)) {
    if (flock.rows === s.rows) for (const raven of flock.ravens) if (raven.row >= 0) s.rows[raven.row]?.remove(raven.figure.node);
    flock = undefined;
  }
  if (!flock) flocks.set(s, (flock = { town, last: s.renderedAt, lastWorld: now, rate: 1, t: now, calmSince: now, ravens: [], rows: s.rows }));
  const figure = odin ? s.figures.get(odin.id) : undefined;
  const showPerch = (on: boolean) => {
    if (!figure) return;
    if (!flock!.perch) {
      flock!.perch = new SceneNode();
      // On his shoulder the sheen and the eye are lifted a step, so they hold against the cloak at night.
      flock!.perchFigure = new RavenFigure('huginn', true);
      flock!.perchFigure.hold('perch');
      flock!.perch.add(flock!.perchFigure.node);
      const [x, y] = ravenFlight.shoulder;
      flock!.perch.transform([1, 0, x, 0, 1, y, 0, 0, 1]);
    }
    if (on && !figure.paint.children.includes(flock!.perch)) figure.paint.add(flock!.perch);
    flock!.perch.opacity(on ? 255 : 0);
  };
  if (!level || !odin || odin.health <= 0 || odin.inside) {
    showPerch(false);
    for (const raven of flock.ravens) if (raven.row >= 0) s.rows[raven.row]?.remove(raven.figure.node);
    flock.ravens = [];
    return;
  }
  // The world's clock moves in ticks of a sixtieth, so a frame between them would see the ravens stop and leap: they
  // fly on the frame's own clock, at the world's pace (eased over half a second, so a pause or a faster game shows).
  const frame = Math.max(0, Math.min(0.1, s.renderedAt - flock.last)), world = Math.max(0, now - flock.lastWorld);
  if (frame > 0) flock.rate += (Math.min(8, world / frame) - flock.rate) * (1 - Math.exp(-frame / 0.5));
  flock.last = s.renderedAt;
  flock.lastWorld = now;
  const dt = frame * flock.rate, t = (flock.t += dt);
  const seed = town.map().seed(), n = skillRules.ravens.count,
    home = odin.position,
    fighting = now - feathered < 2.5 ||
      creaturesNear(town, home, skillRules.ravens.reach).some((m) => m.health > 0 && m.animal === null && (m.raider || m.angry));
  if (fighting) flock.calmSince = now;
  const calm = !s.reducedMotion && now - flock.calmSince > ravenFlight.calm;
  while (flock.ravens.length < n) {
    const i = flock.ravens.length, a = (i * Math.PI * 2) / n;
    flock.ravens.push({ at: { x: home.x + Math.cos(a), y: home.y + Math.sin(a) }, lift: ravenFlight.height, vel: { x: 0, y: 0 },
      aim: { ...home }, next: 0, mode: 'fly', side: 1, figure: new RavenFigure(names[i] ?? 'muninn'), row: -1, heading: 0, turn: 0, landed: -1 });
  }
  let perched = false;
  flock.ravens.forEach((raven, i) => {
    // With reduced motion they sit on his shoulder and at his feet and never fly.
    if (s.reducedMotion) {
      raven.mode = i ? 'ground' : 'shoulder';
      if (i) [raven.at, raven.lift] = [{ x: home.x + 0.5, y: home.y + 0.3 }, 0];
    }
    // A fight, or Odin gone far from a raven on the ground: up again.
    if (fighting && raven.mode !== 'fly') raven.mode = 'fly';
    if (raven.mode === 'ground' && distance(raven.at, home) > ravenFlight.leave) raven.mode = 'fly';
    // Settling: the first to his shoulder, the second to the ground beside him.
    if (calm && raven.mode === 'fly') raven.mode = i ? 'landing' : 'perching';
    if (raven.mode === 'shoulder') {
      perched = true;
      raven.at = { ...home };
      raven.lift = -ravenFlight.shoulder[1];
      if (raven.figure.node.alpha) raven.figure.node.opacity(0);
      return;
    }
    if (raven.mode === 'ground') {
      raven.vel = { x: 0, y: 0 };
      raven.lift = 0;
    } else {
      // The point it makes for: a wandering point on the ring, a spot beside him to land on, or his shoulder.
      if (raven.mode === 'fly' && now >= raven.next) {
        const a = hash01(seed, i, Math.floor(now / ravenFlight.wander), 0x4a7e) * Math.PI * 2,
          r = ravenFlight.ring[0] + (ravenFlight.ring[1] - ravenFlight.ring[0]) * hash01(seed, i, Math.floor(now / ravenFlight.wander), 0x4a7f);
        raven.aim = { x: Math.cos(a) * r, y: Math.sin(a) * r };
        raven.next = (Math.floor(now / ravenFlight.wander) + 1) * ravenFlight.wander + i * 0.37;
      }
      const offset = raven.mode === 'landing' ? { x: 0.7, y: 0.5 } : raven.mode === 'perching' ? { x: 0, y: 0 } : raven.aim,
        goal = { x: home.x + offset.x, y: home.y + offset.y },
        gap = { x: goal.x - raven.at.x, y: goal.y - raven.at.y }, far = Math.hypot(gap.x, gap.y),
        // A steady pursuit: the wanted velocity points at the goal, capped at its pace, and the velocity eases to it.
        speed = Math.min(ravenFlight.pace, far * 2.2), want = far > 1e-4 ? { x: (gap.x / far) * speed, y: (gap.y / far) * speed } : { x: 0, y: 0 },
        k = 1 - Math.exp(-ravenFlight.steer * dt);
      raven.vel = { x: raven.vel.x + (want.x - raven.vel.x) * k, y: raven.vel.y + (want.y - raven.vel.y) * k };
      raven.at = { x: raven.at.x + raven.vel.x * dt, y: raven.at.y + raven.vel.y * dt };
      const height = raven.mode === 'landing' ? 0 : raven.mode === 'perching' ? -ravenFlight.shoulder[1] : ravenFlight.height + Math.sin(t * 1.7 + i * 2) * 3;
      raven.lift += (height - raven.lift) * (1 - Math.exp(-3 * dt));
      if (raven.mode === 'landing' && far < 0.08 && raven.lift < 1.5) [raven.mode, raven.landed] = ['ground', t];
      if (raven.mode === 'perching' && far < 0.12 && Math.abs(raven.lift + ravenFlight.shoulder[1]) < 2) raven.mode = 'shoulder';
    }
    const node = raven.figure.node;
    if (!inSight(s, raven.at)) {
      if (node.alpha) node.opacity(0);
      return;
    }
    const row = standingRow(town, raven.at, s.rows.length);
    if (row !== raven.row) {
      if (raven.row >= 0) s.rows[raven.row]?.remove(node);
      s.rows[row].add(node);
      raven.row = row;
    }
    registerDepth(node, raven.at, `odin-raven:${i}`);
    cullAround(node, raven.at, { half: 12, above: raven.lift + 12, below: 6 });
    // It faces the way it flies on the screen, turning only for a clear move the other way, and banks in a hard turn.
    const v = screen(raven.vel), o = screen({ x: 0, y: 0 }), sx = v.x - o.x, sy = v.y - o.y, speed = Math.hypot(sx, sy);
    if (Math.abs(sx) > 4) raven.side = sx > 0 ? 1 : -1;
    if (speed > 6 && dt > 0) {
      const heading = Math.atan2(sy, sx), d = Math.atan2(Math.sin(heading - raven.heading), Math.cos(heading - raven.heading));
      raven.turn += (d / dt - raven.turn) * (1 - Math.exp(-6 * dt));
      raven.heading = heading;
    }
    const key = poseOf(raven, i, t);
    if (key) raven.figure.hold(key);
    else raven.figure.beat(t * ravenFlight.beat + i * 0.37);
    const at = screen(raven.at, raven.lift);
    node.transform([raven.side, 0, at.x, 0, 1, at.y, 0, 0, 1]);
    if (node.alpha !== 255) node.opacity(255);
  });
  showPerch(perched);
}

/** The held key for what a raven does now, or null for the wingbeat. */
function poseOf(raven: Raven, i: number, t: number): RavenKey | null {
  if (raven.mode === 'ground') return t - raven.landed < ravenFlight.hop ? 'hop' : 'ground';
  if (raven.mode === 'landing' && raven.lift < 10) return 'landing';
  if (raven.mode === 'perching' && Math.abs(raven.lift + ravenFlight.shoulder[1]) < 8) return 'landing';
  if (Math.abs(raven.turn) > ravenFlight.bank) return 'bank';
  // Bursts of beats with glides between, each raven at its own time.
  const cycle = ravenFlight.burst + ravenFlight.glide;
  return ((t + i * 0.9) % cycle) > ravenFlight.burst ? 'glide' : null;
}
