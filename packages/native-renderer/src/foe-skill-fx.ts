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
import { throwShot } from './shots-in-flight';
import type { WorldRendererState } from './world-renderer-state';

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
      // A ground rush kicks dust all along its way; a flitter sheds rime as it swoops.
      if (!crowd && c.skill === FoeSkill.Charge) burstAlong(s, town, 'land-dust', c.from, c.to, 0.9, { seed: seed + 1, at: off - 0.1, change: { count: 1 } });
      if (!crowd && c.skill === FoeSkill.Dive) burstAlong(s, town, 'chill-fleck', c.from, c.to, 0.6, { seed: seed + 2, at: off - 0.15, lift: 12 });
      return;
    }
    case FoeSkill.TripleSpit:
      c.marks.forEach((to, i) =>
        throwShot(s, town, 'spit', c.from, foeSkillLook.hands, to, 4, c.start + i * 0.05, c.start + foeSkillLook.flight + i * 0.05, seed + i * 7));
      return;
    case FoeSkill.FireArrow:
    case FoeSkill.IceArrow:
      throwShot(s, town, c.skill === FoeSkill.FireArrow ? 'fire-arrow' : 'icicle', c.from, foeSkillLook.hands + 4, c.to, 5,
        c.contact - foeSkillLook.flight, c.contact, seed, { size: c.skill === FoeSkill.FireArrow ? 1.5 : 5 });
      return;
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
