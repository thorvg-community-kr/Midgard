// The pictures of Odin's automatic skills (`odin-skills.ts`): chain lightning snapping from body to body; the ravens flying their own paths about him and
// settling when all is calm (`odin-raven-flight.ts`), their feathers flying like arrows; Geri and Freki on their own
// rig (`odin-wolf-figures.ts`); and the rune stones by his fire. The user, 2026-12-02: "Just runes / ravens / wolves,
// that is enough."
import { project, type Point } from '../../engine/src/geometry';
import { skillCasts, skillRules, type SkillCast } from '../../engine/src/odin-skills';
import { runesTaken } from '../../engine/src/odin-runes';
import { Structure } from '../../engine/src/building-catalog';
import { isPlayerBuilding } from '../../engine/src/faction';
import type { Hit } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { burstAt } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';
import { drawOdinWolves } from './odin-wolf-figures';
import { flyRavens, ravenDrawn } from './odin-raven-flight';

interface SkillFx {
  town: Town;
  last: number;
  /** When a raven last flung a feather. */
  feathered: number;
}
const seen = new WeakMap<WorldRendererState, SkillFx>();
const screen = (at: Point, lift = 0) => project(at.x, at.y, lift);
const drawSeed = (cast: SkillCast, i: number) => cast.serial * 257 + i;
const heading = (from: Point, to: Point) => Math.atan2(to.y - from.y, to.x - from.x);

/** The engine emits skill hits as secondary ranged hits by Odin. Keep their pictures out of normal swing groups. */
export function isOdinSkillHit(hit: Hit, odin: number): boolean {
  return odin >= 0 && !hit.onPerson && hit.attacker === odin && hit.ranged && hit.primary === false;
}
/**
 * Chain lightning: quick successive snaps from body to body, a leap two drawings (1/30 s) after the last, each an
 * angular bolt with forks there for two drawings and gone, a small pale flash on the one it reaches (in a crowd view
 * only the first three flash). The width stays the same whatever the leap's length.
 */
function chain(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const crowd = s.view.zoom < 3 && s.beasts.size > 40;
  for (let i = 1; i < cast.touched.length; ++i) {
    const a = cast.touched[i - 1], b = cast.touched[i], pa = screen(a), pb = screen(b),
      half = Math.max(4, Math.hypot(pb.x - pa.x, pb.y - pa.y) / 2), at = cast.at + (i - 1) / 30,
      mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    burstAt(s, town, 'chain-crisp', {
      foot: mid, seed: drawSeed(cast, i), at, angle: heading(pa, pb),
      change: { size: half, aspect: Math.max(0.4, Math.min(2, 4.5 / (0.11 * half))) },
    });
    if (!crowd || i <= 3) burstAt(s, town, 'chain-flash', { foot: b, seed: drawSeed(cast, 40 + i), at: at + 1 / 60 });
  }
}
/** A raven's feather from where it was flung to its enemy. */
function feather(s: WorldRendererState, town: Town, cast: SkillCast): void {
  if (!cast.to || cast.flight === undefined) return;
  // It leaves the raven where the raven is drawn (`odin-raven-flight.ts`).
  const drawn = ravenDrawn(s, cast.raven ?? 0), from = drawn?.at ?? cast.from,
    start = screen(from, drawn?.lift ?? skillRules.ravens.height), tip = screen(cast.to, 8);
  burstAt(s, town, 'raven-feather', {
    foot: cast.to, visibleFrom: from, lift: drawn?.lift ?? skillRules.ravens.height, seed: drawSeed(cast, 0), at: cast.at,
    change: { life: Math.max(0.05, cast.flight) },
    flight: { ...start, vx: tip.x - start.x, vy: tip.y - start.y, arc: 3, depthFrom: from.x + from.y },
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
/** Each frame: the feathers not yet shown are shown once; the ravens, the wolves and the stones where they are. */
export function updateOdinSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, last: -1, feathered: -Infinity }));
  const now = town.clock();
  for (const cast of skillCasts(town)) {
    if (cast.serial <= state.last) continue;
    state.last = cast.serial;
    if (cast.skill === 'chain') {
      if (now - cast.at <= 0.3) chain(s, town, cast);
      continue;
    }
    if (cast.skill !== 'ravens') continue;
    state.feathered = Math.max(state.feathered, cast.at);
    if (now - cast.at <= 0.3) feather(s, town, cast);
  }
  flyRavens(s, town, state.feathered);
  drawOdinWolves(s, town, now);
  runeStones(s, town, now);
}
