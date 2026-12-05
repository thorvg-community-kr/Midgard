// Storm call, the early bosses' lightning (the user, 2026-12-06: "the round 2 and round 3 bosses: primitive +
// lightning ... the lightning is just like the lightning striking down in the environment when it rains, used as an area
// attack", then "one strikes down and right away another strikes again, 4-5 times in a row"). The Fragment of Ymir and
// the Rime giant raise their arms to the sky and bolts fall one after another, each on a mark laid shortly before it
// where Odin stands then (every second one on the thickest knot of his people), so the chain chases him and a moving
// player steps out of each. Deterministic (`hash01`); nothing saved. The pattern's steps are in `boss-patterns.ts`.
import { distance, type Point } from './geometry';
import { hash01 } from './numeric';
import { odinOf } from './odin-identity';
import type { Monster } from './person';
import type { TownState } from './town-state';

export const stormRules = {
  /** Odin within this many tiles for it to begin. */
  reach: 9,
  /** Bolts a cast: the Fragment's one, the Rime giant's chain, and its chain in its second phase. */
  bolts: { fragment: 1, rime: 5, rimeTwo: 6 },
  /** Seconds from the raise to the first bolt; the chain's even beat (quicker in the Rime giant's second phase); each
   * mark shows `marks` beats before its bolt, its edge closing on its middle at an even pace (a rhythm game's
   * approach). Odin walks 1.87 tiles a second on open ground, so a mark's radius takes him 0.53 s: within its 0.8 s. */
  raise: 1.0,
  every: 0.4,
  everyTwo: 0.33,
  marks: 2,
  radius: 1.0,
  /** A mark's offset off its aim, in tiles (from `least` to `least + spread`). */
  least: 0.15,
  spread: 0.45,
  /** A bolt against the slam: the Fragment's single bolt, and each of the Rime giant's chain (a whole chain about a
   * thrown rock and a half); no throw, a short stagger. */
  power: 0.45,
  chainPower: 0.25,
  stagger: 0.35,
  staggerPace: 0.35,
};
/** The beat of `beast`'s chain. */
export const stormBeat = (two: boolean): number => (two ? stormRules.everyTwo : stormRules.every);
/** How many bolts `beast` calls down. */
export const stormBolts = (rime: boolean, two: boolean): number =>
  rime ? (two ? stormRules.bolts.rimeTwo : stormRules.bolts.rime) : stormRules.bolts.fragment;
/** Where bolt `i` falls: by Odin as the mark is laid, every second one by `knot` (the thickest knot of his people)
 * when there is one, a little off by the seed. */
export function stormSpot(town: TownState, beast: Monster, turn: number, i: number, knot: Point | undefined): Point {
  const odin = odinOf(town), seed = town.world.seed(),
    base = i % 2 === 1 && knot && (!odin || distance(knot, odin.position) > 0.8) ? knot : odin?.position ?? beast.position,
    a = hash01(seed, beast.id * 64 + turn, i, 0x570a) * Math.PI * 2,
    d = stormRules.least + stormRules.spread * hash01(seed, beast.id * 64 + turn, i, 0x570b);
  return town.grid.nearestWalkable({ x: base.x + Math.cos(a) * d, y: base.y + Math.sin(a) * d });
}
