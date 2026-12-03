// A test that calls `town.fight` by hand starts a swing (`swing.ts`): this plays that swing to its contact, and a
// shot it looses (or a mend it throws) to where it lands, by moving the clock there and nothing else.
import type { Person } from '../../../packages/engine/src/person';
import { landShots, shotsInFlight, stepSwing } from '../../../packages/engine/src/swing';
import type { Town } from '../../../packages/engine/src/town';
import { landSwing, landWhereGoing } from '../../../packages/engine/src/town-tick';
import { healFlights, landHealFlights } from '../../../packages/engine/src/sprout-healing';

export function landBlow(town: Town, p: Person): void {
  const swing = p.swing;
  if (!swing || swing.landed !== null) return;
  town.time = Math.max(town.time, swing.contact);
  stepSwing(town, p, (who, s) => landSwing(town, who, s));
  // A healer's mend flies to the one it mends and mends it as it lands.
  const mends = healFlights(town).filter((f) => f.healer === p.id);
  if (mends.length) {
    town.time = Math.max(...mends.map((f) => f.lands));
    landHealFlights(town);
    return;
  }
  const shot = shotsInFlight(town).find((s) => s.shooter === p);
  if (!shot) return;
  town.time = shot.lands;
  landShots(town, landWhereGoing(town));
}
