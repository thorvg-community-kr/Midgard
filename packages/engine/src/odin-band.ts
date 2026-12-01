// The band: those who follow Odin and fight what comes near; posted, they hold where he stood.
// In a game with tree children the band is a share of them, kept by itself. In a game of residents it is rallied.
import { placedAt } from './night-roles';
import { atDawn, inBattle } from './battle-state';
import { experiment } from './experiments';
import { Activity, Calling, type Person } from './person';
import { canControl } from './faction';
import { distance, point, type Point } from './geometry';
import { combatItem, equippedItem } from './equipment';
import { isFighterType, unitTypeOf, type UnitType } from './unit-types';
import { odinOf } from './odin-identity';
import { hash01 } from './numeric';
import { isSprout, sproutRules } from './sprouts';
import { openApproaches, seatRank } from './formation-places';
import { playerWalks, startingShare } from './odin-band-state';
import { ownRules } from './odin-on-his-own';
import { bandFoe, commonNotice, strikingAt } from './fight-reach';
import { aimAtDungeon, stonesAround, stonesWithin, strikeStonesInReach, targetedDungeon } from './dungeon-siege';
import { foeInReach } from './town-monsters';
import type { Town } from './town';

export const bandRules = {
  /** Tiles within which a rally is heard. */
  earshot: 16,
  /** Farther from Odin than this a follower breaks off any fight and comes back. A large crowd has more room. */
  leash: 6.5,
  /** The band forms up again once Odin has moved this far. */
  regroup: 1.6,
  /** A fighter called by a rally has answered it once this near Odin; until then nothing they meet stops them. */
  answered: 3.5,
  /** Seconds a call is heeded at the least, so that Odin can call in the thick of it and then walk out. */
  heed: 1.5,
  /** Seconds between the band's own decisions. */
  pace: 0.4,
  /** A fighter this near their place in a posted line holds at once; from farther they come to it first. */
  inLine: 2.5,
  /** Seconds a fighter near the standard looks for their place before holding where they are. */
  gather: 3,
  /** Odin leaves a mark of his way every this many tiles; the crowd comes after him along it. */
  crumb: 0.4,
  /** How many marks of his way are kept. */
  trail: 48,
  /** Seconds Odin stands before the crowd that trailed him bunches round him. */
  bunch: 0.5,
  /** Tiles between neighbours in the crowd. */
  room: 0.5,
  /** A follower this near their place stands; one who stands is not stirred until this far from it. */
  near: 0.3,
  stirred: 0.5,
  /** Seconds between the searches of someone cut off from the way the others take. */
  search: 1.2,
  /**
   * Seconds the player's walk must take Odin away from the band's ground without a break before the band leaves what it
   * does and comes with him (the user, 2026-11-30: "make them follow the player's movement only when the player's input
   * keeps going for 1 second in the direction that makes the distance grow"). A tap, a walk back and forth, toward the
   * band or round inside it stirs nobody.
   */
  leave: 1,
  /** Away: on each tick his distance from the ground grows by at least this share of the step he took. */
  away: 0.5,
  /**
   * Tiles Odin may be from where the band settled before it comes to him while the player does not walk him (the user,
   * 2026-11-29: "When Odin is on auto gathering resources or killing monsters, they do not move following Odin; if Odin
   * is far away, then they follow."). Odin no longer takes a step on his own, so only the player (who brings the band
   * at once), a fall that sets him down at a distant fire or home or a load puts him beyond it; fourteen is past where his own acts
   * once reached (`ownRules.chase` and a step).
   */
  get far(): number {
    return ownRules.chase + 2;
  },
};
/** The band's members on their feet. Someone who has fallen is still of the band and takes their place again when raised. */
function standing(town: Town): Person[] {
  const band = town.band,
    odin = odinOf(town);
  // Fallen, or gone to recover from the fright of it, a fighter is still of the band; only the dead leave it.
  const kept = band.members
    .map((id) => town.person(id))
    .filter((p): p is Person => !!p && p.activity !== Activity.Leaving && p.health > -0.5 && p.faction === town.controlFaction);
  if (kept.length !== band.members.length) band.members = kept.map((p) => p.id);
  if (!kept.length || !odin) band.posted = false;
  return odin ? kept.filter((p) => canControl(p, town.controlFaction)) : [];
}
export function bandMembers(town: Town): Person[] {
  return standing(town);
}

// The share: how many of the tree children follow.

/** The fighting kinds, in the turn they are taken when as many of each follow. */
const fightingKinds: readonly UnitType[] = ['warrior', 'archer', 'mage', 'breaker'];
const kindTurn = (kind: UnitType): number => fightingKinds.indexOf(kind);
const ofKind = (list: readonly Person[], kind: UnitType): Person[] => list.filter((p) => unitTypeOf(p) === kind);
/**
 * Who joins next (the user, 2026-11-30: "have it take the other types of unit evenly (leaving out the worker type; the
 * worker type goes in when there are no other units)"): of the fighting kinds free to come, the one with the fewest in
 * the band, the nearest of it; workers only when no fighter is free, the nearest first.
 */
