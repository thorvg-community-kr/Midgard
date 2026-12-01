// The automatic skills' pictures. The renderer reads the cast, the engine's contacts and the live status. Gungnir thrown
// is one decisive throw (the user, 2026-12-01: "really it should throw only one ... the throwing and then coming back
// is a bit not good either"): it flies out with a strong short wake over a streak on the ground, chips each enemy it
// runs through (the first the biggest), buries itself where it ends, and his hand has it again with a flick. Chain
// lightning (2026-12-02) is a jagged filled leap from body to body with a small flash on each; the ravens are drawn
// anew each frame about him, circling while there is a foe to fight and resting on his shoulders and at his feet when
// there is none, and their feathers fly like arrows.
import { distance, lerp, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { odinOf } from '../../engine/src/odin-identity';
import { ravenSpot, skillCasts, skillLevel, skillRules, wolvesOf, type SkillCast } from '../../engine/src/odin-skills';
import { runesTaken } from '../../engine/src/odin-runes';
import { Structure } from '../../engine/src/building-catalog';
import { isPlayerBuilding } from '../../engine/src/faction';
import type { CombatTown } from '../../engine/src/town-monsters';
import { hasteOf, heldFast } from '../../engine/src/odin-skill-rows';
import type { Hit } from '../../engine/src/person';
import { StrikeKind } from '../../engine/src/strike-kind';
import type { Town } from '../../engine/src/town';
import { burstAt, burstOn, burstOver, inSight } from './particles/particle-emitters';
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
  /** When a raven last flung a feather. */
  feathered: number;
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
  // No streak on the ground any more: the user, 2026-12-02, "the changing of the terrain. It's bizarre."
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
  return odin >= 0 && !hit.onPerson && hit.attacker === odin && hit.ranged && hit.primary === false;
}
/** While Gungnir is in flight his hand is empty: the last throw's moment, if it is between leaving and ending. */
export function spearAway(town: Town, now: number): boolean {
  for (const cast of skillCasts(town))
    if ((cast.skill === 'spear' || cast.skill === 'first') && cast.release !== undefined && cast.flight !== undefined &&
      now >= cast.release && now < cast.release + cast.flight) return true;
  return false;
}
/** The throw Odin is winding up or following through now, with its aim: for his thrust pose. */
export function spearThrow(town: Town, now: number): { phase: number; contact: number; to: Point } | null {
  for (const cast of skillCasts(town)) {
    if ((cast.skill !== 'spear' && cast.skill !== 'first') || cast.release === undefined || !cast.to) continue;
    const windup = cast.release - cast.at, length = windup + spearFollow;
    if (now >= cast.at && now < cast.at + length) return { phase: (now - cast.at) / length, contact: windup / length, to: cast.to };
  }
  return null;
}
/** Seconds of his follow-through after the spear leaves his hand. */
const spearFollow = 0.2;

/** The first spear (2026-12-02): Gungnir hurled high over the field, its height read by its scale and a shadow that runs
 * under it on the ground, landing in a burst (a flat shock stain, flung earth and rime, a low dust wave). With reduced
 * motion only the stain shows. */
function firstSpear(s: WorldRendererState, town: Town, cast: SkillCast): void {
  if (!cast.to || cast.release === undefined || cast.flight === undefined) return;
  const lands = cast.release + cast.flight, seed = drawSeed(cast, 0), radius = cast.radius;
  if (!s.reducedMotion) {
    const start = screen(cast.from, hand), tip = screen(cast.to, spearTip), way = Math.hypot(tip.x - start.x, tip.y - start.y);
    burstAt(s, town, 'first-flight', {
      foot: cast.to, visibleFrom: cast.from, lift: hand, seed, at: cast.release, change: { life: cast.flight },
      flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: Math.max(60, way * 0.45), depthFrom: cast.from.x + cast.from.y },
    });
    const a = screen(cast.from), b = screen(cast.to);
    burstAt(s, town, 'first-shadow', {
      foot: cast.to, visibleFrom: cast.from, seed: seed + 1, at: cast.release, change: { life: cast.flight },
      flight: { x: a.x, y: a.y, vx: b.x - a.x, vy: b.y - a.y, arc: 0, depthFrom: cast.from.x + cast.from.y },
    });
    burstOver(s, town, 'erupt-under', cast.to, radius * 0.7, 9, { seed: seed + 3, at: lands });
    burstOver(s, town, 'erupt', cast.to, radius * 0.7, 9, { seed: seed + 3, at: lands, dx: -0.5, dy: -0.6 });
    // Flung clods rest a moment and are gone, never lying as marks.
    burstOver(s, town, 'clod', cast.to, radius * 0.5, 5, { seed: seed + 4, at: lands, change: { life: 0.7 } });
    burstOver(s, town, 'first-rime', cast.to, radius * 0.4, 4, { seed: seed + 5, at: lands });
    // The dust runs out from the middle in a wave: puffs round the rim a moment after the ones near the middle.
    for (let k = 0; k < 10; ++k) {
      const angle = (k / 10) * Math.PI * 2;
      for (const [share, delay] of [[0.5, 0.04], [0.95, 0.12]] as const)
        burstAt(s, town, 'land-dust', {
          foot: { x: cast.to.x + Math.cos(angle) * radius * share, y: cast.to.y + Math.sin(angle) * radius * share },
          seed: seed + 20 + k * 2 + (share > 0.6 ? 1 : 0), at: lands + delay,
        });
    }
  }
  // No stain: the landing is an impact on the creatures, not a change of the ground (the user, 2026-12-02, "the
  // changing of the terrain. It's bizarre."); with reduced motion nothing but the hits shows.
}
/** How far the view leans toward the first spear's landing now, in world pixels: it eases out over the wind-up and the
 * flight toward a share of the way, and back after the landing; nothing with reduced motion (the caller asks). */
