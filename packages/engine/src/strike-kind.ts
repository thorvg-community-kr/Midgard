// How an ordinary blow lands: the weapon in hand decides.
export enum StrikeKind {
  /** One target. */
  Single,
  /** A sweep that also catches enemies beside the target. */
  Cleave,
  /** A heavy blow on one target that staggers it. */
  Crush,
  /** A shot that flies on through enemies behind the target. */
  Pierce,
  /** A bolt that bursts on its target and catches those around it. */
  Splash,
  /** A bolt that leaps through separated targets. */
  Chain,
}
export interface StrikeSpec {
  kind: StrikeKind;
  /** Tiles from the last target reached by the strike. */
  reach: number;
  /** Share of the damage the other enemies take. */
  share: number;
  /** Most enemies one blow can hurt, the target included. */
  most: number;
  /** Seconds a Crush delays its target's next bite. */
  stagger: number;
}
const single: StrikeSpec = { kind: StrikeKind.Single, reach: 0, share: 0, most: 1, stagger: 0 };
const byShape: Record<string, StrikeSpec> = {
  mace: { kind: StrikeKind.Crush, reach: 0, share: 0, most: 1, stagger: 0.8 },
  staff: { kind: StrikeKind.Splash, reach: 0.9, share: 0.5, most: 4, stagger: 0 },
};
const trained: Record<string, StrikeSpec> = {
  sword: { kind: StrikeKind.Cleave, reach: 0.65, share: 0.4, most: 2, stagger: 0 },
  axe: { kind: StrikeKind.Cleave, reach: 0.8, share: 0.55, most: 3, stagger: 0 },
  spear: { kind: StrikeKind.Pierce, reach: 0.95, share: 0.55, most: 3, stagger: 0 },
  mace: { ...byShape.mace, reach: 0.7, share: 0.45, most: 3 },
};
export const chainStrike: StrikeSpec = { kind: StrikeKind.Chain, reach: 1.8, share: 0.55, most: 3, stagger: 0 };
export function strikeOf(visual: string | null | undefined, swept = false): StrikeSpec {
  if (!visual) return single;
  return (swept ? trained[visual] : undefined) ?? byShape[visual] ?? single;
}