function nextToJoin(free: readonly Person[], within: readonly Person[], gap: (p: Person) => number): Person | undefined {
  const nearest = (list: readonly Person[]) => [...list].sort((a, b) => gap(a) - gap(b) || a.id - b.id)[0];
  const fighters = free.filter(isFighterType);
  if (!fighters.length) return nearest(free);
  const kind = fightingKinds
    .filter((k) => fighters.some((p) => unitTypeOf(p) === k))
    .sort((a, b) => ofKind(within, a).length - ofKind(within, b).length || kindTurn(a) - kindTurn(b))[0];
  return nearest(ofKind(fighters, kind));
}
/** Who leaves next: workers first, then the fighting kind with the most in the band, the farthest first. */
function nextToLeave(within: readonly Person[], gap: (p: Person) => number): Person | undefined {
  const farthest = (list: readonly Person[]) => [...list].sort((a, b) => gap(b) - gap(a) || b.id - a.id)[0];
  const workers = within.filter((p) => !isFighterType(p));
  if (workers.length) return farthest(workers);
  const kind = fightingKinds
    .filter((k) => within.some((p) => unitTypeOf(p) === k))
    .sort((a, b) => ofKind(within, b).length - ofKind(within, a).length || kindTurn(b) - kindTurn(a))[0];
  return farthest(ofKind(within, kind));
}
/**
 * The one place where the band's membership is told: after anyone has joined or left, with who they are.
 * Whoever hands out gear (weapons to those who follow, tools to those who work) listens here; `town.band.has(id)`
 * answers who follows at any time.
 */
export const bandMembership: { changed: ((town: Town, joined: readonly Person[], left: readonly Person[]) => void) | null } = {
  changed: null,
};
function told(town: Town, joined: readonly Person[], left: readonly Person[]): void {
  if (joined.length || left.length) bandMembership.changed?.(town, joined, left);
}
/** The tree children who can be shared out: alive, on their feet and at home in this world. */
function sharePool(town: Town): Person[] {
  return town.folk.filter((p) => isSprout(p) && canControl(p, town.controlFaction) && !placedAt(town, p.id));
}
/**
 * How many of `pool` tree children follow at a share: counted down, so the first ones Odin makes all work and a
 * lone tree child is never taken from building the first tent.
 */
export const shareCount = (share: number, pool: number): number => Math.floor(share * pool + 1e-6);
/** Back to automatic work at once. Lighter than `setAuto`: nothing of the settlement is recounted for it. */
function release(town: Town, p: Person): void {
  p.autoMode = true;
  p.holding = false;
  p.ordered = p.aggressive = p.approachingOrder = false;
  p.path = [];
  p.tree = p.foe = p.target = p.taskSite = -1;
  p.task = p.activity = Activity.Idle;
  p.until = p.scheduleAt = town.time;
}
/**
 * Keeps the band at the share. The count decides how many follow; who follows is the fighting kinds, evenly, and
 * workers only to fill the count when no fighter is free. A worker in the band gives its place to a fighter as soon as
 * one is free (the user wants workers left at work); otherwise whoever follows keeps following and whoever works keeps
 * working until the count asks for a change.
 */
function keepShare(town: Town, odin: Person): void {
  const band = town.band,
    pool = sharePool(town);
  band.pool = pool.length;
  if (pool.length) band.shared = true;
  if (!band.shared || odin.downedAt >= 0) return;
  const within = pool.filter((p) => band.has(p.id)),
    free = pool.filter((p) => !band.has(p.id)),
    // With the rounds on (`raid-rounds.ts`) the band follows Odin in the day's battle and goes home to rest at night
    // with the others; a unit in a slot of the formation is never drafted (`sharePool`).
    want = experiment('rounds') && !inBattle(town) ? 0 : shareCount(band.share, pool.length),
    gap = (p: Person) => distance(p.position, odin.position),
    drafted: Person[] = [],
    freed: Person[] = [];
  const join = (p: Person) => (free.splice(free.indexOf(p), 1), within.push(p), drafted.push(p));
  const leave = (p: Person) => (within.splice(within.indexOf(p), 1), freed.push(p));
  while (within.length > want) leave(nextToLeave(within, gap)!);
  while (within.length < want) join(nextToJoin(free, within, gap)!);
  // A fighter free while a worker follows: they change places.
  while (free.some(isFighterType) && within.some((p) => !isFighterType(p))) {
    const worker = nextToLeave(within, gap)!;
    leave(worker);
    free.push(worker);
    join(nextToJoin(free.filter(isFighterType), within, gap)!);
  }
  // One who left and came back in the same step stays as it was.
  const back = new Set(drafted.filter((p) => freed.includes(p)).map((p) => p.id));
  const joined = drafted.filter((p) => !back.has(p.id)),
    left = freed.filter((p) => !back.has(p.id));
  if (left.length) {
    const gone = new Set(left.map((p) => p.id));
    band.members = band.members.filter((id) => !gone.has(id));
    band.called = band.called.filter((id) => !gone.has(id));
    for (const p of left) {
      band.places.delete(p.id);
      release(town, p);
    }
  }
  if (joined.length) {
    band.members = [...band.members, ...joined.map((p) => p.id)];
    layOut(town, standing(town), odin);
    // Whatever they did is dropped; what they carry comes along. A posted line takes them into itself.
    for (const p of joined) {
      p.holding = false;
      sendTo(town, p, band.places.get(p.id) ?? odin.position, true);
    }
  }
  told(town, joined, left);
}
/** Sets the share of the tree children that follows Odin and brings the band to it at once. */
export function setShare(town: Town, share: number): number {
  const band = town.band,
    odin = odinOf(town);
  band.share = sproutRules.shares.reduce((best, s) => (Math.abs(s - share) < Math.abs(best - share) ? s : best));
  if (odin) keepShare(town, odin);
  return band.share;
}
/** One step up or down the shares; returns the new share. */
export function stepShare(town: Town, by: 1 | -1): number {
  const shares = sproutRules.shares,
    at = shares.indexOf(town.band.share);
  return setShare(town, shares[Math.max(0, Math.min(shares.length - 1, (at < 0 ? 2 : at) + by))]);
}
// Places: where each member of the band stands or goes.

