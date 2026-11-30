// The automatic skills' pictures. The renderer reads the cast, the engine's contacts and the live status. Gungnir thrown
// is one decisive throw (the user, 2026-12-01: "really it should throw only one ... the throwing and then coming back
// is a bit not good either"): it flies out with a strong short wake over a streak on the ground, chips each enemy it
// runs through (the first the biggest), buries itself where it ends, and his hand has it again with a flick.
import { distance, lerp, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { odinOf } from '../../engine/src/odin-identity';
import { skillCasts, skillRules, type SkillCast } from '../../engine/src/odin-skills';
import { hasteOf, heldFast } from '../../engine/src/odin-skill-rows';
import type { Hit } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/strike-kind';
import type { Town } from '../../engine/src/town';
import { burstAt, burstOn, inSight } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

interface SkillFx {
  town: Town;
  last: number;
  /** Gungnir's last cast, for its regrip and the size of its chips. */
  spear?: SkillCast;
  regripped?: number;
  /** Chips shown of the spear's last cast. */
  chips: number;
}
/** Pixels above the ground Gungnir leaves his hand at, and its point at the end of its flight. */
const hand = 29, spearTip = 6;
const seen = new WeakMap<WorldRendererState, SkillFx>();
const screen = (at: Point, lift = 0) => project(at.x, at.y, lift);
const heading = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x);
const drawSeed = (cast: SkillCast, i: number) => cast.serial * 257 + i;

/** Take a sample across the arc occupied by the visible targets, including the near and far sides of a crowd. */
function sample<T>(targets: T[], cap: number, from: Point, footOf: (target: T) => Point): T[] {
  if (targets.length <= cap) return targets;
  const ordered = targets.map((target) => ({ target, angle: heading(from, footOf(target)) }));
  ordered.sort((a, b) => a.angle - b.angle);
  return Array.from({ length: cap }, (_, i) => ordered[Math.floor((i + 0.5) * ordered.length / cap)].target);
}

function roots(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const rules = skillRules.roots;
  const hold = rules.hold + rules.holdGrow * (cast.level - 1);
  const wide = s.view.zoom < 3;
  const targets = town.monsters().filter((m) =>
    heldFast(m, cast.at) && distance(m.position, cast.from) <= cast.radius + 0.05 && inSight(s, m.position));
  for (const [i, target] of sample(targets, wide ? 12 : 19, cast.from, (m) => m.position).entries()) {
    const foot = target.position, seed = drawSeed(cast, i);
    const life = target.health > 0 ? hold : 0.42;
    if (!s.reducedMotion) burstAt(s, town, 'root-fork', {
      foot, dy: 2, seed, at: cast.at, change: { life: life + 0.28 },
    });
    burstAt(s, town, 'root-seam', {
      foot, seed, at: cast.at, change: s.reducedMotion ? { life, fade: 'none', still: true } : { life: life + 0.24 },
    });
    if (!s.reducedMotion && i < (wide ? 8 : 13)) burstAt(s, town, 'root-earth', {
      foot, lift: 2, seed, at: cast.at + 1 / 60,
    });
  }
}

/** The spear's flight and the streak under it, from the moment it leaves his hand. */
function throwSpear(s: WorldRendererState, town: Town, cast: SkillCast): void {
  if (!cast.to || cast.release === undefined || cast.flight === undefined) return;
  const start = screen(cast.from, hand), tip = screen(cast.to, spearTip), seed = drawSeed(cast, 0);
  burstAt(s, town, 'gungnir-flight', {
    foot: cast.to, visibleFrom: cast.from, lift: hand, seed, at: cast.release,
    change: { life: cast.flight },
    flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: 2, depthFrom: cast.from.x + cast.from.y },
  });
  const a = screen(cast.from), b = screen(cast.to);
  burstAt(s, town, 'gungnir-streak', {
    foot: cast.to, visibleFrom: cast.from, seed: seed + 3, at: cast.release, change: { life: cast.flight },
    flight: { x: a.x, y: a.y, vx: b.x - a.x, vy: b.y - a.y, arc: 0, depthFrom: cast.from.x + cast.from.y },
  });
}
/** One enemy the spear runs through: a chip at the engine's contact, the first of a throw the biggest. */
export function showSpearHit(s: WorldRendererState, town: Town, hit: Hit): void {
  const state = seen.get(s);
  const first = state ? state.chips++ === 0 : false;
  burstAt(s, town, 'gungnir-chip', {
    foot: hit.to, lift: 9, at: hit.at, angle: heading(screen(hit.from), screen(hit.to)),
    seed: Number(hit.serial % 0xffffffffn), scale: first ? 1.9 : 1,
    change: s.reducedMotion ? { speed: 0, rise: 0, gravity: 0, sizeCurve: 'steady', still: true } : undefined,
  });
}
/** Two short, staggered strings of travelling pieces carry the cast from Odin toward the recipients. */
function fan(s: WorldRendererState, town: Town, cast: SkillCast, feet: Point[], kind: 'cry-dash' | 'mend-wave'): void {
  if (s.reducedMotion || town.clock() - cast.at > 0.5 || !inSight(s, cast.from)) return;
  const worldSeed = town.map().seed(), start = screen(cast.from);
  const cry = kind === 'cry-dash';
  for (const [i, foot] of sample(feet, cry ? 7 : 6, cast.from, (p) => p).entries()) {
    const end = screen(foot);
    const way = Math.hypot(end.x - start.x, end.y - start.y);
    if (way < 5) continue;
    const angle = heading(start, end);
    const jitter = hash01(worldSeed, cast.serial, i, 0x124);
    for (let beat = 0; beat < (cry ? 2 : 1); beat++) {
      const anchor = lerp(cast.from, foot, beat * 0.22);
      burstAt(s, town, kind, {
        foot: anchor, lift: cry ? 0 : 4, angle, seed: drawSeed(cast, 74 + i * 2 + beat),
        at: cast.at + jitter * 0.045 + beat * 0.067,
        change: { speed: Math.min(cry ? 104 : 88, way * (beat ? 0.78 : 0.63)) },
      });
    }
  }
}

