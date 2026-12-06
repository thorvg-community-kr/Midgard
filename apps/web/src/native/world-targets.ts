import { deedsOf } from '../../../../packages/engine/src/unit-deeds';
import { varietyNames, varietyOf, workerVarietyNames, workerVarietyOf } from '../../../../packages/engine/src/kind-varieties';
import { heldInHand } from '../../../../packages/engine/src/sprout-gear';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { placeNameOn, thoughtName } from '../../../../packages/engine/src/thought-names';
import { harvestName, harvestProduct } from '../../../../packages/engine/src/harvest-material';
import type { GameCommandApp } from './game-commands';
import type { Point } from '../../../../packages/engine/src/geometry';
import { structureSpec } from '../../../../packages/engine/src/building-catalog';
import { animalSpec } from '../../../../packages/engine/src/wildlife';
import type { SelectionBounds } from '../../../../packages/native-renderer/src/selection-marker';
import {
  worldObjectKey as targetKey,
  type WorldObjectRef,
  type WorldHit,
  type SelectionGeometry,
} from '../../../../packages/native-renderer/src/world-picking-types';
export type {
  WorldObjectRef,
  WorldObjectKind,
} from '../../../../packages/native-renderer/src/world-picking-types';

export interface WorldTarget extends WorldObjectRef {
  key: string;
  name: string;
  bounds: SelectionBounds;
  geometry: SelectionGeometry;
}
export { targetKey };
const reference = (hit: WorldObjectRef): WorldObjectRef => ({
  kind: hit.kind,
  id: hit.id,
  ...(hit.instanceIndex === undefined ? {} : { instanceIndex: hit.instanceIndex }),
});

/** Rendering consumes the last presented hit; it never asks native paints to update or hit-test. */
export function cachedWorldHit(app: GameCommandApp, screen: Point = app.mouse): WorldHit | null {
  const cached = app.hoveredWorldTarget;
  if (
    !cached ||
    cached.screen.x !== screen.x ||
    cached.screen.y !== screen.y ||
    screen.x < 0 ||
    screen.y < 0 ||
    app.context.controlAt(screen.x, screen.y)
  )
    return null;
  return cached.hit;
}
/** Call only from pointer events or after the host has presented and synchronized the canvas. */
export function refreshHoveredTarget(app: GameCommandApp): void {
  const screen = { ...app.mouse };
  app.hoveredWorldTarget = {
    screen,
    hit:
      screen.x < 0 || screen.y < 0 || app.context.controlAt(screen.x, screen.y)
        ? null
        : app.renderer.pick(screen),
  };
}

export function worldTarget(app: GameCommandApp, ref: WorldObjectRef): WorldTarget | null {
  const geometry = app.renderer.selectionGeometry(ref);
  if (!geometry) return null;
  const town = app.town;
  let name: string | undefined;
  switch (ref.kind) {
    case 'person':
      name = town.person(ref.id)?.name;
      // A tree child is told by what it holds.
      {
        const p = town.person(ref.id),
          held = p && isSprout(p) ? heldInHand(p) : null;
        // A mage or an archer is named by the variety it was born as (`kind-varieties.ts`).
        const variety = p && isSprout(p) ? varietyOf(town, p) : null;
        if (variety) name = varietyNames[variety];
        const worker = p && isSprout(p) ? workerVarietyOf(p) : null;
        if (worker) name = workerVarietyNames[worker];
        if (held) name = `${name}: ${held.name}`;
        // What it has felled, so a veteran is told apart (`unit-deeds.ts`).
        const felled = p && isSprout(p) ? deedsOf(town, p.id)?.all.felled ?? 0 : 0;
        if (felled > 0) name = `${name} · ${felled} felled`;
      }
      break;
    case 'building': {
      const building = town.building(ref.id);
      if (building) name = structureSpec(building.kind).name;
      break;
    }
    case 'animal': {
      const animal = town.creature(ref.id);
      if (animal?.animal !== null && animal?.animal !== undefined) name = animalSpec(animal.animal).name;
      break;
    }
    case 'monster': {
      const monster = town.creature(ref.id);
      if (monster) {
        const kind = thoughtName(town.map().dungeons(), monster, town);
        // Monsters grow by number and rank, never by level, so none is shown.
        name = kind;
      }
      break;
    }
    case 'tree':
    case 'rock': {
      const map = town.map(), x = ref.id % map.width(), y = Math.floor(ref.id / map.width());
      if (map.inside(x, y)) name = harvestName(harvestProduct(map, x, y, ref.kind === 'rock'), ref.kind === 'rock' && ref.id === map.basaltCell);
      break;
    }
    case 'dungeon':
      name = placeNameOn(town.map(), ref.id) || undefined;
      break;
    case 'road': {
      const road = town.roads().road(ref.id);
      if (road) name = road.paving >= 0 ? 'Paving' : road.built < 1 ? 'Road construction' : 'Road';
      break;
    }
    case 'field':
      if (town.field(ref.id)) name = 'Field';
      break;
    case 'landmark':
      name = ['The World Tree', 'Fire Mountain', 'Hvergelmir', 'Thor'][ref.id];
      break;
  }
  return name ? { ...ref, key: targetKey(ref), name, bounds: geometry.bounds, geometry } : null;
}

export function hoveredTarget(app: GameCommandApp): WorldObjectRef | null {
  const hit = cachedWorldHit(app);
  return hit ? reference(hit) : null;
}