/** Who stands nearest Odin and toward the threat: those who fight hand to hand, then those who shoot, then the rest. */
function frontRank(p: Person): number {
  if (isSprout(p)) {
    // Warriors and breakers to the front, archers and mages behind them, workers by what they hold.
    const type = unitTypeOf(p);
    if (type !== 'worker') return type === 'archer' || type === 'mage' ? 2 : 0;
    const weapon = equippedItem(p, 'weapon');
    return weapon?.category !== 'weapon' ? 3 : weapon.visual === 'bow' || weapon.visual === 'staff' ? 2 : 0;
  }
  return p.calling === Calling.Warrior ? 0 : p.calling === Calling.Mage ? 1 : p.calling === Calling.Ranger ? 2 : 3;
}
const inFormation = (members: readonly Person[]): Person[] =>
  [...members].sort((a, b) => frontRank(a) - frontRank(b) || a.id - b.id);
/** How far the bunched crowd reaches from its middle. Tree children are small and stand close; residents keep their room. */
const crowdReach = (count: number, small = true): number =>
  small ? 0.8 + 0.4 * Math.sqrt(Math.max(0, count - 1)) : 1.1 + 0.55 * Math.sqrt(Math.max(0, count - 1));
/** Followers farther from Odin than this come back at once. */
export const bandLeash = (count: number): number => Math.max(bandRules.leash, crowdReach(count) + 2.5);
const allSmall = (members: readonly Person[]): boolean => members.every(isSprout);
const postedRadius = (members: readonly Person[]): number =>
  Math.max(bandRules.inLine, crowdReach(members.length, allSmall(members)) + bandRules.stirred);
/** A place near `base` that can be walked to from it: the wished one, else nearer, else the base itself. */
function settle(town: Town, base: Point, dx: number, dy: number, mirror = false): Point {
  for (const k of mirror ? [1, -1, 0.5, -0.5, 0.25] : [1, 0.5, 0.25]) {
    const at = point(base.x + dx * k, base.y + dy * k);
    if (town.grid.walkable(at) && town.grid.clear(base, at, Infinity, true)) return at;
  }
  return town.grid.walkable(base) ? { ...base } : town.grid.nearestWalkable(base);
}
/** One place of the bunched crowd round `anchor`: a loose round that widens with the band. */
export function bandSlot(town: Town, anchor: Point, index: number, small = true): Point {
  const angle = index * 2.399963,
    radius = crowdReach(index + 1, small);
  return settle(town, anchor, Math.cos(angle) * radius, Math.sin(angle) * radius * 0.8, true);
}
/** The bunched crowd's places round `anchor`, those toward `front` first. */
function bunched(town: Town, anchor: Point, count: number, front: Point, small: boolean): Point[] {
  const spots: Point[] = [];
  for (let i = 0; i < count; ++i) spots.push(bandSlot(town, anchor, i, small));
  const ahead = (at: Point) => (at.x - anchor.x) * front.x + (at.y - anchor.y) * front.y;
  return spots.sort((a, b) => ahead(b) - ahead(a));
}
/** Odin's way, newest first, beginning where he stands. */
function wayBack(town: Town, odin: Person): Point[] {
  const way = [odin.position],
    trail = town.band.trail;
  for (let i = trail.length - 1; i >= 0; --i) if (distance(trail[i], way[way.length - 1]) > 0.05) way.push(trail[i]);
  return way;
}
/** The point `back` tiles behind Odin along his way, with the way's direction there (toward Odin). */
function behind(town: Town, way: readonly Point[], back: number): { at: Point; toward: Point } {
  let left = back;
  for (let i = 1; i < way.length; ++i) {
    const a = way[i - 1],
      b = way[i],
      span = distance(a, b);
    if (left <= span) {
      const k = left / span;
      return { at: point(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k), toward: point((a.x - b.x) / span, (a.y - b.y) / span) };
    }
    left -= span;
  }
  // Past the end of the way he has walked: straight on behind it, as far as the ground allows.
  const end = way[way.length - 1],
    before = way.length > 1 ? way[way.length - 2] : null,
    span = before ? distance(before, end) : 0,
    toward = before && span > 0.001 ? point((before.x - end.x) / span, (before.y - end.y) / span) : town.band.front;
  return { at: settle(town, end, -toward.x * left, -toward.y * left), toward };
}
/** How many stand abreast in each row of the trailing crowd: few beside Odin, more behind, as wide as the crowd is large. */
function rowsOf(count: number): number[] {
  const widest = Math.max(3, Math.min(11, Math.round(Math.sqrt(count) * 1.15))),
    rows: number[] = [];
  for (let left = count, row = 0; left > 0; ++row) {
    const here = Math.min(left, widest, 3 + 2 * row);
    rows.push(here);
    left -= here;
  }
  return rows;
}
/**
 * The trailing crowd's places, those nearest Odin first: a loose swarm on the way he walked, close behind him,
 * as wide as the ground. No two rows alike and nobody square behind another: a crowd, never a parade.
 */
function trailing(town: Town, odin: Person, count: number, small: boolean): Point[] {
  const way = wayBack(town, odin),
    room = small ? bandRules.room : bandRules.room * 1.4,
    spots: Point[] = [];
  let i = 0;
  rowsOf(count).forEach((abreast, row) => {
    for (let k = 0; k < abreast; ++k, ++i) {
      const along = (hash01(i, row, 1, 0x51ed) - 0.5) * 0.9 * room,
        aside = (hash01(i, row, 2, 0x7a3f) - 0.5) * 0.7 * room,
        side = (k - (abreast - 1) / 2) * room * 1.1 + aside,
        // The middle of a row is nearest him and its ends hang back: rows bend round his back.
        { at, toward } = behind(town, way, 0.6 + row * room * 0.9 + Math.abs(side) * 0.3 + along);
      spots.push(settle(town, at, -toward.y * side, toward.x * side));
    }
  });
  return spots;
}
/**
 * The places of a crowd that moves with Odin while he walks (the user, 2026-11-30: "the units that follow Odin do not
 * have to be behind Odin. Just make them move together"): each keeps the offset from him it had when it came,
 * drawn in to the bunched crowd's reach and kept clear of his feet. Where that offset lies in rock or water, nearer him
 * on the same side; where even that is shut (a narrow way), a place on the way he walked.
 */
