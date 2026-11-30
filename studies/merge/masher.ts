// The player's hand while mashing (`odin-mash.ts`): `rate` presses a second on what Odin stands by: the tree he gives
// life first, then a site or a road in reach, then (with little wood) a tree to fell. Used beside the scripted player
// of `studies/play` in the headless runs and in the real app.
import { actOn, actsInReach, performAct, type OdinAct } from '../../packages/engine/src/odin-act';
import { mashes } from '../../packages/engine/src/odin-mash';
import { odinOf } from '../../packages/engine/src/odin-identity';
import { distance } from '../../packages/engine/src/geometry';
import type { Town } from '../../packages/engine/src/town';

export interface Hand { step(dt: number): void; pressed: number }
export function startHand(town: Town, rate: number): Hand {
  let budget = 0;
  const hand: Hand = {
    pressed: 0,
    step(dt: number) {
      const odin = odinOf(town);
      if (!odin || odin.downedAt >= 0 || rate <= 0) return;
      budget = Math.min(2, budget + rate * dt);
      while (budget >= 1) {
        budget -= 1;
        const act = target(town);
        if (!act) return;
        performAct(town, act);
        ++hand.pressed;
      }
    },
  };
  return hand;
}
function target(town: Town): OdinAct | null {
  const odin = odinOf(town)!;
  if (town.giving) {
    const act = actOn(town, 'tree', town.giving.cell);
    return act?.kind === 'wake' && town.giving.since >= 0 ? act : null;
  }
  if (odin.moving()) return null;
  const near = actsInReach(town).filter((a) => mashes(a.kind) && a.kind !== 'wake' && distance(a.at, odin.position) <= (a.kind === "build" ? 3 : 1.8));
  return near.find((a) => a.kind === 'build' || a.kind === 'dig') ??
    (town.stock().wood < 10 ? near.find((a) => a.kind === 'fell') ?? null : null);
}