function warCry(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const rules = skillRules.call, life = rules.lasts + rules.lastsGrow * (cast.level - 1);
  const targets = town.people().filter((p) => hasteOf(p, cast.at) > 1 && inSight(s, p.position, 96, 8));
  const chosen = sample(targets, s.view.zoom < 3 ? 12 : 17, cast.from, (p) => p.position);
  fan(s, town, cast, chosen.map((p) => p.position), 'cry-dash');
  for (const [i, person] of chosen.entries()) burstOn(s, town, 'cry-mark', person.id, {
    foot: person.position, dx: 5.5, lift: 8, seed: drawSeed(cast, i), at: cast.at, change: { life },
  });
}

function mend(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const feet = cast.touched.filter((p) => inSight(s, p));
  const chosen = sample(feet, s.view.zoom < 3 ? 15 : 22, cast.from, (p) => p);
  fan(s, town, cast, chosen, 'mend-wave');
  const gold = namedTone('gilt'), goldShade = namedTone('gilt.shade');
  for (const [i, foot] of [cast.from, ...chosen].entries()) {
    const seed = drawSeed(cast, i), hero = i === 0;
    if (s.reducedMotion) {
      burstAt(s, town, 'mend-still', { foot, lift: hero ? 22 : 8, seed, at: cast.at });
      continue;
    }
    const delay = 0.19 * distance(foot, cast.from) / cast.radius;
    burstAt(s, town, 'mend-leaf', {
      foot, seed, at: cast.at + delay, scale: hero ? 1.5 : 1,
    });
    if (hero || i % 4 === 1) burstAt(s, town, 'mend-leaf', {
      foot, dx: 3.5, seed: seed + 36, at: cast.at + delay + 0.064, tones: [goldShade], toneB: gold,
      scale: hero ? 1.2 : 0.8,
    });
  }
}

/** The engine emits skill hits as secondary ranged hits by Odin. Keep their pictures out of normal swing groups. */
export function isOdinSkillHit(hit: Hit, odin: number): boolean {
  return odin >= 0 && !hit.onPerson && hit.attacker === odin && hit.ranged && hit.primary === false &&
    (hit.strike === StrikeKind.Pierce || hit.strike === StrikeKind.Crush);
}
/** While Gungnir is in flight his hand is empty: the last throw's moment, if it is between leaving and ending. */
export function spearAway(town: Town, now: number): boolean {
  for (const cast of skillCasts(town))
    if (cast.skill === 'spear' && cast.release !== undefined && cast.flight !== undefined &&
      now >= cast.release && now < cast.release + cast.flight) return true;
  return false;
}
/** The throw Odin is winding up or following through now, with its aim: for his thrust pose. */
export function spearThrow(town: Town, now: number): { phase: number; contact: number; to: Point } | null {
  for (const cast of skillCasts(town)) {
    if (cast.skill !== 'spear' || cast.release === undefined || !cast.to) continue;
    const windup = cast.release - cast.at, length = windup + spearFollow;
    if (now >= cast.at && now < cast.at + length) return { phase: (now - cast.at) / length, contact: windup / length, to: cast.to };
  }
  return null;
}
/** Seconds of his follow-through after the spear leaves his hand. */
const spearFollow = 0.2;

/** Each frame: the casts not yet shown are shown once. */
export function updateOdinSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, last: -1, chips: 0 }));
  const now = town.clock();
  for (const cast of skillCasts(town)) {
    if (cast.serial <= state.last) continue;
    state.last = cast.serial;
    const age = now - cast.at;
    switch (cast.skill) {
      case 'spear':
        state.spear = cast;
        state.chips = 0;
        if (!s.reducedMotion && age <= 0.5) throwSpear(s, town, cast);
        break;
      case 'roots':
        if (age < skillRules.roots.hold + skillRules.roots.holdGrow * (cast.level - 1)) roots(s, town, cast);
        break;
      case 'call':
        if (age < skillRules.call.lasts + skillRules.call.lastsGrow * (cast.level - 1)) warCry(s, town, cast);
        break;
      case 'mend':
        if (age <= 0.5) mend(s, town, cast);
        break;
    }
  }
  // His hand has its spear again when the throw's flight is over.
  const spear = state.spear, odin = odinOf(town);
  if (spear && spear.release !== undefined && spear.flight !== undefined && state.regripped !== spear.serial &&
    now >= spear.release + spear.flight && odin) {
    state.regripped = spear.serial;
    if (!s.reducedMotion && now - (spear.release + spear.flight) < 0.3)
      burstOn(s, town, 'gungnir-regrip', odin.id, { foot: odin.position, lift: hand, seed: drawSeed(spear, 9), at: spear.release + spear.flight });
  }
}
