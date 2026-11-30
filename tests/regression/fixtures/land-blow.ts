// A test that calls `town.fight` by hand starts a swing (`swing.ts`): this plays that swing to its contact, and a
// shot it looses to where it lands, by moving the clock there and nothing else.
import type { Person } from '../../../packages/engine/src/person';
import { landShots, shotsInFlight, stepSwing } from '../../../packages/engine/src/swing';
import type { Town } from '../../../packages/engine/src/town';
import { landSwing, landWhereGoing } from '../../../packages/engine/src/town-tick';

export function landBlow(town: Town, p: Person): void {
  const swing = p.swing;
  if (!swing || swing.landed !== null) return;
  town.time = Math.max(town.time, swing.contact);
  stepSwing(town, p, (who, s) => landSwing(town, who, s));
  const shot = shotsInFlight(town).find((s) => s.shooter === p);
  if (!shot) return;
  town.time = shot.lands;
  landShots(town, landWhereGoing(town));
}
