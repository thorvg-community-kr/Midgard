// A fallen enemy leaves nothing on the ground: its body breaks and its pieces are mana (the user, 2026-11-30: "This
// unit corpse sort of thing → turns into mana → gets absorbed into Odin, da-da-da-da-dak: particles like that would be
// good."). For a kill the engine pays mana for (it fell to Odin, or to a tree child within his learning range:
// `odinLearnsFrom`, `manaFromKill`), small motes of the mana's crystal hang a beat where the body broke and are pulled
// into Odin one after another in a quick rattle, faster as they near him, each landing with a tick. For any other kill
// the motes rise a little where it fell and are gone. Nothing of it is saved; with reduced motion nothing flies.
import { project, type Point } from '../../engine/src/geometry';
import { odinOf } from '../../engine/src/odin-identity';
import { odinLearnsFrom } from '../../engine/src/sprouts';
import type { Town } from '../../engine/src/town';
import { odinHeight } from './odin-figure';
import { burstAt } from './particles/particle-emitters';
import { particleBudget } from './particles/particle-budget';
import { recipes } from './particles/particle-recipes';
import type { WorldRendererState } from './world-renderer-state';

export const killManaRules = {
  /** Motes a kill gives, a guardian's, and in a crowd view (more monsters drawn than `crowd`, zoomed out). */
  motes: 4,
  guardian: 12,
  crowdMotes: 2,
  crowd: 40,
  /** Seconds from the kill until the pieces are mana, and between one mote's flight and the next. */
  beat: 0.24,
  rattle: 0.055,
  /** How high its pull bows over its way, as a share of the way; where on Odin it vanishes, as a share of his height. */
  arc: 0.22,
  into: 0.55,
  /** One blow fells several at once (`blow-area.ts`): kills by one striker this close together are one blow, and each
   * after the first gives `more` motes, carrying on its rattle. */
  sameBlow: 0.05,
  more: 1,
};
/** The last kill of each striker, to tell the kills of one blow apart from the next. */
const lastKills = new WeakMap<WorldRendererState, Map<number, { at: number; n: number; motes: number }>>();
/** True when this kill gave Odin mana: what flies to him is what the engine paid. */
export function killPaysOdin(town: Town, killer: number, at: Point): boolean {
  const odin = odinOf(town),
    by = killer >= 0 ? town.person(killer) : null;
  return !!odin && !!by && odinLearnsFrom(odin, by, at);
}
/** The mana of one kill at `at` by `killer`, `height` pixels tall where its body broke. */
export function killMana(s: WorldRendererState, town: Town, at: Point, killer: number, seed: number, when: number, height: number, guardian = false): void {
  if (s.reducedMotion) return;
  const crowded = s.view.zoom < particleBudget.wide && s.beasts.size > killManaRules.crowd,
    odin = odinOf(town);
  let count = guardian ? killManaRules.guardian : crowded ? killManaRules.crowdMotes : killManaRules.motes,
    after = 0;
  if (killer >= 0 && !guardian) {
    let kills = lastKills.get(s);
    if (!kills || kills.size > 256) lastKills.set(s, (kills = new Map()));
    const last = kills.get(killer);
    if (last && Math.abs(when - last.at) < killManaRules.sameBlow) {
      count = killManaRules.more;
      after = last.motes;
      last.n++;
      last.motes += count;
    } else kills.set(killer, { at: when, n: 1, motes: count });
  }
  if (!odin || !killPaysOdin(town, killer, at)) {
    burstAt(s, town, 'mana-fade', { foot: at, lift: height * 0.5, seed, at: when + killManaRules.beat * 0.6, change: { count: Math.max(1, count - 1) }, scale: guardian ? 1.6 : 1 });
    return;
  }
  const to = project(odin.position.x, odin.position.y),
    from = project(at.x, at.y),
    end = -odinHeight * killManaRules.into,
    life = recipes['mana-mote'].life;
  for (let k = 0; k < count; ++k) {
    // Where a piece of the body was when it broke: about its middle, spread round it.
    const a = (k / count) * Math.PI * 2 + (seed % 7),
      sx = from.x - to.x + Math.cos(a) * height * 0.35,
      sy = from.y - to.y - height * 0.55 + Math.sin(a) * height * 0.22,
      way = Math.hypot(sx, end - sy),
      born = when + killManaRules.beat + (after + k) * killManaRules.rattle;
    burstAt(s, town, 'mana-mote', {
      foot: odin.position,
      follow: odin.id,
      dx: sx,
      dy: sy,
      angle: Math.atan2(end - sy, -sx),
      arc: way * killManaRules.arc,
      seed: seed * 17 + k,
      at: born,
      change: { speed: way },
    });
    burstAt(s, town, 'mana-tick', { foot: odin.position, follow: odin.id, lift: -end, seed: seed * 17 + k + 100, at: born + life });
  }
}