function alongside(town: Town, odin: Person, order: readonly Person[], small: boolean): Point[] {
  const band = town.band,
    reach = crowdReach(order.length, small),
    least = small ? bandRules.room : bandRules.room * 1.4,
    places: Point[] = [],
    shut: number[] = [];
  order.forEach((p, i) => {
    let offset = band.offsets.get(p.id);
    if (!offset) {
      // From where it stands when it comes: one he has walked past stays behind him, one ahead stays ahead.
      let dx = p.position.x - odin.position.x,
        dy = p.position.y - odin.position.y;
      const gap = Math.hypot(dx, dy);
      if (gap < 0.01) {
        // Standing on his feet: a side of him from the seed of who it is.
        const angle = hash01(p.id, 0, 3, 0x2b9d) * Math.PI * 2;
        (dx = Math.cos(angle)), (dy = Math.sin(angle));
      }
      const span = Math.hypot(dx, dy),
        k = Math.max(least, Math.min(reach, span)) / span;
      offset = point(dx * k, dy * k);
      band.offsets.set(p.id, offset);
    }
    for (const k of [1, 0.6]) {
      const at = point(odin.position.x + offset.x * k, odin.position.y + offset.y * k);
      if (town.grid.walkable(at) && town.grid.clear(odin.position, at, Infinity, true)) {
        places[i] = at;
        return;
      }
    }
    shut.push(i);
  });
  if (shut.length) {
    // The nearest first take the places on his way nearest him.
    const length = (i: number) => Math.hypot(band.offsets.get(order[i].id)!.x, band.offsets.get(order[i].id)!.y);
    const behindHim = trailing(town, odin, shut.length, small);
    shut.sort((a, b) => length(a) - length(b) || a - b).forEach((i, k) => (places[i] = behindHim[k]));
  }
  return places;
}
/** The way Odin sets out: by the keys or the pointer that lead him, else along his path. */
function setOut(town: Town, odin: Person): Point | null {
  const d = town.odinDirection;
  if (d && (d.x || d.y)) return heading(point(0, 0), d);
  return odin.path.length ? heading(odin.position, odin.path[0]) : null;
}
function takeRankedPlaces(order: Person[], spots: Point[]): Person[] {
  const seated: Person[] = [];
  for (let first = 0; first < order.length;) {
    const rank = frontRank(order[first]);
    let end = first + 1;
    while (end < order.length && frontRank(order[end]) === rank) end++;
    seated.push(...seatRank(order.slice(first, end), spots.slice(first, end)));
    first = end;
  }
  return seated;
}
/** A new member joins the appropriate rank without asking its neighbours to trade sides. */
function joinPlaces(town: Town, order: Person[], spots: Point[], anchor: Point, small: boolean): void {
  const { places, front } = town.band;
  const present = new Set(order.map(p => p.id));
  for (const id of places.keys()) if (!present.has(id)) places.delete(id);
  const newcomers = order.filter(p => !places.has(p.id));
  if (!newcomers.length) return;

  const taken = [...places.values()];
  const free = (at: Point) => taken.every(p => distance(p, at) >= bandRules.room * .5);
  const depth = (p: Point) => (p.x - anchor.x) * front.x + (p.y - anchor.y) * front.y;
  for (let first = 0; first < newcomers.length;) {
    const rank = frontRank(newcomers[first]);
    let end = first + 1;
    while (end < newcomers.length && frontRank(newcomers[end]) === rank) end++;
    const row = newcomers.slice(first, end);
    let rear = -Infinity, fore = Infinity;
    for (const member of order) {
      const at = places.get(member.id);
      if (!at) continue;
      const other = frontRank(member);
      if (other < rank) fore = Math.min(fore, depth(at));
      if (other > rank) rear = Math.max(rear, depth(at));
    }
    const penalty = (at: Point) => Math.max(0, depth(at) - fore, rear - depth(at));
    const candidates = spots.filter(free);
    // If the existing line has filled the new rank, open space at the same depth on its flank.
    let inRank = candidates.filter(at => penalty(at) < .001).length;
    for (let i = spots.length; inRank < row.length && i < spots.length * 3 + 8; i++) {
      const at = bandSlot(town, anchor, i, small);
      if (!free(at)) continue;
      candidates.push(at);
      if (penalty(at) < .001) inRank++;
    }
    candidates.sort((a, b) => penalty(a) - penalty(b));
    const seats: Point[] = [];
    for (const at of candidates) {
      if (!free(at)) continue;
      seats.push(at);
      taken.push(at);
      if (seats.length === row.length) break;
    }
    // On enclosed ground a child's own walkable position is already available to it.
    while (seats.length < row.length) {
      const at = { ...row[seats.length].position };
      seats.push(at);
      taken.push(at);
    }
    seatRank(row, seats).forEach((p, i) => places.set(p.id, seats[i]));
    first = end;
  }
}
/** The nearest threat to Odin within reach, as a direction from him; null with none. */
function threatSide(town: Town, odin: Person): Point | null {
  // Tree children turn only toward a foe the band itself has met (`bandFoe`), never one seen from afar.
  const middle = bandMiddle(town, odin),
    m = bandFoe(town, middle, standing(town), bandLeash(town.band.members.length)),
    gap = m ? distance(m.position, middle) : 0;
  return m && gap > 0.05 ? point((m.position.x - middle.x) / gap, (m.position.y - middle.y) / gap) : null;
}
const lastLayout = new WeakMap<Town, { x: number; y: number; fx: number; fy: number; when: number; trail: boolean }>();
/**
 * Gives every member their place: bunched round Odin while he stands, trailing him while he walks, and round the ground
 * it settled on (`anchor`) while he moves within it.
 */
