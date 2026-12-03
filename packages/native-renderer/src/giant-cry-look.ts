// What a giant's war cry looks like (`giant-cry.ts`): the rear is the wind-up every monster already plays
// (`windupOf`); the cry bursts its family's breath off its mouth both ways and runs a flat ring of the ground's dust out
// over the ground, and every raider it heartened shows it: a small ring under its feet as it is roused, then slips of its
// family's ember rising off its shoulders while the heartening lasts. Flat two tones, never a glow; rationed in a crowd.
import { Family, familyOf } from '../../engine/src/campaign-steps';
import { CombatCue } from '../../engine/src/combat-events';
import { distance } from '../../engine/src/geometry';
import { heartenedByCry } from '../../engine/src/giant-cry';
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
} as const;
/** Each family's tones: the breath's lit and shade, the ring's, and the heartened's ember. */
const looks: Record<Family, { breath: [string, string]; ring: [string, string]; ember: [string, string] }> = {
  [Family.Thought]: { breath: ['rime@225', 'void@215'], ring: ['void.shade@200', 'rime@220'], ember: ['madder', 'void'] },
  [Family.Frost]: { breath: ['rimeCrest@230', 'bannerBlue@240'], ring: ['bannerBlue.shade@200', 'rimeCrest@225'], ember: ['rimeCrest', 'woad.shade'] },
  [Family.Fire]: { breath: ['fire@225', 'lava@235'], ring: ['ash.shade@200', 'fire@220'], ember: ['fire', 'lava'] },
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
    // A ring of the ground running out, two for a boss.
    for (let i = 0; i < (boss ? 2 : 1); ++i)
      burstAt(s, town, 'slam-wave', {
        foot: e.position, seed: seed + 5 + i, at: e.at + 0.05 + i * 0.18, scale: 1.3 * k,
        tones: [namedTone(look.ring[0])], toneB: namedTone(look.ring[1]),
        change: { ring: 14, speed: [26 * k, 34 * k], count: 14, life: [0.55, 0.7] },
      });
  }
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
