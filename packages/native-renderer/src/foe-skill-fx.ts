// The picture of the common raiders' skills (`foe-skills.ts`): flat two-tone particles of the one system in the family's
// tones. No mark is laid on the ground before a skill (the user, 2026-12-05: "the common mobs' area skills don't seem to
// need an indicator"): the body's own rear and leap are its tell (`poseRank`), and what lands is shown as it lands. What
// it strikes reads as the horde's blows do (`crowd-blows.ts`). Nothing out of view; in a crowd view only the strikes.
import { distance } from '../../engine/src/geometry';
import { odinOf } from '../../engine/src/odin-identity';
import { Family } from '../../engine/src/campaign-steps';
import { FoeSkill, foeCasts, foePatches, foeSkillRules, type FoeCast } from '../../engine/src/foe-skills';
import type { Town } from '../../engine/src/town';
import type { TownState } from '../../engine/src/town-state';
import { burstAt, burstAlong, burstOver, streamAt } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';
import { dashWake, updateDashWakes } from './dash-wake';
import { monsterHeight } from './monster-rank-look';

/** Casts farther than this from Odin are not drawn; at most `most` patches burn in the picture. */
export const foeSkillLook = { reach: 16, most: 10, flight: 0.22, hands: 8 };
const seen = new WeakMap<WorldRendererState, { town: Town; begun: number; landed: Set<number> }>();
const crowdView = (s: WorldRendererState) => s.sprouts.size + s.beasts.size > 120 && s.view.zoom < 4;

function begun(s: WorldRendererState, town: Town, c: FoeCast): void {
  const seed = c.serial * 37, crowd = crowdView(s);
  switch (c.skill) {
    case FoeSkill.Charge:
    case FoeSkill.Pounce:
    case FoeSkill.Dive: {
      const off = c.contact;
      burstAt(s, town, 'land-dust', { foot: c.from, seed, at: c.start + (c.skill === FoeSkill.Dive ? foeSkillRules.dive.windup : foeSkillRules.charge.windup), change: { count: 2 } });
      // A ground rush leaves one wake of dust along its way; a flitter sheds rime as it swoops.
      if (c.skill === FoeSkill.Charge) {
        const beast = town.creature?.(c.creature), go = c.start + foeSkillRules.charge.windup;
        dashWake(s, town, { id: c.creature, from: c.from, to: c.to, start: go, end: Math.max(go + 0.05, off), tall: beast ? monsterHeight(town, beast, s) : 20, seed: seed + 1 });
      }
      if (!crowd && c.skill === FoeSkill.Dive) burstAlong(s, town, 'chill-fleck', c.from, c.to, 0.6, { seed: seed + 2, at: off - 0.15, lift: 12 });
      return;
    }
    // Globs and arrows are the engine's shots, drawn as they fly (`shots-in-flight.ts`).
    case FoeSkill.Revive:
      // Falls into its bones: pale pieces and a puff where it fell.
      burstAt(s, town, 'death-piece', { foot: c.from, lift: 8, seed, at: c.start, change: { tones: ['bone'], toneB: 'rime.shade' } });
      burstAt(s, town, 'land-dust', { foot: c.from, seed: seed + 1, at: c.start, change: { count: 2 } });
      return;
    case FoeSkill.Split:
      burstAt(s, town, 'spit-splat', { foot: c.from, lift: 4, seed, at: c.start });
      burstAt(s, town, 'small-cloud', { foot: c.to, seed: seed + 1, at: c.start });
      return;
    default:
  }
}
function landed(s: WorldRendererState, town: Town, c: FoeCast): void {
  const seed = c.serial * 41 + 5, at = c.contact;
  switch (c.skill) {
    case FoeSkill.Pounce:
    case FoeSkill.Charge:
      burstAt(s, town, 'land-dust', { foot: c.to, seed, at });
      if (c.family === Family.Frost) burstAt(s, town, 'icicle-shatter', { foot: c.to, lift: 6, seed: seed + 1, at });
      if (c.family === Family.Fire) burstAt(s, town, 'fire-pop', { foot: c.to, lift: 4, seed: seed + 1, at });
      return;
    case FoeSkill.Slam:
    case FoeSkill.FrostStomp:
    case FoeSkill.MagmaStomp: {
      burstAt(s, town, 'shock-arc', { foot: c.to, seed, at, change: { size: 14 * c.radius } });
      burstAt(s, town, 'land-dust', { foot: c.to, seed: seed + 1, at });
      if (c.skill === FoeSkill.Slam) burstOver(s, town, 'clod', c.to, c.radius * 0.5, 2, { seed: seed + 2, at });
      if (c.skill === FoeSkill.FrostStomp) burstOver(s, town, 'icicle-shatter', c.to, c.radius * 0.7, 3, { seed: seed + 2, at });
      if (c.skill === FoeSkill.MagmaStomp) burstOver(s, town, 'fire-pop', c.to, c.radius * 0.7, 3, { seed: seed + 2, at });
      return;
    }
    case FoeSkill.Revive:
      burstAt(s, town, 'small-cloud', { foot: c.to, seed, at });
      burstAt(s, town, 'chill-fleck', { foot: c.to, lift: 10, seed: seed + 1, at });
      return;
    default:
  }
}
/** Each frame: casts near Odin are shown as they begin and as they land; fire arrows' patches burn while they last. */
export function updateFoeSkillFx(s: WorldRendererState, town: Town): void {
  let state = seen.get(s);
  if (!state || state.town !== town) seen.set(s, (state = { town, begun: -1, landed: new Set() }));
  const now = town.clock(), odin = odinOf(town), engine = town as unknown as TownState;
  updateDashWakes(s, town);
  const near = (c: FoeCast) => !odin || distance(c.from, odin.position) <= foeSkillLook.reach;
  for (const c of foeCasts(engine)) {
    if (c.serial > state.begun) {
      state.begun = c.serial;
      if (now - c.start < 0.4 && near(c)) begun(s, town, c);
    }
    if (now >= c.contact && !state.landed.has(c.serial)) {
      state.landed.add(c.serial);
      if (now - c.contact < 0.4 && near(c)) landed(s, town, c);
    }
  }
  if (state.landed.size > 256) for (const serial of [...state.landed].slice(0, 128)) state.landed.delete(serial);
  let n = 0;
  for (const patch of foePatches(engine)) {
    if (patch.until <= now || n >= foeSkillLook.most) continue;
    ++n;
    streamAt(s, town, `foe-patch-${Math.round(patch.at.x * 64)}-${Math.round(patch.at.y * 64)}`, 'patch-flame', crowdView(s) ? 3 : 6,
      { foot: patch.at, seed: Math.round(patch.until * 60), scale: foeSkillRules.arrow.patch / 1.1 });
  }
}