function layOut(town: Town, members: readonly Person[], odin: Person, anchor = odin.position): void {
  town.band.laidAt = town.time;
  const band = town.band,
    order = inFormation(members),
    small = allSmall(order);
  if (band.streaming && !band.posted) {
    lastLayout.set(town, { x: anchor.x, y: anchor.y, fx: band.front.x, fy: band.front.y, when: town.time, trail: true });
    const spots = alongside(town, odin, order, small);
    band.places.clear();
    order.forEach((p, i) => band.places.set(p.id, spots[i]));
    return;
  }
  const spots = bunched(town, band.posted ? (band.formedAt ?? odin.position) : anchor, order.length, band.front, small);
  let seated: Person[];
  const last = lastLayout.get(town);
  // Everyone drafted on one tick takes places together. Once they have had a step,
  // the next arrival fits around them.
  const sameGround = !band.streaming && last && last.when < town.time && !last.trail && Math.hypot(anchor.x - last.x, anchor.y - last.y) < .05 &&
    last.fx * band.front.x + last.fy * band.front.y > .98;
  lastLayout.set(town, { x: anchor.x, y: anchor.y, fx: band.front.x, fy: band.front.y, when: town.time, trail: band.streaming });
  if ((band.posted || sameGround) && band.places.size) {
    joinPlaces(town, order, spots, band.posted ? band.formedAt ?? anchor : anchor, small);
    return;
  }
  seated = takeRankedPlaces(order, spots);
  // On settled ground these are reservations for after work or combat. Fighters'
  // journeys out to a foe must not pull the home formation out after them.
  const places = !band.posted && town.behaviour.foraging ? spots :
    openApproaches(town.grid, seated, spots, anchor, band.front, crowdReach(seated.length, small), frontRank);
  band.places.clear();
  seated.forEach((p, i) => band.places.set(p.id, places[i]));
  band.formedAt = { ...anchor };
}

// Going there: straight where the way is open, else along the way Odin walked, else by an own search.

/** The order of a plain or a fighting move, with the path already known. */
function march(town: Town, p: Person, place: Point, path: Point[], attack: boolean): void {
  const leaving =
    !attack && (p.activity === Activity.Fighting || (p.ordered && p.task === Activity.Moving && !p.aggressive)) ? p.foe : -1;
  if (!(p.ordered && p.task === Activity.Moving && p.activity === Activity.Moving)) town.setOrder(p, Activity.Moving);
  p.holding = false;
  p.foe = leaving;
  p.aggressive = attack;
  p.goal = { ...place };
  p.activity = Activity.Moving;
  p.path = path;
}
/** Along Odin's way from the first mark of it that can be seen to the one beside the place; null when none is in sight. */
function alongWay(town: Town, way: readonly Point[], p: Person, place: Point): Point[] | null {
  let beside = 0;
  for (let i = 1; i < way.length; ++i) if (distance(way[i], place) < distance(way[beside], place)) beside = i;
  if (!town.grid.clear(way[beside], place, Infinity, true)) return null;
  for (let step = 0; step < 14; ++step) {
    for (const k of step ? [beside - step, beside + step] : [beside]) {
      if (k < 0 || k >= way.length || !town.grid.clear(p.position, way[k], Infinity, true)) continue;
      const path: Point[] = [];
      for (let i = k; i !== beside; i += k < beside ? 1 : -1) path.push({ ...way[i] });
      path.push({ ...way[beside] }, { ...place });
      return path;
    }
  }
  return null;
}
/** A way to Odin's band for someone who is not of it: straight when open, else along the way Odin walked; null when neither. */
export function wayToBand(town: Town, p: Person, place: Point): Point[] | null {
  if (town.grid.walkable(p.position) && town.grid.clear(p.position, place, Infinity, true)) return [{ ...place }];
  const odin = odinOf(town);
  return odin ? alongWay(town, wayBack(town, odin), p, place) : null;
}
/** Sends a member to their place by the cheapest way that works. False when they are cut off for now. */
function steer(town: Town, p: Person, place: Point, attack: boolean, way: readonly Point[] | null): boolean {
  if (p.inside || p.crossingDoorway()) return town.moveOrder([p.id], place, attack);
  if (town.grid.walkable(p.position) && town.grid.clear(p.position, place, Infinity, true)) {
    march(town, p, place, [{ ...place }], attack);
    return true;
  }
  const shared = way && alongWay(town, way, p, place);
  if (shared) {
    march(town, p, place, shared, attack);
    return true;
  }
  // Cut off from the others: an own search, and not at every step.
  const searches = town.band.searchAt;
  if (town.time < (searches.get(p.id) ?? -Infinity)) return false;
  searches.set(p.id, town.time + bandRules.search);
  return town.moveOrder([p.id], place, attack);
}
/** To a place of a line or to Odin for the first time: straight when open, else by a search. */
function sendTo(town: Town, p: Person, place: Point, attack: boolean): boolean {
  town.band.searchAt.delete(p.id);
  return steer(town, p, place, attack, null);
}
/** Calls the band to Odin at once. In a game of residents it also gathers the fighters within earshot, or all of them. Returns how many follow. */
export function rallyBand(town: Town, everyone = false): number {
  const odin = odinOf(town);
  if (!odin || odin.downedAt >= 0) return 0;
  const band = town.band;
  band.posted = false;
  // With tree children nobody is gathered by hand: a call twice over takes them all.
  if (everyone) band.share = 1;
  keepShare(town, odin);
  // Whoever is of the band already comes however wounded: a fighter raised in the fight is never left behind.
  const own = new Set(standing(town).map((p) => p.id)),
    lying = band.members.filter((id) => !own.has(id)),
    heard = town.folk.filter((p) => own.has(p.id));
  told(town, heard.filter((p) => !own.has(p.id)), []);
  band.members = [...heard.map((p) => p.id), ...lying];
  band.called = heard.map((p) => p.id);
  band.calledAt = town.time;
  band.streaming = false;
  band.places.clear();
  for (const p of heard) p.holding = false;
  face(town, odin);
  layOut(town, heard, odin);
  // A rally breaks off any fight and any focus at once.
  for (const p of heard) sendTo(town, p, band.places.get(p.id) ?? odin.position, false);
  ++town.changes;
  return heard.length;
}
/** The band holds the ground it stands on; the standard marks where Odin posted it. */
export function postBand(town: Town): number {
  const members = standing(town),
    odin = odinOf(town),
    band = town.band;
  if (!members.length || !odin) return 0;
  band.posted = true;
  band.called = [];
  band.postedAt = town.time;
  band.formedAt = { ...odin.position };
  band.places.clear();
  face(town, odin);
  layOut(town, members, odin);
  const lineRadius = postedRadius(members);
  // The line is where Odin stands: whoever is still on the way comes to their place, fighting on the way, then holds.
  for (const p of members) {
    const place = band.places.get(p.id)!;
    const inLine = distance(p.position, place) <= bandRules.inLine && distance(p.position, band.formedAt) <= lineRadius;
    if (inLine || !sendTo(town, p, place, true)) town.orderHold([p.id]);
    else p.holding = false;
  }
  ++town.changes;
  return members.length;
}
/**
 * The band goes back to its work. With tree children the share goes to none, unless `keepShare`: Odin struck down
 * lets his band go while he lies, and the share takes them up again where he stands once more.
 */
