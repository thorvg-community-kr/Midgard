// Týr's presence (`aesir-heroes.ts`): tree children near him strike harder. A leaf module, read by each blow
// (`blowStrength` in `town-monsters.ts`), so it imports nothing. Kept in memory only.
import type { Point } from './geometry';
import type { Person } from './person';

interface Aura {
  at: Point;
  reach: number;
  boost: number;
}
const auras = new WeakMap<object, Aura>();
export function setAura(town: object, aura: Aura | null): void {
  if (aura) auras.set(town, aura);
  else auras.delete(town);
}
/** The factor on a tree child's blow: Týr's boost within his reach, else 1. */
export function auraBlow(town: object, p: Person): number {
  const aura = auras.get(town);
  if (!aura || !p.unitStats) return 1;
  const dx = p.position.x - aura.at.x, dy = p.position.y - aura.at.y;
  return dx * dx + dy * dy <= aura.reach * aura.reach ? aura.boost : 1;
}
