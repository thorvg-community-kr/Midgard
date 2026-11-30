// The picture of Odin's automatic skills (`odin-skills.ts`, an experiment behind `odinSkills`): flat two-tone particles
// of the one system, nothing new to draw. Gungnir thrown is a long arrow of the shots' own look flying out along each
// line and back; Grasping roots are rocks of bark and pine standing up in a ring round him; War cry is gilt leaves
// rising off him and off each tree child it quickens; Mending pulse is green leaf motes rising off each child healed.
import { project } from '../../engine/src/geometry';
import { skillCasts, skillRules, type SkillCast } from '../../engine/src/odin-skills';
import type { CombatTown } from '../../engine/src/town-monsters';
import type { Town } from '../../engine/src/town';
import { tone } from './combat-paint';
import { burstAt } from './particles/particle-emitters';
import { toneOf } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

/** Children marked at most a cast, so a war cry over a hundred stays a handful of leaves. */
const mostMarked = 14;
/** Pixels above the ground Gungnir is thrown from: Odin's hand. */
const hand = 30;
const seen = new WeakMap<WorldRendererState, { town: Town; last: number }>();

function spear(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const rules = skillRules.spear, a = project(cast.from.x, cast.from.y);
  cast.ends.forEach((end, i) => {
    const b = project(end.x, end.y), way = Math.hypot(b.x - a.x, b.y - a.y + hand * 0.6),
      seed = (cast.serial * 31 + i) >>> 0,
      big = { size: 3, least: 30 };
    // Out along the line, and back the same way.
    burstAt(s, town, 'arrow', {
      foot: end, dx: a.x - b.x, dy: a.y - hand - b.y + 8, angle: Math.atan2(b.y - 8 - (a.y - hand), b.x - a.x), seed, at: cast.at, arc: way * 0.04,
      change: { speed: way, life: rules.out, ...big },
    });
    burstAt(s, town, 'arrow', {
      foot: cast.from, dx: b.x - a.x, dy: b.y - 8 - a.y, lift: hand, angle: Math.atan2(a.y - hand - (b.y - 8), a.x - b.x), seed: seed + 7,
      at: cast.at + rules.out, arc: way * 0.04, change: { speed: way, life: rules.back - rules.out, ...big },
    });
  });
}
function roots(s: WorldRendererState, town: Town, cast: SkillCast): void {
  const count = Math.round(8 + cast.radius * 4);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2, r = 0.55 + 0.45 * ((i * 7) % 5) / 4,
      foot = { x: cast.from.x + Math.cos(a) * cast.radius * r, y: cast.from.y + Math.sin(a) * cast.radius * r },
      at = cast.at + r * 0.08;
    burstAt(s, town, 'erupt-under', { foot, seed: cast.serial * 97 + i, at, change: { size: [4, 7] } });
    burstAt(s, town, 'erupt', { foot, dx: -0.5, dy: -0.6, seed: cast.serial * 97 + i, at, tones: [toneOf(i % 3 ? tone.brown : tone.teal)], change: { size: [3, 5.6], life: 0.9 } });
  }
}
function leaves(s: WorldRendererState, town: Town, cast: SkillCast, recipe: 'level-leaf' | 'mote'): void {
  burstAt(s, town, recipe, { foot: cast.from, lift: 26, seed: cast.serial * 13, at: cast.at });
  cast.touched.slice(0, mostMarked).forEach((at, i) =>
    burstAt(s, town, recipe, { foot: at, lift: 10, seed: cast.serial * 13 + i + 1, at: cast.at + 0.02 * i, change: { count: 2, size: recipe === 'mote' ? 3.6 : 3.4 } }));
}
/** Each frame: the casts not yet shown are shown once. */
export function updateOdinSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, last: -1 }));
  for (const cast of skillCasts(town as unknown as CombatTown)) {
    if (cast.serial <= state.last) continue;
    state.last = cast.serial;
    if (town.clock() - cast.at > 0.5) continue;
    if (cast.skill === 'spear') spear(s, town, cast);
    else if (cast.skill === 'roots') roots(s, town, cast);
    else leaves(s, town, cast, cast.skill === 'call' ? 'level-leaf' : 'mote');
  }
}
