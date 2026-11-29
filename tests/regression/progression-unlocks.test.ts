import { isMaterial } from '../../packages/content/src/midgard-palette';
import { describe, expect, it } from 'vitest';
import { Town } from '../../packages/engine/src/town';
import { Building } from '../../packages/engine/src/town-models';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog';
import { Tool, toolStructure } from '../../packages/engine/src/game-tools';
import { Activity, Calling, Monster, Role } from '../../packages/engine/src/person';
import { DungeonKind } from '../../packages/engine/src/world-types';
import { point } from '../../packages/engine/src/geometry';
import { decodeTown, encodeTown } from '../../packages/engine/src/save-game';
import { Boon, boon } from '../../packages/engine/src/gate-boons';
import { sealFloors, sealable } from '../../packages/engine/src/gate-seals';
import { towerVolley } from '../../packages/engine/src/progression-rules';
import { BUILDING_ASSETS } from '../../packages/content/src/assets';
import { decodeBuildingAsset } from '../../packages/native-renderer/src/building-asset';
import { toolAvailable } from '../../packages/engine/src/settlement-progression';

const added = [Structure.Watchtower, Structure.TrainingYard, Structure.Runestone];

function settlement(width = 32) {
  const town = new Town(5, width),
    camp = new Building(0, Structure.Camp, town.map().camp(), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.nextId = 1;
  town.foundSettlement(0);
  const gate = town.map().dungeons().findIndex((site) => site.kind !== DungeonKind.GiantHall);
  town.map().dungeons()[gate].discovered = true;
  return { town, camp, gate };
}
function facility(town: Town, kind: Structure, at = town.map().camp()): Building {
  const b = new Building(town.nextId++, kind, { ...at }, 0, 0);
  b.village = 0;
  town.placed.push(b);
  return b;
}
function worker(town: Town, job: Building) {
  const p = town.makePerson(Role.Resident, Calling.Settler, { ...job.center });
  p.job = job.id;
  town.folk.push(p);
  return p;
}

describe('new buildings', () => {
  it('are appended after the old catalog with tools, assets and growth chains intact', () => {
    expect(Structure.Watchtower).toBe(35);
    // The workbench came after these, appended so saved building kinds keep their numbers.
    expect(Structure.Workbench).toBe(38);
    expect(Structure.Foundry).toBe(39);
    expect(Structure.ChickenCoop).toBe(40);
    expect(Structure.Cowshed).toBe(41);
    expect(Structure.Campfire).toBe(42);
    expect(Structure.Count).toBe(43);
    expect(added.map((kind) => structureSpec(kind).name)).toEqual(['Watchtower', 'Training yard', 'Runestone']);
    expect(added.map((kind) => structureSpec(kind).jobs)).toEqual([0, 0, 0]);
    expect(structureSpec(Structure.Runestone).cost.stone).toBeGreaterThan(structureSpec(Structure.Runestone).cost.wood);
    for (let kind = 0; kind < Structure.Count; ++kind) {
      const next = structureSpec(kind).next;
      expect(next).toBeLessThanOrEqual(Structure.Count);
      expect([...added, Structure.Foundry]).not.toContain(next);
    }
    expect([Tool.Watchtower, Tool.TrainingYard, Tool.Runestone].map(toolStructure)).toEqual(added);
    expect(Tool.Runestone + 1).toBe(Tool.Workbench);
    expect(toolStructure(Tool.Workbench)).toBe(Structure.Workbench);
    expect(Tool.Workbench + 1).toBe(Tool.Foundry);
    expect(toolStructure(Tool.Foundry)).toBe(Structure.Foundry);
    expect(Tool.Foundry + 1).toBe(Tool.ChickenCoop);
    expect(toolStructure(Tool.ChickenCoop)).toBe(Structure.ChickenCoop);
    expect(Tool.ChickenCoop + 1).toBe(Tool.Cowshed);
    expect(toolStructure(Tool.Cowshed)).toBe(Structure.Cowshed);
    expect(Tool.Cowshed + 1).toBe(Tool.Campfire);
    expect(toolStructure(Tool.Campfire)).toBe(Structure.Campfire);
    expect(Tool.Campfire + 1).toBe(Tool.Count);
    for (const [key, id] of [
      ['Watchtower', 'watchtower'],
      ['TrainingYard', 'training-yard'],
      ['Runestone', 'runestone'],
      ['Foundry', 'foundry'],
      ['ChickenCoop', 'ranch'],
      ['Cowshed', 'cowshed'],
      ['Campfire', 'campfire'],
    ] as const) {
      const asset = decodeBuildingAsset(JSON.stringify(BUILDING_ASSETS[key]));
      expect(asset.id).toBe(id);
      expect(asset.footprint).toBe(structureSpec(Structure[key]).size);
      expect(asset.variants).toHaveLength(1);
      // The building art names materials of the one palette: no colour is written in an asset.
      for (const block of BUILDING_ASSETS[key].variants[0].blocks) {
        expect(isMaterial(block.wallMaterial) && isMaterial(block.roofMaterial)).toBe(true);
        expect(Object.keys(block).some((field) => /Lit|Shade|glass/.test(field))).toBe(false);
      }
    }
  });
  it('rejects removed and unknown tools and building commands', () => {
    const { town, camp } = settlement();
    for (const tool of [Tool.Count, Tool.Count + 1]) {
      expect(toolAvailable(town, tool)).toBe(false);
      expect(toolStructure(tool)).toBeUndefined();
    }
    for (const kind of [Structure.Count, Structure.Count + 1]) {
      expect(town.place(kind, camp.center, 0)).toBe(false);
    }
    expect(town.placed).toEqual([camp]);
  });
  it('place, build and survive a save', () => {
    const { town, camp } = settlement();
    town.scout(camp.center.x, camp.center.y, 30);
    for (const kind of added) {
      let spot = null;
      for (let r = 3; r < 14 && !spot; ++r)
        for (let a = 0; a < 16 && !spot; ++a) {
          const p = point(camp.center.x + r * Math.cos(a * 0.39), camp.center.y + r * Math.sin(a * 0.39));
          if (town.canPlace(kind, p, 0).ok) spot = p;
        }
      expect(spot, structureSpec(kind).name).not.toBeNull();
      expect(town.place(kind, spot!, 0)).toBe(true);
    }
    town.completeConstruction();
    for (const kind of added) expect(town.placed.find((b) => b.kind === kind)?.built()).toBe(true);
    const loaded = decodeTown(encodeTown(town), (map) => new Town(map, 32, true));
    expect(loaded.placed.map((b) => [b.kind, b.built()])).toEqual(town.placed.map((b) => [b.kind, b.built()]));
    expect(encodeTown(loaded)).toBe(encodeTown(town));
  });
});

describe('watchtower', () => {
  function raid() {
    const { town, camp } = settlement();
    town.days = 14;
    for (let i = 0; i < 4; ++i) {
      const beast = new Monster(town.nextMonster++, 0, camp.center);
      beast.raider = true;
      beast.health = beast.vigor = 100;
      town.beasts.push(beast);
    }
    const tower = facility(town, Structure.Watchtower, point(camp.center.x + 6, camp.center.y));
    for (const beast of town.beasts) beast.position = point(tower.center.x + 3, tower.center.y + 1);
    return { town, tower };
  }
  it('shoots raiders as soon as the tower is complete, with no worker', () => {
    const { town, tower } = raid(),
      before = town.beasts.map((b) => b.health);
    tower.progress = 0.9;
    town.defendSettlement(0.1);
    expect(town.beasts.map(b => b.health)).toEqual(before);
    tower.progress = 1;
    town.defendSettlement(0.1);
    const lost = before.reduce((sum, h, i) => sum + h - town.beasts[i].health, 0),
      might = boon(town, Boon.Bulwark) ? 1.5 : 1;
    expect(lost).toBeCloseTo(towerVolley.damage * might, 4);
    const shot = town.hits().at(-1)!;
    expect(shot).toMatchObject({ ranged: true, onPerson: false, person: -1, from: tower.center });
    // One arrow per pause.
    town.defendSettlement(0.1);
    expect(before.reduce((sum, h, i) => sum + h - town.beasts[i].health, 0)).toBeCloseTo(lost, 4);
    town.time += towerVolley.pause;
    town.defendSettlement(0.1);
    expect(before.reduce((sum, h, i) => sum + h - town.beasts[i].health, 0)).toBeCloseTo(lost * 2, 4);
  });
  it('reaches about nine tiles and ignores peaceful wildlife', () => {
    const { town, tower } = raid();
    for (const beast of town.beasts) beast.position = point(tower.center.x + towerVolley.reach + 0.5, tower.center.y);
    const before = town.beasts.map((b) => b.health);
    town.defendSettlement(0.1);
    expect(town.beasts.map((b) => b.health)).toEqual(before);
    for (const beast of town.beasts) beast.position = point(tower.center.x + towerVolley.reach - 0.5, tower.center.y);
    town.defendSettlement(0.1);
    expect(town.beasts.some((b, i) => b.health < before[i])).toBe(true);
  });
  it('shoots half again as hard with the Bulwark boon', () => {
    const { town, tower } = raid();
    const jotunheim = town
      .map()
      .dungeons()
      .findIndex((site, index) => {
        town.depth = town.map().dungeons().map((_, i) => (i === index ? sealFloors : 0));
        return sealable(site) && boon(town, Boon.Bulwark);
      });
    expect(jotunheim).toBeGreaterThanOrEqual(0);
    const might = 1.5,
      mark = town.beasts[0],
      before = mark.health;
    for (const beast of town.beasts.slice(1)) beast.position = point(0, 0);
    town.defendSettlement(0.1);
    expect(before - mark.health).toBeCloseTo(towerVolley.damage * might, 4);
  });
});

describe('military buildings without jobs', () => {
  it.each([Structure.Watchtower, Structure.TrainingYard])('frees old workers on load and keeps other jobs intact (%s)', kind => {
    const { town } = settlement(), school = facility(town, kind), old = worker(town, school);
    const wood = facility(town, Structure.Lumberyard), lumberjack = worker(town, wood);
    const arriving = worker(town, school);
    Object.assign(arriving, { job: -1, task: Activity.Working, activity: Activity.Moving, taskSite: school.id,
      target: -1, path: [school.door()], ordered: true });
    Object.assign(old, { task: Activity.Working, activity: Activity.Working, taskSite: school.id, target: school.id, inside: true });
    school.wanted = 1;
    expect(structureSpec(kind).jobs).toBe(0);
    expect(town.assignJob([lumberjack.id], school.id)).toBe(false);
    const loaded = decodeTown(encodeTown(town), map => new Town(map, 32, true));
    expect(loaded.person(old.id)).toMatchObject({ job: -1, task: Activity.Idle, activity: Activity.Idle, inside: false });
    expect(loaded.person(arriving.id)).toMatchObject({ task: Activity.Idle, activity: Activity.Idle, path: [], ordered: false });
    expect(loaded.building(school.id)).toMatchObject({ wanted: 0, workers: 0 });
    expect(loaded.person(lumberjack.id)?.job).toBe(wood.id);
    expect(loaded.setWorkers(school.id, 1)).toBe(false);
    loaded.staff();
    expect(loaded.building(school.id)?.workers).toBe(0);
  });
});