export function firstSpearLean(town: Town, now: number): Point {
  for (const cast of skillCasts(town)) {
    if (cast.skill !== 'first' || !cast.to || cast.release === undefined || cast.flight === undefined) continue;
    const lands = cast.release + cast.flight, back = 0.7;
    if (now < cast.at || now > lands + back) continue;
    const k = now <= lands ? (now - cast.at) / (lands - cast.at) : 1 - (now - lands) / back,
      ease = Math.max(0, Math.min(1, k)), w = ease * ease * (3 - 2 * ease) * 0.4,
      a = screen(cast.from), b = screen(cast.to);
    return { x: (b.x - a.x) * w, y: (b.y - a.y) * w };
  }
  return { x: 0, y: 0 };
}
/** Which look chain lightning takes: kept for the study that compares them (`artifacts/refactor/odin-skills2`). */
export const chainLook = { style: 'crisp' as 'snap' | 'crisp' | 'crackle' };
/**
 * Chain lightning: quick successive snaps from body to body, a leap two drawings (1/30 s) after the last, each an
 * angular bolt with forks there for two drawings and gone, a small pale flash on the one it reaches (in a crowd view
 * only the first three flash). The width stays the same whatever the leap's length.
 */
function chain(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const crowd = s.view.zoom < 3 && s.beasts.size > 40, recipe = ('chain-' + chainLook.style) as 'chain-snap';
  for (let i = 1; i < cast.touched.length; ++i) {
    const a = cast.touched[i - 1], b = cast.touched[i], pa = screen(a), pb = screen(b),
      half = Math.max(4, Math.hypot(pb.x - pa.x, pb.y - pa.y) / 2), at = cast.at + (i - 1) / 30,
      mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    burstAt(s, town, recipe, {
      foot: mid, seed: drawSeed(cast, i), at, angle: heading(pa, pb),
      change: { size: half, aspect: Math.max(0.4, Math.min(2, 4.5 / (0.11 * half))) },
    });
    if (!crowd || i <= 3) burstAt(s, town, 'chain-flash', { foot: b, seed: drawSeed(cast, 40 + i), at: at + 1 / 60 });
  }
}
/** A raven's feather from where it was flung to its enemy. */
function feather(s: WorldRendererState, town: Town, cast: SkillCast): void {
  if (!cast.to || cast.flight === undefined) return;
  const start = screen(cast.from, skillRules.ravens.height), tip = screen(cast.to, 8);
  burstAt(s, town, 'raven-feather', {
    foot: cast.to, visibleFrom: cast.from, lift: skillRules.ravens.height, seed: drawSeed(cast, 0), at: cast.at,
    change: { life: Math.max(0.05, cast.flight) },
    flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: 3, depthFrom: cast.from.x + cast.from.y },
  });
}
/** Seconds a raven keeps circling after its last feather before it comes to rest. */
const ravenRest = 2.5;
/** Each frame: the ravens about Odin, drawn where they are now. */
function ravens(s: WorldRendererState, town: Town, state: SkillFx, now: number): void {
  const n = skillLevel(town as unknown as CombatTown, 'ravens') ? skillRules.ravens.count : 0, odin = odinOf(town);
  if (!n || !odin || odin.health <= 0 || odin.inside || !inSight(s, odin.position)) return;
  const flying = s.reducedMotion ? false : now - state.feathered < ravenRest, facing = s.figures.get(odin.id)?.facing ?? 1;
  for (let i = 0; i < n; ++i) {
    let foot: Point, lift: number, dx = 0, shape: string;
    if (flying) {
      const at = ravenSpot(odin.position, i, n, now), ahead = ravenSpot(odin.position, i, n, now + 0.05),
        side = screen(ahead).x >= screen(at).x ? 'R' : 'L', beat = (now * 7 + i * 0.37) % 1;
      foot = at;
      lift = skillRules.ravens.height + Math.sin(now * 3 + i) * 2;
      shape = 'raven' + (beat < 0.25 ? 'Up' : beat < 0.5 || beat >= 0.75 ? 'Mid' : 'Down') + side;
    } else {
      // At rest: the first two on his shoulders, the others on the ground beside him, facing the way he does.
      const perch = [[-5, 37], [5, 37], [-13, 0], [13, 0]][i] ?? [0, 0];
      foot = odin.position;
      dx = perch[0] * facing;
      lift = perch[1];
      shape = 'ravenRest' + (facing > 0 ? 'R' : 'L');
    }
    burstAt(s, town, 'raven', { foot, dx, lift, seed: 0x5a7e + i, at: now, change: { shape: shape as never } });
  }
}
/** Each frame: Geri and Freki where they run, in a stride by the clock or lunging just after a bite. */
function wolves(s: WorldRendererState, town: Town, now: number): void {
  wolvesOf(town as unknown as CombatTown).forEach((wolf, i) => {
    if (wolf.down >= 0 || !inSight(s, wolf.position)) return;
    const side = wolf.facing > 0 ? 'R' : 'L', biting = now - wolf.biteAt < 0.22,
      pose = biting ? 'Bite' : (now * 6 + i * 0.5) % 1 < 0.5 ? 'A' : 'B';
    burstAt(s, town, 'wolf', { foot: wolf.position, seed: 0x3f11 + i, at: now, change: { shape: ('wolf' + pose + side) as never } });
  });
}
/** The Valkyrie: down from high above to where a tree child fell, and up again with it; then down at its home. */
function valkyrie(s: WorldRendererState, town: Town, cast: SkillCast): void {
  if (s.reducedMotion) return;
  // Toned down (the user, 2026-12-02: "The Valkyrie's effect is too much."): a small winged shape that dips from a
  // little above, lifts the fallen one and is gone; at the setting down only the same dip, nothing that lingers.
  const at = screen(cast.from), seed = drawSeed(cast, 0), high = 46;
  for (const [start, dy, life] of [[0, high, 0.22], [0.22, -high, 0.26]] as const)
    burstAt(s, town, 'valkyrie', {
      foot: cast.from, lift: start === 0 ? high : 0, seed: seed + start * 10, at: cast.at + start, change: { life },
      flight: { x: at.x, y: at.y - (start === 0 ? high : 0), vx: 0, vy: dy, arc: 0 },
    });
}
/** The camp's rune stones: one for each rune Odin has taken, in a row beside his first campfire or home. */
let stonesDrawn = -1;
function runeStones(s: WorldRendererState, town: Town, now: number): void {
  if (now - stonesDrawn < 2 && now >= stonesDrawn) return;
  stonesDrawn = now;
  const taken = runesTaken(town);
  if (!taken.length) return;
  const anchor = town.placed.find((b) => b.kind === Structure.Campfire && b.built() && isPlayerBuilding(b)) ??
    town.placed.find((b) => b.kind === Structure.Tent && b.built() && isPlayerBuilding(b));
  const base = anchor ? anchor.center : town.map().camp();
  const shape: Record<string, string> = { uruz: 'runeUruz', ansuz: 'runeAnsuz', tiwaz: 'runeTiwaz', sowilo: 'runeSowilo', raidho: 'runeRaidho', fehu: 'runeFehu' };
  taken.forEach((rune, i) => {
    const foot = { x: base.x + 1.4 + i * 0.55, y: base.y + 1.4 - i * 0.55 };
    burstAt(s, town, 'rune-stone', { foot, seed: 0x7a00 + i, at: now, change: { shape: shape[rune.sign] as never } });
  });
}
/** Each frame: the casts not yet shown are shown once. */
export function updateOdinSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, last: -1, chips: 0, feathered: -Infinity }));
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
      case 'first':
        state.spear = cast;
        if (age <= 0.5) firstSpear(s, town, cast);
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
      case 'chain':
        if (age <= 0.3) chain(s, town, cast);
        break;
      case 'valkyrie':
        if (age <= 0.5) valkyrie(s, town, cast);
        break;
      case 'ravens':
        state.feathered = Math.max(state.feathered, cast.at);
        if (age <= 0.3) feather(s, town, cast);
        break;
    }
  }
  ravens(s, town, state, now);
  wolves(s, town, now);
  runeStones(s, town, now);
  // His hand has its spear again when the throw's flight is over.
  const spear = state.spear, odin = odinOf(town);
  if (spear && spear.release !== undefined && spear.flight !== undefined && state.regripped !== spear.serial &&
    now >= spear.release + spear.flight && odin) {
    state.regripped = spear.serial;
    if (!s.reducedMotion && now - (spear.release + spear.flight) < 0.3)
      burstOn(s, town, 'gungnir-regrip', odin.id, { foot: odin.position, lift: hand, seed: drawSeed(spear, 9), at: spear.release + spear.flight });
  }
}
