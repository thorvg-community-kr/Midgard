// Quick raiders dodge shots (2026-12-06, the user: "How about strengthening the enemy melee more? Adding a concept of
// evasion also looks good."): a shot of Odin's side that arrives on a hound, a wolf or the swarm may be dodged, so a band
// of bows and staffs alone no longer fells a melee horde before it arrives. Archers and mages close the gap with Keen eye
// (`units:aim`). Deterministic by `hash01`; nothing saved. Blades never miss for it.
import { MonsterRank } from './combat-events';
import { hash01 } from './numeric';
import type { Monster, Person } from './person';
import { sproutStats } from './sprout-rules';
import type { TownState } from './town-state';

export const evasionRules = {
  /** The share of shots each kind dodges: a stalker (hounds), the swarm (a share of it wolves), a grunt; the heavy and bosses none. */
  hound: 0.3,
  swarm: 0.25,
  grunt: 0.08,
  /** Levels of Keen eye; at the last no shot is dodged. */
  aimLevels: 3,
};
/** The share of shots `beast` dodges. */
export function shotEvasion(beast: Monster): number {
  if (!beast.raider) return 0;
  switch (beast.rank) {
    case MonsterRank.Stalker: return evasionRules.hound;
    case MonsterRank.Swarmer: return evasionRules.swarm;
    case MonsterRank.Grunt: return evasionRules.grunt;
    default: return 0;
  }
}
/** Whether this shot of `shooter`, arrived on `beast`, is dodged. */
export function dodges(town: TownState, shooter: Person, beast: Monster, loosed: number): boolean {
  const evade = shotEvasion(beast) * (1 - (sproutStats(shooter)?.aim ?? 0));
  return evade > 0 && hash01(town.world.seed(), shooter.id * 7919 + beast.id, Math.round(loosed * 60), 0x0d6e) < evade;
}
