import type { Point } from './geometry';

/** Walking distance to one resident's tile from every tile of the world beyond a gate. */
export interface FlowField {
  cell: number;
  at: number;
  distance: Float64Array;
}
/** Short-lived fight bookkeeping; never saved, safely empty after a load. */
export class CombatState {
  /** Last enemy contact involving the player's settlement. */
  lastEngagedAt = -Infinity;
  /** What struck each downed resident down, for their record. */
  downedBy = new Map<number, string>();
  /** Resident who dealt a creature its killing blow, until the kill is counted. */
  slayers = new Map<number, number>();
  /** Clock time each guardian may next wind up its slam. */
  slamAt = new Map<number, number>();
  /** Where each winding-up guardian's slam will land. */
  slamCenter = new Map<number, Point>();
  /** Routes to each resident beyond a gate, shared by every monster hunting them. */
  flows = new Map<number, FlowField>();
  /** Clock time each hunting monster next looks for its way again, and whether it saw its prey in the open. */
  steering = new Map<number, { at: number; direct: boolean }>();
  /** Clock time each den was last struck. */
  struckAt = new Map<number, number>();
  /** Share of a hoard the kills on this floor have earned but not yet paid out. */
  spoils = 0;
  /** Where the floor fell, for the brood break. */
  breakAt: Point | null = null;
  /** Clock time the gate ends an expedition whose whole party is down or dead; -1 while someone stands. */
  lostAt = -1;
  /** Clear short-lived effects on a slain creature or on a defender reclaimed by its dungeon. */
  forgetCreature(id: number): void {
    this.slayers.delete(id);
    this.slamAt.delete(id);
    this.slamCenter.delete(id);
    this.steering.delete(id);
    this.struckAt.delete(id);
  }
}
