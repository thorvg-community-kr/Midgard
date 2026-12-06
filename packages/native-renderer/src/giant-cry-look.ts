// What a giant's war cry looks like (`giant-cry.ts`): the rear is the wind-up every monster already plays
// (`windupOf`); the cry bursts its family's breath off its mouth both ways and runs a flat ring of the ground's dust out
// over the ground, and every raider it heartened shows it: a small ring under its feet as it is roused, then slips of its
// family's ember rising off its shoulders while the heartening lasts. Flat two tones, never a glow; rationed in a crowd.
import { Family, familyOf } from '../../engine/src/campaign-steps';
import { CombatCue } from '../../engine/src/combat-events';
import { distance, project, type Point } from '../../engine/src/geometry';
import { hash01 } from '../../engine/src/numeric';
import { cryRules, heartenedByCry } from '../../engine/src/giant-cry';
import { noteGust, tickGusts } from './cry-gust';
import { cloudTonesAt } from './footfall-dust';
import { odinOf } from '../../engine/src/odin-identity';
import type { Town } from '../../engine/src/town';
import type { TownState } from '../../engine/src/town-state';
import { cuesOf, onView } from './combat-paint';
import { monsterHeight } from './monster-rank-look';
import { burstAt, streamAt } from './particles/particle-emitters';
import { namedTone } from './particles/particle-tones';
import type { WorldRendererState } from './world-renderer-state';

export const cryLookRules = {
  /** Heartened raiders that show their mark at once, the nearest Odin first; rings as they are roused. */
  marks: 30,
  rings: 18,
  /** Slips a second off each heartened raider. */
  rate: 1.4,
  /** More raiders than this keeps fewer dust puffs; trees whose leaves a cry tears off at most. */
  crowd: 60,
  leaves: 24,
} as const;
/** The way from `from` to `to` on the screen (radians). */
function screenAngle(from: Point, to: Point): number {
  const a = project(from.x, from.y), b = project(to.x, to.y);
  return Math.atan2(b.y - a.y, b.x - a.x);
}
/** Each family's tones: the breath's lit and shade, the ring's, and the heartened's ember. */
const looks: Record<Family, { breath: [string, string]; ring: [string, string]; ember: [string, string]; wave: [string, string, string] }> = {
  [Family.Thought]: { breath: ['rime@225', 'void@215'], ring: ['void.shade@200', 'rime@220'], ember: ['madder', 'void'], wave: ['rime', 'void.shade', 'rime@200'] },
  [Family.Frost]: { breath: ['rimeCrest@230', 'bannerBlue@240'], ring: ['bannerBlue.shade@200', 'rimeCrest@225'], ember: ['rimeCrest', 'woad.shade'], wave: ['limewash', 'rimeCrest.shade', 'limewash@210'] },
  [Family.Fire]: { breath: ['fire@225', 'lava@235'], ring: ['ash.shade@200', 'fire@220'], ember: ['fire', 'lava'], wave: ['ash', 'lava.shade', 'fire@200'] },
};
interface LookState {
  town: Town;
  next: bigint;
  /** When each raider was last seen heartened, to ring it once as it is roused. */
  roused: Map<number, boolean>;
}
const states = new WeakMap<WorldRendererState, LookState>();

