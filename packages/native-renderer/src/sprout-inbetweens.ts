import permitted from './assets/sprout-tweens.json';
import { address, betweenGuides, guideAt, intervals, type Address } from './sprout-drawings';
import { drawGuide, drawTransfer, type Costume } from './sprout-ink-drawing';
import { lerp, tweenContour, type Drawing } from './sprout-curves';
import type { Exposure } from './sprout-skeleton';
export function drawnKey(track: string, i: number, opposite: boolean, c: Costume): Drawing {
  return drawGuide(guideAt(track, intervals(track)[i], opposite), track, c);
}
export function tween(a: Drawing, b: Drawing, t: number): Drawing {
  return {
    // The eye and ear are registration marks. Keep their geometry on the shared
    // affine head. Outer inks use the same subpixel edge allowance as the cloth.
    parts: a.parts.map((part, i) => {
      const next = b.parts[i].path;
      const path = part.name === 'eye' || part.name === 'ear'
        ? part.path.map((v,j) => v + (next[j]-v)*t)
        : tweenContour(part.path,next,t);
      return { ...part, path };
    }),
    marks: Object.fromEntries(Object.entries(a.marks).map(([k,v]) => [k,lerp(v,b.marks[k],t)])),
  };
}
const approved: Record<string, readonly number[]> = permitted;
export function exposure(p: Exposure, c: Costume, track = p.clip): Address {
  const a = address(p, track);
  // The audit admits a cubic tween only when every cast member keeps its winding,
  // both grips and the registered key silhouettes. Faster passages hold their drawing.
  const compatible = approved[track]?.includes(a.index) || approved[track + '|' + (c.item ?? 'bare')]?.includes(a.index);
  a.t = compatible ? Math.round(a.t * 3) / 3 : 0;
  return a;
}
export function drawingAt(a: Address, c: Costume): Drawing {
  const current = drawnKey(a.track, a.index, a.opposite, c);
  if (!a.t)
    return current;
  return tween(current, drawnKey(a.track, a.next, a.next === 0 ? !a.opposite : a.opposite, c), a.t);
}

function registration(a: Address) {
  const times = intervals(a.track), g = guideAt(a.track, times[a.index], a.opposite);
  if (!a.t) return g;
  const next = guideAt(a.track, times[a.next], a.next === 0 ? !a.opposite : a.opposite);
  const passing = betweenGuides(g, next, a.t);
  passing.released = a.t < .5 ? g.released : next.released;
  return passing;
}
export function changeDrawing(old: Address, next: Address, c: Costume, fraction: number): Drawing {
  return drawTransfer(registration(old), old.track, registration(next), next.track, c, fraction);
}