export function dismissBand(town: Town, keepShare = false): number {
  const members = standing(town),
    band = town.band;
  if (!keepShare) band.share = 0;
  // A crowd of tree children is let go lightly; a resident's release recounts the settlement's work.
  for (const p of members) isSprout(p) ? release(town, p) : town.setAuto(p.id, true);
  band.members = [];
  band.called = [];
  band.posted = false;
  band.formedAt = null;
  band.places.clear();
  band.trail = [];
  told(town, [], members);
  return members.length;
}
/** Odin and his followers strike one monster or one dungeon together. */
export function bandAttack(town: Town, kind: 'monster' | 'dungeon', id: number): boolean {
  const odin = odinOf(town);
  if (!odin) return false;
  // A posted line keeps its ground whatever Odin strikes; only followers take the focus.
  const members = standing(town),
    ids = [odin.id, ...(town.band.posted ? [] : members.map((p) => p.id))];
  town.band.called = [];
  town.band.stones.clear();
  return kind === 'dungeon' ? town.orderAttackDungeon(ids, id) : town.orderAttack(ids, id);
}
/** After a load the posted line is found again by its saved hold; followers have gone back to work. */
export function restoreBand(town: Town): void {
  const band = town.band,
    odin = odinOf(town),
    pool = sharePool(town),
    held = (p: Person) => p.holding && isSprout(p) && canControl(p, town.controlFaction);
  band.members = odin ? town.folk.filter(held).map((p) => p.id) : [];
  band.posted = band.members.length > 0;
  band.formedAt = null;
  band.places.clear();
  band.trail = [];
  band.pool = pool.length;
  band.shared = pool.length > 0;
  // The share is not saved: a line found standing tells it, and with none it is the share a game begins with.
  band.share = startingShare;
  if (band.posted && pool.length) {
    const part = pool.filter((p) => band.has(p.id)).length / pool.length;
    band.share = sproutRules.shares.reduce((best, s) => (Math.abs(s - part) < Math.abs(best - part) ? s : best));
  }
  const line = band.posted && odin ? standing(town) : [];
  if (line.length) {
    // The line stands where it stood: its middle is taken from those who hold.
    const 
      middle = point(line.reduce((x, p) => x + p.position.x, 0) / line.length, line.reduce((y, p) => y + p.position.y, 0) / line.length);
    band.formedAt = middle;
    for (const p of line) band.places.set(p.id, { ...p.position });
  }
}
/** Turns the band's front toward the nearest threat, else the way Odin last walked. */
function face(town: Town, odin: Person): boolean {
  const band = town.band,
    threat = threatSide(town, odin),
    trail = band.trail,
    last = trail[trail.length - 1],
    walked =
      last && distance(last, odin.position) > 0.1
        ? point((odin.position.x - last.x) / distance(last, odin.position), (odin.position.y - last.y) / distance(last, odin.position))
        : trail.length > 1
          ? heading(trail[trail.length - 2], last)
          : null,
    front = threat ?? walked ?? band.front,
    turned = front.x * band.front.x + front.y * band.front.y < 0.5;
  band.frontAt = town.time;
  if (turned) band.front = front;
  return turned;
}
function heading(from: Point, to: Point): Point | null {
  const span = distance(from, to);
  return span > 0.001 ? point((to.x - from.x) / span, (to.y - from.y) / span) : null;
}
/** Keeps the marks of Odin's way and tells whether he walks. */
function track(town: Town, odin: Person): void {
  const band = town.band,
    trail = band.trail,
    last = trail[trail.length - 1],
    steered = town.odinDirection && (town.odinDirection.x || town.odinDirection.y);
  if (odin.moving() || steered) band.movedAt = town.time;
  // Set down far from where he was (his return to the camp): the old way leads nowhere.
  if (!last || distance(last, odin.position) > 3) band.trail = [{ ...odin.position }];
  else if (distance(last, odin.position) >= bandRules.crumb) {
    trail.push({ ...odin.position });
    if (trail.length > bandRules.trail) trail.shift();
    band.movedAt = town.time;
  }
}
/**
 * True while the band keeps its ground and works it (feedback of 2026-11-28: "have them find things to do nearby"):
 * it has settled, and Odin is not taking it with him. A foe does not end it: each follower takes up a foe within its
 * own recognition range from where it stands (`fight` and the fighter ring), and goes back to its work after.
 */