export function updateGiantCryLook(s: WorldRendererState, town: Town): void {
  let state = states.get(s);
  if (!state || state.town !== town) states.set(s, (state = { town, next: 0n, roused: new Map() }));
  const now = town.clock(), engine = town as unknown as TownState;
  for (const e of cuesOf(town)) {
    if (e.serial < state.next) continue;
    state.next = e.serial + 1n;
    if (e.cue !== CombatCue.Telegraph || (e.text !== 'cry' && e.text !== 'cry:boss') || now - e.at > 0.3) continue;
    if (!onView(s, e.position, 256)) continue;
    const giant = town.creature(e.creature), boss = e.text === 'cry:boss',
      look = looks[giant ? familyOf(engine, giant) : Family.Frost],
      tall = giant ? monsterHeight(town, giant, s) : 40, seed = Number(e.serial % 100000n),
      k = boss ? 1.4 : 1;
    // The cry out of its mouth, both ways.
    for (let i = 0; i < 2; ++i)
      burstAt(s, town, 'boss-breath', {
        foot: e.position, lift: tall * 0.8, angle: i ? 0 : Math.PI, seed: seed + i, at: e.at,
        tones: [namedTone(look.breath[0])], toneB: namedTone(look.breath[1]),
        change: { spread: Math.PI * 0.45, speed: [50 * k, 100 * k], count: boss ? 14 : 8 },
      });
    // The cry's wave: three broken arcs running out over the ground to its reach, the wind's streaks ahead of them, the
    // ground's dust kicked up and leaves torn off outward as the front passes; the trees bend (`cry-gust.ts`).
    const wave = look.wave, { speed, radius } = cryRules.wave, radiusPx = radius * 45;
    noteGust(s, e.position, e.at);
    const arc = (i: number, change: Record<string, unknown> = {}) => burstAt(s, town, 'cry-wave', {
      foot: e.position, seed: seed + 11 + i, at: e.at + i * 0.11, angle: i * 0.5,
      change: { trail: { name: 'cryArc', spine: 'ring', tone: wave[1], light: wave[0] }, size: radiusPx * (1 - i * 0.1), ...change },
    });
    if (s.reducedMotion) {
      arc(0, { count: 1, life: 0.7, travel: 'out' });
      continue;
    }
    for (let i = 0; i < 3; ++i) arc(i);
    // A pale burst at its chest on the cry's first drawing, so the moment reads at the widest zoom.
    burstAt(s, town, 'foe-hit-burst', { foot: e.position, lift: tall * 0.6, seed: seed + 5, at: e.at, scale: boss ? 3.2 : 2,
      tones: [namedTone(wave[0])], toneB: namedTone(wave[1]) });
    burstAt(s, town, 'cry-wisp', { foot: e.position, seed: seed + 31, at: e.at, tones: [namedTone(wave[2])], toneB: namedTone(wave[0]) });
    const crowd = town.monsters().length > cryLookRules.crowd, puffs = crowd ? 5 : 10;
    for (let i = 0; i < puffs; ++i) {
      const a = hash01(seed, i, 1, 0xc7d) * Math.PI * 2, r = radius * (0.25 + 0.75 * Math.sqrt(hash01(seed, i, 2, 0xc7d))),
        foot = { x: e.position.x + Math.cos(a) * r, y: e.position.y + Math.sin(a) * r }, [lit, shade] = cloudTonesAt(s, town, foot),
        out = screenAngle(e.position, foot), at = e.at + r / speed;
      burstAt(s, town, 'run-cloud-under', { foot, seed: seed + 40 + i, at, angle: out, scale: 1.15, tones: [namedTone(shade)] });
      burstAt(s, town, 'run-cloud', { foot, seed: seed + 70 + i, at, angle: out, scale: 1.15, tones: [namedTone(lit)] });
    }
    // Leaves (snow off a snowy crown) torn off the trees the front reaches, outward.
    const map = town.map(), reach = radius + 1, cx = Math.round(e.position.x), cy = Math.round(e.position.y);
    let torn = 0;
    for (let y = cy - reach; y <= cy + reach && torn < cryLookRules.leaves; ++y)
      for (let x = cx - reach; x <= cx + reach && torn < cryLookRules.leaves; ++x) {
        if (x < 0 || y < 0 || x >= map.width() || y >= map.height() || !map.at(x, y).trees) continue;
        const foot = { x: x + 0.5, y: y + 0.5 }, d = distance(foot, e.position);
        if (d > reach || hash01(seed, x, y, 0xc7e) > 0.55) continue;
        ++torn;
        const snowy = cloudTonesAt(s, town, foot)[0] === 'snow';
        burstAt(s, town, 'boss-leaf', { foot, lift: 22, seed: seed + 100 + torn, at: e.at + d / speed, angle: screenAngle(e.position, foot),
          tones: [namedTone(snowy ? 'snow' : 'pine')], toneB: namedTone(snowy ? 'rimeCrest.shade' : 'pine.shade'),
          change: { count: 3, spread: 0.5, speed: [40, 70] } });
      }
  }
  tickGusts(s, now);
  // The heartened: a ring as each is roused, then ember slips rising, the nearest Odin first.
  const odin = odinOf(town)?.position, shown: { id: number; d: number }[] = [];
  for (const m of town.monsters()) {
    if (!m.raider || m.health <= 0) continue;
    const on = heartenedByCry(engine, m);
    if (!on) {
      state.roused.delete(m.id);
      continue;
    }
    if (!onView(s, m.position, 64)) continue;
    shown.push({ id: m.id, d: odin ? distance(odin, m.position) : 0 });
  }
  shown.sort((a, b) => a.d - b.d);
  let rings = 0;
  for (const [i, { id }] of shown.entries()) {
    if (i >= cryLookRules.marks) break;
    const m = town.creature(id)!, look = looks[familyOf(engine, m)], tall = monsterHeight(town, m, s);
    if (!state.roused.get(id) && rings < cryLookRules.rings) {
      ++rings;
      burstAt(s, town, 'merge-ring', {
        foot: m.position, seed: id * 31 + 7, at: now,
        tones: [namedTone(look.ember[1])], toneB: namedTone(look.ember[0]), change: { ring: 5, count: 6 },
      });
    }
    state.roused.set(id, true);
    streamAt(s, town, `cry-${id}`, 'merge-rise', cryLookRules.rate, {
      foot: m.position, lift: tall * 0.75, seed: id * 53 + 3,
      tones: [namedTone(look.ember[0]), namedTone(look.ember[1])],
      change: { count: 1, size: [2.6, 3.4], speed: [16, 24], scatter: [5, 2], life: [0.5, 0.65] },
    });
  }
}
