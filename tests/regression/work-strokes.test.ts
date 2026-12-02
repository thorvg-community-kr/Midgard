import { describe, expect, it } from 'vitest';
import type { ThorVGNamespace } from '@thorvg/webcanvas';
import { Resources, Structure } from '../../packages/engine/src/building-catalog';
import { distance, point } from '../../packages/engine/src/geometry';
import { Activity, TreeWorkKind, type Person } from '../../packages/engine/src/person';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import { Town } from '../../packages/engine/src/town';
import { Building } from '../../packages/engine/src/town-models';
import { activeWorkStroke } from '../../packages/engine/src/work-stroke';
import { WorldMap } from '../../packages/engine/src/world-map';
import { Layer, Terrain } from '../../packages/engine/src/world-types';
import { SceneNode } from '../../packages/native-renderer/src/paint';
import { cuePhase } from '../../packages/native-renderer/src/sprout-skeleton';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { moveSprout } from '../../packages/native-renderer/src/world-sprouts';

const dt = 1 / 60;
const drawingSpan = Math.ceil(60 / 24) * dt;

function meadow() {
  const map = WorldMap.generate(5, 48, 40);
  map.ymir = map.fire = null;
  map.stream = { path: [], width: [] };
  map.sites = [];
  for (const layer of map.layers) layer.fill(.4);
  map.layer(Layer.Land).fill(1);
  map.layer(Layer.Ridge).fill(-1);
  for (const tile of map.tiles)
    Object.assign(tile, { terrain: Terrain.Grass, trees: 0, wild: 0, revealed: true, dungeon: -1 });
  const town = new Town(map, 48);
  town.wildlifeDay = 0;
  town.placed.push(new Building(0, Structure.Camp, point(12, 20), 0, 0));
  town.nextId = 1;
  town.foundSettlement(0);
  Object.assign(town.stock(), new Resources(1000, 1000, 1000, 1000, 1000, 1000));
  town.editHour(9);
  town.tick(0);
  const state = new WorldRendererState({} as ThorVGNamespace);
  state.sceneView = true;
  state.view.zoom = 4;
  state.rows = Array.from({ length: 256 }, () => new SceneNode());
  const view = { x: -100, y: -100, w: 200, h: 200 };
  const draw = (p: Person) => {
    moveSprout(state, town, p, town.clock(), view, state.rows.length, undefined);
    return state.sprouts.get(p.id)!;
  };
  const step = () => town.advance(dt, dt);
  return { town, draw, step };
}