function stillness(town: Town, odin: Person): boolean {
  const band = town.band;
  return (town.behaviour.foraging =
    band.members.length > 0 &&
    !band.posted &&
    odin.downedAt < 0 &&
    // Not before the player's first input of a session: the band waits with Odin to be met.
    town.behaviour.playedAt !== -Infinity &&
    onGround(town, odin));
}
/**
 * The band has settled and keeps its ground. Only the player moves it with Odin (the user, 2026-11-29: "make it go
 * by the player moving him, not by Odin moving"): walked away by the player for a second, Odin takes it with him; on
 * his own acts, felling, building or fighting, he leaves it where it is unless he is farther off than they can take
 * him (`bandRules.far`).
 */
function onGround(town: Town, odin: Person): boolean {
  const band = town.band;
  if (band.streaming || !band.formedAt) return false;
  // A call not yet answered (F, or the walk away that lasted its second) brings them to him wherever he walks.
  // A call not yet answered (F, or a walk away that lasted its second) brings them to him wherever he walks.
  return !band.leading && !band.called.length && distance(band.formedAt, odin.position) <= bandRules.far;
}
/**
 * The player walks Odin away: once his input has taken him away from the band's ground for `bandRules.leave` seconds
 * without a break, every follower is called from whatever it does, a fight too, as F calls them. They move with him
 * while he walks and settle and fight again where he stops. A stop, a turn back, a walk toward the ground or round
 * inside it starts the count again. True on the tick it happens.
 */
function led(town: Town, odin: Person): boolean {
  const band = town.band,
    ground = band.formedAt,
    last = band.lastSeen;
  band.lastSeen = { at: { ...odin.position }, time: town.time };
  if (band.posted || !band.members.length || !playerWalks(town, odin) || !ground) {
    band.awaySince = -Infinity;
    band.leading = false;
    return false;
  }
  if (band.leading) return false;
  // Away this tick: farther from the ground by a fair share of the step he took. A stop or a turn starts the count again.
  const step = last ? distance(last.at, odin.position) : 0,
    away = !!last && step > 1e-4 && distance(odin.position, ground) - distance(last.at, ground) >= bandRules.away * step;
  if (!away) {
    band.awaySince = -Infinity;
    return false;
  }
  if (band.awaySince === -Infinity) band.awaySince = last!.time;
  if (town.time - band.awaySince < bandRules.leave - 1e-6) return false;
  band.leading = true;
  band.called = standing(town).map((p) => p.id);
  band.calledAt = town.time;
  return true;
}
/** Where the band's leash is measured from: the ground it settled on while it works there, else Odin. */
export function bandMiddle(town: Town, odin: Person): Point {
  return town.behaviour.foraging && town.band.formedAt ? town.band.formedAt : odin.position;
}
/** A member of the band who works its ground: the band does not steer it to a place while it is within the leash. */
function forages(town: Town, p: Person, odin: Person, leash: number): boolean {
  return town.behaviour.foraging && !town.band.called.includes(p.id) && distance(p.position, bandMiddle(town, odin)) <= leash;
}
/**
 * Keeps the band at its share and its followers with Odin: trailing him as he walks, bunched round him when he has
 * only just stopped, working what is at hand round him when he stands still (`unit-behaviour.ts`).
 */
