import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { Season } from '../../packages/engine/src/town-models';
import { AnimalKind } from '../../packages/engine/src/person';
import { Saga, sagaState, sealFloors, sealProgress } from '../../packages/engine/src/gate-seals';
import { newOdinTown } from '../../packages/engine/src/odin-player';

describe('saga end states', () => {
  it('is won when every gate is sealed', () => {
    const town = newOdinTown(5);
    expect(sagaState(town)).toBe(Saga.Playing);
    town.depth = town.map().dungeons().map(() => sealFloors);
    expect(sealProgress(town).sealed).toBe(sealProgress(town).total);
    expect(sealProgress(town).total).toBeGreaterThan(0);
    expect(sagaState(town)).toBe(Saga.Victory);
  });
});



describe('winter scarcity', () => {
  it('stocks fewer animals in winter and restocks one of each kind a day', () => {
    const summer = new Town(5, 64);
    summer.populateWildlife();
    const full = summer.wildlife().length;
    const winter = new Town(5, 64);
    winter.days = 45;
    expect(winter.calendar().season).toBe(Season.Winter);
    winter.populateWildlife();
    expect(winter.wildlife().length).toBeLessThan(full);
    summer.animals = [];
    summer.days = 1;
    summer.populateWildlife();
    expect(summer.wildlife().length).toBeLessThanOrEqual(6);
    expect(summer.wildlife().length).toBeGreaterThan(0);
  });
});

describe('sleeping animals', () => {
  it('keeps herd animals still at night, wakes them when struck and lets wolves prowl', () => {
    const town = new Town(5, 64);
    town.populateWildlife();
    const cow = town.wildlife().find((animal) => animal.animal === AnimalKind.Cow)!,
      wolf = town.wildlife().find((animal) => animal.animal === AnimalKind.Wolf)!;
    town.editHour(12);
    expect(town.animalAsleep(cow)).toBe(false);
    town.editHour(1);
    expect(town.climate().night).toBeGreaterThan(0.6);
    expect(town.animalAsleep(cow)).toBe(true);
    expect(town.animalAsleep(wolf)).toBe(false);
    cow.path = [{ x: cow.position.x + 1, y: cow.position.y }];
    const at = { ...cow.position };
    cow.ready = 0;
    for (let i = 0; i < 50; ++i) {
      town.time += 0.2;
      town.stirWildlife(0.2);
    }
    expect(cow.position).toEqual(at);
    expect(cow.path).toHaveLength(0);
    cow.angry = true;
    expect(town.animalAsleep(cow)).toBe(false);
  });
});