describe('work plays through its recovery keys', () => {
  it('plants a road crew for each full stroke and lays the road at the contacts', () => {
    const { town, draw, step } = meadow();
    const workers = [-.2, 0, .2].map(dy => makeSprout(town, TreeSpecies.GreenFir, point(13.6, 20 + dy)));
    expect(town.buildRoad([sharpAnchor(point(13.2, 20)), sharpAnchor(point(20, 20))])).toBe(true);
    const road = town.roads().roads()[0];
    expect(town.orderRoadwork(workers.map(p => p.id), road.id)).toBe(true);
    const seen = new Map<number, { started: number; position: Person['position']; phase: number; nearEnd: number }>();
    const pending = new Map<number, number>();
    let serial = 0n, hits = 0, finished = 0;
    for (let i = 0; i < 45 * 60; i++) {
      const before = road.built;
      step();
      const contacts = town.treeEvents().filter(event => event.serial >= serial && event.kind === TreeWorkKind.Hammer);
      serial = town.nextTreeEvent;
      if (road.built > before) expect(contacts.length).toBeGreaterThan(0);
      for (const p of workers) {
        const sprite = draw(p), stroke = activeWorkStroke(p, town.clock()), previous = seen.get(p.id);
        if (previous && (!stroke || previous.started !== stroke.start)) {
          expect(previous.phase).toBeGreaterThanOrEqual(previous.nearEnd - 1e-5);
          ++finished;
        }
        if (!stroke) {
          seen.delete(p.id);
          continue;
        }
        if (town.clock() - stroke.start >= drawingSpan) expect(sprite.clip).toBe('dig');
        if (previous?.started === stroke.start) expect(p.position).toEqual(previous.position);
        const nearEnd = 1 - drawingSpan * (1 - cuePhase('dig')) / (stroke.end - stroke.contact);
        seen.set(p.id, { started: stroke.start, position: { ...p.position }, phase: sprite.pose.phase, nearEnd });
        for (const contact of contacts.filter(event => event.person === p.id)) {
          expect(contact.at).toBe(stroke.contact);
          pending.set(p.id, contact.at);
          ++hits;
        }
        const impact = pending.get(p.id);
        if (impact !== undefined) {
          expect(town.clock() - impact).toBeLessThan(drawingSpan + 1e-6);
          if (sprite.sampledAt! >= impact) {
            expect(sprite.pose.phase).toBeCloseTo(cuePhase('dig'), 4);
            pending.delete(p.id);
          }
        }
      }
      if (road.built >= 1 && seen.size === 0) break;
    }
    expect(road.built).toBe(1);
    expect(hits).toBeGreaterThan(10);
    expect(pending.size).toBe(0);
    expect(finished).toBeGreaterThanOrEqual(hits);
  });

  it('finishes the hammer stroke after a move was ordered and the building completes on contact', () => {
    const { town, draw, step } = meadow();
    const builder = makeSprout(town, TreeSpecies.GreenFir, point(18, 21));
    const site = new Building(town.nextId++, Structure.Tent, point(18, 18), 0, 0);
    site.progress = .999;
    town.placed.push(site);
    ++town.changes;
    expect(town.orderBuild([builder.id], site.id)).toBe(true);
    for (let i = 0; i < 300 && !builder.workStroke; i++) { step(); draw(builder); }
    const stroke = builder.workStroke!;
    expect(stroke?.activity).toBe(Activity.Building);
    const planted = { ...builder.position };
    expect(town.moveOrder([builder.id], point(24, 23), false)).toBe(true);
    let clip = '', phase = 0, sawContact = false;
    for (let i = 0; i < 90; i++) {
      step();
      const shown = draw(builder);
      if (!activeWorkStroke(builder, town.clock())) break;
      expect(builder.position).toEqual(planted);
      if (town.clock() - stroke.start >= drawingSpan) expect(shown.clip).toBe('hammer');
      expect(site.built()).toBe(town.clock() >= stroke.contact - 1e-6);
      if (site.built()) sawContact = true;
      clip = shown.clip;
      phase = shown.pose.phase;
    }
    expect(sawContact).toBe(true);
    expect(clip).toBe('hammer');
    expect(phase).toBeGreaterThanOrEqual(1 - drawingSpan * (1 - cuePhase('hammer')) / (stroke.end - stroke.contact) - 1e-5);
    expect(distance(builder.position, planted)).toBeGreaterThan(0);
    for (let i = 0; i < 3 && draw(builder).clip !== 'walk'; ++i) step();
    expect(draw(builder).clip).toBe('walk');
  });

  it('shows the axe follow-through before collecting the wood it just struck', () => {
    const { town, draw, step } = meadow();
    town.stock().wood = 0;
    const child = makeSprout(town, TreeSpecies.GreenFir, point(18, 20));
    const cell = 20 * town.world.width() + 20;
    town.world.tiles[cell].trees = 1;
    expect(town.orderChop([child.id], cell)).toBe(true);
    for (let i = 0; i < 20 * 60 && !child.carrying; i++) { step(); draw(child); }
    expect(child.carrying).toBe(1);
    expect(child.activity).toBe(Activity.Collecting);
    const stroke = activeWorkStroke(child, town.clock());
    expect(stroke?.activity).toBe(Activity.Felling);
    expect(draw(child).clip).toBe('axe');
    let phase = 0;
    for (let i = 0; i < 80; i++) {
      step();
      const shown = draw(child);
      if (!activeWorkStroke(child, town.clock())) break;
      expect(shown.clip).toBe('axe');
      phase = shown.pose.phase;
    }
    expect(phase).toBeGreaterThanOrEqual(1 - drawingSpan * (1 - cuePhase('axe')) / (stroke!.end - stroke!.contact) - 1e-5);
    for (let i = 0; i < 3 && draw(child).clip !== 'kneel'; ++i) step();
    expect(draw(child).clip).toBe('kneel');
  });
});