export function stepBand(town: Town): void {
  const band = town.band,
    odin = odinOf(town);
  if (!odin) return;
  stillness(town, odin);
  if (band.members.length && !band.posted) track(town, odin);
  if (led(town, odin)) band.nextAt = town.time;
  if (town.time < band.nextAt) return;
  // While the crowd trails him its places move with him: it is steered twice as often, so that nobody lags a step.
  band.nextAt = town.time + (band.streaming && !band.posted ? bandRules.pace / 2 : bandRules.pace);
  keepShare(town, odin);
  if (!band.members.length) return;
  const members = standing(town);
  if (!members.length) return;
  if (band.posted) {
    if (members.some((p) => !band.places.has(p.id))) layOut(town, members, odin);
    const lineRadius = postedRadius(members);
    const overtime = Math.max(0, town.time - band.postedAt - bandRules.gather);
    // A detour can put a walker just outside the line when the gathering time ends.
    // Allow one more neighbour's spacing per second, up to the existing leash.
    const lateRadius = Math.min(bandRules.leash, lineRadius + overtime * bandRules.room);
    // Arrived at the line, raised from a fall or done kneeling by someone: they hold again.
    for (const p of members) {
      // Holding, they strike a hostile place's stones within their reach where they stand; any foe comes first.
      if (p.holding) {
        if (!foeInReach(town, p)) strikeStonesInReach(town, p);
        continue;
      }
      const place = band.places.get(p.id), gap = distance(p.position, band.formedAt!),
        // A place someone else took, one the rock closed, a fight on the way: in time they hold where they are.
        late = overtime > 0 && gap <= bandRules.leash;
      // Being near an outer place is enough only once the walker has reached the line itself.
      // A fighter in contact and a walker cut off from any route still use their usual hold.
      const arrived = !p.moving() || !place || (gap <= lineRadius && distance(p.position, place) <= bandRules.inLine);
      if (p.activity === Activity.Fighting ? late : arrived || (late && gap <= lateRadius))
        town.orderHold([p.id]);
    }
    return;
  }
  // He walks within the ground the band settled on, or works there: it keeps its ground. Only once he leaves it does
  // the crowd trail him, and it trails him until he stops, wherever that is.
  const kept = !band.streaming && town.behaviour.foraging,
    walking = town.time - band.movedAt < bandRules.bunch && !kept,
    leash = bandLeash(members.length),
    anchor = kept && band.formedAt ? band.formedAt : odin.position;
  // He stops: the crowd bunches round him, its fighters toward the threat. He walks: it trails him again.
  let moved = walking !== band.streaming || band.places.size !== members.length || members.some((p) => !band.places.has(p.id));
  if (walking && !band.streaming) {
    // He sets out: the way he came is forgotten, and the crowd falls in behind him as it stands.
    band.front = setOut(town, odin) ?? band.front;
    band.trail = [{ ...odin.position }];
    band.offsets.clear();
  }
  band.streaming = walking;
  if (!walking) {
    if (moved || town.time - band.frontAt > 2) moved = face(town, odin) || moved;
    if (!kept && band.formedAt && distance(band.formedAt, odin.position) > bandRules.near) moved = true;
  }
  if (walking || moved) layOut(town, members, odin, anchor);
  // A call is answered beside Odin where he stands. While he walks on, or has only just called, they keep coming.
  const settled = !walking && town.time - band.calledAt >= bandRules.heed,
    here = new Map(members.map((p) => [p.id, p])),
    reached = (p: Person) =>
      distance(p.position, odin.position) <= bandRules.answered || distance(p.position, band.places.get(p.id)!) <= 1;
  band.called = band.called.filter((id) => {
    const p = here.get(id);
    return !!p && !(settled && reached(p));
  });
  const called = new Set(band.called),
    way = wayBack(town, odin),
    stones = stonesNear(town, anchor, leash);
  for (const p of members) {
    if (goesForStones(town, p, stones, anchor, leash, called)) continue;
    if (isSprout(p) && forages(town, p, odin, leash)) continue;
    const place = band.places.get(p.id)!,
      off = distance(p.position, place),
      // A plain move breaks off the fight: a call and the leash are stronger than the foe, but for a foe striking one
      // of the band from just past the leash (a spitter at the edge): that one is run down, else the band would stand
      // under its spit, stepping out and back for ever.
      out = distance(p.position, anchor),
      plain = called.has(p.id) || (out > leash && !(out <= leash + commonNotice() && runsDown(town, p, odin)));
    if (!plain) {
      if (p.activity === Activity.Fighting || (p.ordered && p.task === Activity.Fighting)) continue;
    } else if (p.ordered && p.task === Activity.Fighting && !called.has(p.id)) continue;
    const coming = p.ordered && p.task === Activity.Moving && p.activity === Activity.Moving && p.moving();
    const breaksOff = plain && p.activity === Activity.Fighting;
    if (!breaksOff && (coming ? distance(p.goal, place) < 0.05 && p.aggressive !== plain : off <= (plain ? bandRules.near : bandRules.stirred))) continue;
    steer(town, p, place, !plain, way);
  }
}
/** The hostile places whose stones lie within the leash of the band's ground. */
const stonesNear = (town: Town, anchor: Point, leash: number): number[] => stonesAround(town, anchor, leash).map((s) => s.gate);
/**
 * A follower with no foe goes for a hostile place's stones within its recognition range that lie within the leash,
 * each from its own place round them (`attackDungeon`); the band's ground moving off them ends it. True while it does.
 */
function goesForStones(town: Town, p: Person, gates: readonly number[], anchor: Point, leash: number, called: Set<number>): boolean {
  const band = town.band,
    gate = targetedDungeon(p);
  if (gate >= 0) {
    if (!band.stones.has(p.id) || called.has(p.id)) return false;
    if (gates.includes(gate)) return true;
    town.orderStop([p.id]);
  }
  band.stones.delete(p.id);
  if (!gates.length || called.has(p.id) || p.activity === Activity.Fighting || (p.ordered && p.task === Activity.Fighting)) return false;
  const near = stonesWithin(town, p.position, commonNotice());
  if (!near || !gates.includes(near.gate) || distance(near.wall, anchor) > leash || !aimAtDungeon(town, p, near.gate)) return false;
  band.stones.add(p.id);
  return true;
}
/** True when `p` fights a foe that strikes one of the band or Odin. */
function runsDown(town: Town, p: Person, odin: Person): boolean {
  if (p.activity !== Activity.Fighting) return false;
  const foe = town.creature(p.foe),
    at = foe && foe.health > 0 ? strikingAt(foe) : undefined;
  return !!at && (at === odin || town.band.has(at.id));
}
/** A building is staked where Odin is: its nearest edge within this many tiles of him. */
export const stakeReach = 7;
/** True when a footprint of `size` centred on `center`, or a stroke's first point, is within Odin's reach. */
export function inStakeReach(town: Town, center: Point, size = 0): boolean {
  // In the rounds' placement at dawn Odin is not steered: a stake is set anywhere in the play area (`raid-rounds.ts`).
  if (atDawn(town)) return true;
  const odin = odinOf(town);
  return !odin || distance(odin.position, center) - size / 2 <= stakeReach;
}
