import { expect, it, vi } from 'vitest';
import { Activity, Calling, Person, Race, Role } from '../../packages/engine/src/person';
import { point } from '../../packages/engine/src/geometry';
import { dispatchWork, type GameCommandApp } from '../../apps/web/src/native/game-commands';

function fixture() {
  const people = Array.from(
    { length: 4 },
    (_, id) => new Person(id, `Person ${id}`, Role.Resident, Calling.Settler, Race.Human, 5, point(10, 10)),
  );
  people[1].stressRecovery = true;
  people[2].faction = 9;
  people[3].role = Role.Guest;
  const town = {
    person: (id: number) => people.find((p) => p.id === id) ?? null,
    building: vi.fn(() => null),
    roads: () => ({ road: () => null }),
    constructionMaterials: () => null,
  };
  const app = { town, status: '', workSerial: 1n, cue: vi.fn(), cues: [] } as unknown as GameCommandApp;
  return { app, town, people };
}

it('retires queued work on orphaned neutral roads without relying on a surviving Camp', () => {
  const { app, town, people } = fixture();
  const road = { id: 11, faction: 2, village: -1, built: 0, paving: -1, wear: 0 };
  app.town.roads = () => ({ road: () => road }) as any;
  app.town.clock = () => 1;
  app.town.people = () => people;
  app.town.roadWorkPosition = () => point(12, 12);
  app.town.person(0)!.inventory[0] = { item: 'camp-shovel', quantity: 1 };
  app.town.orderRoadwork = vi.fn(() => true);
  app.workQueue = [{ activity: Activity.Roadwork, target: road.id, serial: 1n }];
  dispatchWork.call(app, true);
  expect(app.workQueue).toEqual([]);
  expect(app.town.orderRoadwork).not.toHaveBeenCalled();
  road.faction = 0;
  app.workQueue = [{ activity: Activity.Roadwork, target: road.id, serial: 1n }];
  dispatchWork.call(app, true);
  expect(app.town.orderRoadwork).toHaveBeenCalledWith([0], road.id);
});
