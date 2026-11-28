import { expect, it, vi } from 'vitest';
import { Structure } from '../../packages/engine/src/building-catalog';
import { point } from '../../packages/engine/src/geometry';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { Town } from '../../packages/engine/src/town';
import { WorkEfficiency } from '../../packages/engine/src/work-efficiency';
import * as placement from '../../apps/web/src/native/title-placement';
import { OrderLedger } from '../../apps/web/src/native/title-orders';
import { type TitleContext } from '../../apps/web/src/native/title-roster';
import { planSettlement } from '../../apps/web/src/native/title-settlement-plan';
import { Traffic } from '../../apps/web/src/native/title-traffic';

it.each(['finishes', 'is removed', 'is ruined'])('surveys the workbench again when the street it waited for %s', change => {
  const town = new Town(5, 64), camp = town.map().camp(), kind = Structure.Workbench;
  expect(town.place(Structure.Camp, camp, 0)).toBe(true);
  town.completeConstruction();
  expect(town.buildRoad(placement.firstRoad(town, 5)!)).toBe(true);
  town.completeConstruction();
  const id = town.network.add([point(4, 4), point(7, 4)].map(sharpAnchor), 0);
  const ctx: TitleContext = { town, seed: 5, step: 0, ledger: new OrderLedger(), free: [], party: new Set(),
    later: new Map(), staffed: new Map(), plotRoads: new Map(), efficiency: new WorkEfficiency(town), traffic: new Traffic() };
  const plots = new Map<boolean, ReturnType<Town['fit']>>();
  for (let r = 2; r <= 10 && plots.size < 2; r += 0.5)
    for (let i = 0; i < 16; ++i) {
      const spot = town.fit(kind, point(camp.x + r * Math.cos(i * Math.PI / 8), camp.y + r * Math.sin(i * Math.PI / 8)), 0);
      if (town.canPlace(kind, spot.center, spot.angle).ok) plots.set(placement.besideRoad(town, kind, spot), spot);
    }
  expect(plots.size).toBe(2);
  const original = placement.plotFor;
  const survey = vi.spyOn(placement, 'plotFor').mockImplementation((t, k, ...rest) => {
    if (k !== kind) return original(t, k, ...rest);
    const street = town.network.road(id);
    return plots.get(!street || street.built >= 1 || street.wear >= 1)!;
  });
  try {
    planSettlement(ctx);
    expect(ctx.plotRoads.get(kind)).toBe(id);
    // Another crew can still be laying its own street when this building gets a fresh survey.
    town.network.add([point(4, 7), point(7, 7)].map(sharpAnchor), 0);
    const attempts = survey.mock.calls.filter(([, k]) => k === kind).length;
    expect(attempts).toBeGreaterThan(0);
    for (let turn = 0; turn < 3; ++turn) { ++ctx.step; planSettlement(ctx); }
    expect(survey.mock.calls.filter(([, k]) => k === kind)).toHaveLength(attempts);
    if (change === 'finishes') town.network.road(id)!.built = 1;
    else if (change === 'is ruined') town.network.road(id)!.wear = 1;
    else town.network.remove(id);
    town.roadChanged();
    ++ctx.step;
    planSettlement(ctx);
    expect(town.buildings().some(b => b.kind === kind)).toBe(true);
    expect(ctx.plotRoads.has(kind)).toBe(false);
  } finally {
    survey.mockRestore();
  }
});
