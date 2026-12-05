import { Layer } from '../../engine/src/world-types';
import type { Point } from '../../engine/src/geometry';
import { region, type Sample } from './contours';
import { ShapeNode } from './paint';
import type { TerrainMap, TileRegion } from './render-types';

export interface GroundContourSnapshot {
  width: number;
  height: number;
  layers: Float32Array<ArrayBuffer>[];
  paths: Map<string, Float32Array<ArrayBuffer>>;
}

// Reuse pure contour geometry across the worker and game, or separate maps with the same scalar layers.
let previous: GroundContourSnapshot | undefined;

export function groundContourSnapshot(): GroundContourSnapshot | undefined {
  return previous;
}

export function useGroundContourSnapshot(snapshot: GroundContourSnapshot): void {
  previous = snapshot;
}

function sameLayer(a: Float32Array, b: Float32Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; ++i) if (a[i] !== b[i]) return false;
  return true;
}

/** Every region consists of closed straight-sided rings. A NaN pair separates successive rings. */
function pack(shape: ShapeNode): Float32Array<ArrayBuffer> {
  const points = new Float32Array(shape.commands.length * 2);
  let i = 0;
  for (const cmd of shape.commands) {
    points[i++] = cmd[0] === 'Z' ? NaN : cmd[1];
    points[i++] = cmd[0] === 'Z' ? NaN : cmd[2];
  }
  return points;
}

function unpack(points: Float32Array): ShapeNode {
  const shape = new ShapeNode();
  let start = true;
  for (let i = 0; i < points.length; i += 2) {
    const x = points[i],
      y = points[i + 1];
    if (Number.isNaN(x)) {
      shape.close();
      start = true;
    } else if (start) {
      shape.moveTo(x, y);
      start = false;
    } else shape.lineTo(x, y);
  }
  return shape;
}

// While set, a contour not yet kept is only noted as a job and drawn empty (`contourJobs`).
let planned: Map<string, () => void> | null = null;
/**
 * The contours of the whole map that `paint` would make and none has kept yet, each one job to run on its own, so a
 * first drawing can make them a few a frame; what `paint` draws meanwhile is thrown away.
 */
export function contourJobs(paint: () => void): (() => void)[] {
  planned = new Map();
  try {
    paint();
    return [...planned.values()];
  } finally {
    planned = null;
  }
}

export function groundContours(map: TerrainMap, area?: TileRegion) {
  let paths: GroundContourSnapshot['paths'] | undefined;
  if (!area && map.layer) {
    const layers: Float32Array[] = [],
      snapshot = previous;
    for (let i = 0; i < Layer.Count; ++i) layers.push(map.layer(i));
    if (
      snapshot &&
      snapshot.width === map.width() &&
      snapshot.height === map.height() &&
      layers.every((data, i) => sameLayer(data, snapshot.layers[i]))
    )
      paths = snapshot.paths;
    else {
      paths = new Map();
      previous = { width: map.width(), height: map.height(), layers: layers.map((a) => a.slice()), paths };
    }
  }
  const contour = (name: string, sample: Sample, margin = 0, shift?: Point, zone = area): ShapeNode => {
    const key = zone ? `${name}@${zone.left},${zone.top},${zone.right},${zone.bottom}` : name;
    if (planned && paths) {
      const kept = paths;
      if (!kept.has(key) && !planned.has(key))
        planned.set(key, () => void (kept.has(key) || kept.set(key, pack(region(map, margin, sample, shift, zone)))));
      return new ShapeNode();
    }
    const saved = paths?.get(key);
    if (saved) return unpack(saved);
    const shape = region(map, margin, sample, shift, zone);
    paths?.set(key, pack(shape));
    return shape;
  };
  // The same key denotes the same complete scalar fields across independent maps.
  return Object.assign(contour, { cacheKey: paths as object | undefined });
}
