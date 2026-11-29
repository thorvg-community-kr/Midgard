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
}
export interface StrikeSpec {
  kind: StrikeKind;
  /** Tiles around the target reached by a magical splash. */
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
/** Only a staff's magic splashes. A mace also staggers the enemy it strikes. */
export const strikeOf = (visual: string | null | undefined): StrikeSpec => (visual && byShape[visual]) || single;
