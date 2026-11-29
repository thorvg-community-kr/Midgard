// What the behaviour of tree children and Odin keeps between ticks. Nothing here is saved: a load derives a unit's
// state from the band (itself found again from who holds), and loads lying on the ground go to the stores in a save.
import type { Product } from './building-catalog';
import type { Point } from './geometry';
import type { ActKind } from './odin-act';

export const behaviourRules = {
  /** Tiles within which an idle unit at the base picks up a load lying on the ground. */
  gleanReach: 6,
  /** Seconds between a forager's looks for work when it found none. */
  lookAgain: 0.1,
};
/** The states of a tree child. Residents of a game with residents have none: they keep their own scheduler. */
export enum Mode {
  /** At the base: building, gathering, hauling by the settlement's scheduler. */
  Work,
  /** Walking to a load lying on the ground that it has claimed, to pick it up. */
  Glean,
  /** Of the band, coming after Odin or standing round him while he has only just stopped. */
  Follow,
  /** Of the band while it keeps its ground (Odin within it, no monster near): working what lies at hand there. */
  Forage,
  /** Of a posted band: holding its place. */
  Hold,
  /** Fighting a foe that came near. */
  Fight,
}
/** A load put down on the ground: one product, where it lies. */
export interface GroundLoad {
  id: number;
  at: Point;
  product: Product;
  amount: number;
  /** Clock time it was put down, or last added to. */
  since: number;
}
/**
 * A move of resources into or out of the pool, for the picture (`odin-pouch.ts`): `into` Odin (drawn in), `give` from
 * Odin into a builder's hands (`to`), `store` put in at a store (`from` is the store's door).
 */
export interface PoolMove {
  serial: number;
  kind: 'into' | 'give' | 'store';
  product: Product;
  from: Point;
  /** The person it flies to, for `give`. */
  to?: number;
  at: number;
  count: number;
}
/** What Odin does on his own when the player leaves him be. */
export interface OwnAct {
  kind: ActKind;
  /** The creature, person, building, road or map cell, as for Act. */
  id: number;
  /** Where he stood when he took it up: he does not chase far from it. */
  from: Point;
}
export class BehaviourState {
  /** Each tree child's state as last seen, so that a change is an edge with its effect. */
  modes = new Map<number, Mode>();
  /** Loads lying on the ground. */
  loads: GroundLoad[] = [];
  nextLoad = 0;
  /** Units of a standing tree's wood already carried off, by map cell (`harvest-trips.ts`). */
  taken = new Map<number, number>();
  /** Resources moved into or out of the pool through Odin or a store lately, for the picture (`odin-pouch.ts`). */
  poolMoves: PoolMove[] = [];
  nextPoolMove = 0;
  /** Which unit has claimed which load: one unit a load. */
  claims = new Map<number, number>();
  /** Clock time of the player's last input to Odin, or of the last moment a walk the player gave him was under way. */
  playedAt = -Infinity;
  /** Where Odin stood when the player's input last ended: the middle of the ground he works on his own. */
  leftAt: Point | null = null;
  /** True while the band keeps its ground and works it. */
  foraging = false;
  /** What Odin took up on his own, or null. */
  own: OwnAct | null = null;
  /** When Odin next looks round for something to do on his own. */
  lookAt = 0;
  /** Things Odin could not get to on his own, by act and id, and until when he leaves them be. */
  refused = new Map<string, number>();
  /** Tallies for the player script and the proofs; never read by the game. */
  /** Tree children at work running from a foe to the band or the seat (`worker-flight.ts`), by id. */
  flights = new Map<number, { foe: number; arrived: boolean; counted: boolean; planAt: number; to: Point }>();
  tally = { fled: 0, reached: 0, dropped: 0, gleaned: 0, foraged: 0, ownActs: 0, ownByKind: {} as Partial<Record<ActKind, number>> };
}
