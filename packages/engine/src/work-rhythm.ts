// A merged worker's rhythm (`kind-skills.ts`): for a moment its strokes count several times. Kept apart and import-free
// because `workEfficiency` in `equipment.ts` reads it and sits low in the engine's imports. In memory only.
const rhythms = new WeakMap<object, { factor: number; building: boolean }>();
/** Sets `p`'s rhythm (a factor on its work), for felling and mining, and for building too when `building`. */
export function setRhythm(p: object, factor: number, building: boolean): void {
  if (factor === 1) rhythms.delete(p);
  else rhythms.set(p, { factor, building });
}
/** The factor on `p`'s work of `kind` now. */
export function rhythmOf(p: object, kind: string): number {
  const r = rhythms.get(p);
  if (!r) return 1;
  return kind === 'woodcutting' || kind === 'mining' || (r.building && kind === 'construction') ? r.factor : 1;
}
