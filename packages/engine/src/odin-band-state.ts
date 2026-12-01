import { distance, type Point } from './geometry';
import { Activity, type Person } from './person';

/**
 * The share a game begins with: none. The user, 2026-12-01: "Also remove the feature of the children following Odin."
 * Nothing the player has sets it any more; fighting kinds are placed by the formation (`formation-paint.ts`). The band
 * stays for the Combat Simulator's presets, which set it themselves.
 */
export const startingShare = 0;
/** Those who follow Odin, or stand where he posted them. */
export class Band {
  members: number[] = [];
  /** Posted: they hold where he left them. Otherwise they follow. */
  posted = false;
  /** Fighters still on their way to Odin after a rally: until they reach him they do not stop to fight. */
  called: number[] = [];
  calledAt = 0;
  /** When the line was posted. */
  postedAt = 0;
  /** Where the band last formed up; it forms again only when Odin has moved on. */
  formedAt: Point | null = null;
  nextAt = 0;
  /** The share of the tree children that follows Odin, in a game that has them. Not saved. */
  share = startingShare;
  /** True in a game with tree children: the band is kept at the share by itself and nobody is rallied by hand. */
  shared = false;
  /** How many tree children there are to share out. */
  pool = 0;
  /** Where Odin has walked, oldest first: the way the crowd comes after him. */
  trail: Point[] = [];
  /** The side the band's fighters stand toward. */
  front: Point = { x: 0, y: 1 };
  frontAt = -Infinity;
  /** When Odin last moved; the crowd bunches round him once he has stood a moment. */
  movedAt = -Infinity;
  /** True while the crowd trails Odin; false while it stands bunched round him. */
  streaming = false;
  /** When the player's walk began to take Odin away from the band's ground, while it still does. Not saved. */
  awaySince = -Infinity;
  /** Where Odin stood on the last tick, and when. */
  lastSeen: { at: Point; time: number } | null = null;
  /** The walk away lasted its second: every follower has been called from whatever it did. */
  leading = false;
  /** Each follower's offset from Odin while he walks, taken where it stood when he set out. Not saved. */
  offsets = new Map<number, Point>();
  /** Each member's own place, by id. */
  places = new Map<number, Point>();
  /** When the places were last laid out. */
  laidAt = -Infinity;
  /** Followers who went for a hostile place's stones of themselves, not by Act's focus. Not saved. */
  stones = new Set<number>();
  /** When a member cut off from the way may next look for a way of their own. */
  searchAt = new Map<number, number>();
  private known: number[] | null = null;
  private size = -1;
  private ids = new Set<number>();
  has(id: number): boolean {
    // The list is replaced and cut from outside: the set is rebuilt whenever it is another list or another length.
    if (this.known !== this.members || this.size !== this.members.length) {
      this.known = this.members;
      this.size = this.members.length;
      this.ids = new Set(this.members);
    }
    return this.ids.has(id);
  }
  follows(id: number): boolean {
    return !this.posted && this.has(id);
  }
}
/** A follower left behind runs, up to this many times their pace, so the crowd keeps up with Odin. */
export const hurry = 2.2;
export const hurryForGap = (gap: number): number => 1 + (hurry - 1) * Math.max(0, Math.min(1, (gap - 0.1) / 0.5));
/** How much faster than their pace a follower walks who is behind their place in the crowd. */
export function followerHurry(band: Band, p: Person): number {
  if (!p.ordered || p.task !== Activity.Moving || p.activity !== Activity.Moving || !band.follows(p.id)) return 1;
  return hurryForGap(distance(p.position, p.goal));
}
/** Odin walks because the player walks him: held keys, a held pointer or the joystick, or a walk to a clicked spot. Not an act. */
export function playerWalks(town: { odinDirection?: Point }, odin: Person): boolean {
  const d = town.odinDirection;
  if (d && (d.x || d.y)) return true;
  return odin.ordered && odin.task === Activity.Moving && odin.moving();
}
