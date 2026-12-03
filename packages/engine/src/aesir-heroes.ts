// The Æsir in the fight (`aesir.ts` tells who has joined): each a figure beside Odin that fights by itself, as Geri and
// Freki do (`odin-skills.ts`), with its own blow and one skill on a cooldown. Thor's hammer and his lightning; Loki's
// knife and the fire he sets under the enemies; Freyja's bolts from afar and her mending of the tree children round her;
// Týr's sweep and aura, Heimdall's guard, Skaði's hunt and Freyr's boar. They keep near Odin and
// within the play area; struck down, a god is back at his side a while later, whole. Their hits are Odin's, as his
// wolves' are, so what they fell teaches him. Deterministic, never saved: who has joined comes from `town.told`, and a
// load sets them at his side again.
import { aesirJoined, aesirUp, type AesirId } from './aesir';
import { setAura } from './aesir-aura';
import { giveHornGuard, hornGuarded } from './aesir-guard';
import { planBoarCharge, stepBoarCharge, type BoarCharge } from './aesir-boar';
import { BoltKind } from './thor-visit';
import { distance, type Point } from './geometry';
import { insideShape, liveMarks } from './danger-marks';
import { MonsterRank } from './combat-events';
import { interruptCry } from './giant-cry';
import { creaturesNear, peopleNear } from './nearby-units';
import { bounded, inPlay } from './play-area';
import { siegeRaids } from './raid-progression';
import { lairBreed, type CombatTown } from './town-monsters';
import { f32 as f } from './numeric';
import { odinOf } from './odin-identity';
import { holdFast } from './odin-skill-rows';
import type { Monster, Person } from './person';
import { isTreeBorn } from './sprout-rules';
import { StrikeKind } from './strike-kind';

export const aesirActionSeconds = { strike: 0.55, call: 0.8 };

/** Every number of the gods. Powers are shares of Odin's own blow; health is a tree child's whole health times this. */
export const aesirRules = {
  /** How far from Odin a god takes up a foe, his pace (tiles a second), where he stands beside Odin, his health, the
   * seconds before he is back once fallen. */
  notice: 7, pace: 2.2, side: 1.2, health: 6, back: 25,
  thor: { reach: 0.95, every: 1.2, round: 0.8, most: 3, power: 1,
    /** The lightning: seconds between calls, how far from him it falls, its round, how many it takes, its power; the
     * storm's bolts a call; Mjölnir thrown: seconds between throws, its reach, the line's half width, how many, power. */
    thunder: { every: 6, reach: 6, round: 1.3, most: 10, power: 2, storm: 3 },
    hammer: { every: 4.5, reach: 7, half: 0.5, most: 6, power: 1.5, flight: 0.35 },
    girdle: { power: 1.6, health: 2 } },
  loki: { reach: 0.85, every: 0.7, arc: (2 * Math.PI) / 3, most: 2, power: 0.7,
    /** The fire: seconds between, how far from him, its round, how long it burns, a tick's seconds and power, how many a
     * tick takes; Wildfire's round and seconds; how long the bewildered stand. */
    fire: { every: 6, reach: 6, round: 1.3, lasts: 3, tick: 0.5, power: 0.3, most: 10, wide: 1.8, longer: 4.5, bewilder: 1.2 } },
  freyja: { reach: 4.5, every: 1, falcon: 0.5, power: 0.8, flight: 0.3,
    /** Mending: seconds between, its reach, what it mends; Brísingamen's; the Valkyries' spears. */
    mend: { every: 6, reach: 3.5, amount: 0.25, wide: 5.5, more: 0.5 },
    valkyries: { every: 8, reach: 7, round: 0.8, most: 5, power: 2, spears: 2 } },
  tyr: { reach: 1, every: 1, arc: (2 * Math.PI) / 3, most: 3, power: 1.2,
    sweep: { every: 6, shield: 3.5, round: 1.5, most: 8, power: 1.5, least: 3, bind: 2 },
    aura: { reach: 3.5, boost: 1.25, oathReach: 5.5, oathBoost: 1.5 }, shieldHealth: 2 },
  heimdall: { reach: 1.05, every: 1.05, power: 0.85,
    horn: { every: 7, reach: 3.8, warning: 1.25, lasts: 2.1, most: 3, more: 5, echoReach: 5 } },
  skadi: { reach: 5.8, farther: 2, every: 1.12, power: 0.83, draw: 0.25, speed: 22,
    mark: { every: 7, lasts: 4.5, power: 1.45 } },
  freyr: { reach: 1.45, every: 1.05, power: 0.88,
    boar: { every: 7.5, reach: 5.5, farther: 2, half: 0.65, speed: 7.5, most: 4, more: 3, shove: 1.02, power: 0.75 } },
};
/** One god on the field, for the picture. */
export interface Hero {
  id: AesirId;
  position: Point;
  facing: number;
  /** His health as a share of whole; when he is back if fallen, else -1. */
  health: number;
  down: number;
  foe: number;
  ready: number;
  /** When his skill is next ready, and when he last struck and cast. */
  skillReady: number;
  struckAt: number;
  castAt: number;
  extraReady: number;
}
/** One act for the picture and the sound: a skill cast, a throw, a fall. */
export interface AesirCast {
  serial: number;
  god: AesirId;
  kind: 'thunder' | 'hammer' | 'fire' | 'bolt' | 'mend' | 'spear' | 'sweep' | 'horn' | 'arrow' | 'boar' | 'strike' | 'fall' | 'join';
  at: number;
  from: Point;
  to: Point;
  radius: number;
  creature?: number;
  /** Seconds it flies or lasts. */
  span: number;
}
interface Fire {
  at: Point;
  until: number;
  next: number;
  round: number;
  bewilder: boolean;
}
interface State {
  heroes: Hero[];
  casts: AesirCast[];
  next: number;
  fires: Fire[];
  /** Shots and throws in flight: their hits land when they arrive. */
  flying: { god: AesirId; at: number; act: () => void }[];
  hunt?: { target: Monster; until: number };
  boar?: { charge: BoarCharge; damage: number };
}
const states = new WeakMap<CombatTown, State>();
const stateOf = (town: CombatTown): State => {
  let s = states.get(town);
  if (!s) states.set(town, (s = { heroes: [], casts: [], next: 0, fires: [], flying: [] }));
  return s;
};
export const heroesOf = (town: CombatTown): readonly Hero[] => states.get(town)?.heroes ?? [];
export const aesirCasts = (town: CombatTown): readonly AesirCast[] => states.get(town)?.casts ?? [];
const foe = (m: Monster): boolean => m.health > 0 && m.animal === null && (m.raider || m.angry);
export function aesirQuarry(town: CombatTown): Monster | null {
  const hunt = states.get(town)?.hunt;
  return hunt && hunt.until > town.time && foe(hunt.target) ? hunt.target : null;
}
function record(town: CombatTown, s: State, cast: Omit<AesirCast, 'serial' | 'at'>): void {
  s.casts.push({ ...cast, serial: s.next++, at: town.time });
  while (s.casts.length && town.time - s.casts[0].at > 4) s.casts.shift();
}
/** Enemies each god has felled in this session, for the studies (`studies/aesir`). */
export const aesirTally = new Map<AesirId, number>();
let striking: AesirId = 'thor';
function hit(town: CombatTown, odin: Person, m: Monster, damage: number, kind: StrikeKind, from: Point): void {
  if (!foe(m)) return;
  const at = { ...m.position };
  if (town.hurtCreature(m, damage, odin) || m.health <= 0) aesirTally.set(striking, (aesirTally.get(striking) ?? 0) + 1);
  town.blows.push({
    serial: town.nextBlow++, from: { ...from }, to: at, creature: m.id, damage: Math.round(f(damage * 10)),
    onPerson: false, ranged: true, at: town.time, person: odin.id, attacker: odin.id, strike: kind, primary: false,
  });
}
/** The enemies within `round` of `at`, nearest first, at most `most`. */
function within(town: CombatTown, at: Point, round: number, most: number): Monster[] {
  return creaturesNear(town, at, round, true).filter((m) => foe(m) && distance(m.position, at) <= round).slice(0, most);
}
/** The thickest knot of enemies within `reach` of `from`: among the twelve nearest, the one with most others within
 * `round`; null with none. */
function knot(town: CombatTown, from: Point, reach: number, round: number, skip: readonly Point[] = []): Point | null {
  const near = creaturesNear(town, from, reach, true).filter((m) => foe(m) && distance(m.position, from) <= reach &&
    !skip.some((p) => distance(p, m.position) < round)).slice(0, 12);
  let best: Monster | null = null, most = -1;
  for (const m of near) {
    const n = near.reduce((k, o) => k + Number(distance(o.position, m.position) <= round), 0);
    if (n > most) [best, most] = [m, n];
  }
  return best ? { ...best.position } : null;
}
/** The enemies in an arc in front of `from` toward `toward`, the first always among them. */
function arc(town: CombatTown, from: Point, first: Monster, reach: number, span: number, most: number): Monster[] {
  const aim = Math.atan2(first.position.y - from.y, first.position.x - from.x), out = [first];
  for (const m of creaturesNear(town, from, reach + 0.3, true)) {
    if (out.length >= most) break;
    if (m === first || !foe(m) || distance(m.position, from) > reach + 0.3) continue;
    const a = Math.atan2(m.position.y - from.y, m.position.x - from.x);
    if (Math.abs(Math.atan2(Math.sin(a - aim), Math.cos(a - aim))) <= span / 2) out.push(m);
  }
  return out;
}
const sideOf = (odin: Person, i: number): Point => {
  // Beside him on the screen, never in front of or behind his figure: the first at his right, the next at his left.
  const a = -Math.PI / 4 + i * Math.PI;
  return { x: odin.position.x + Math.cos(a) * aesirRules.side, y: odin.position.y + Math.sin(a) * aesirRules.side };
};
const healthOf = (town: CombatTown, id: AesirId): number =>
  aesirRules.health * (id === 'thor' && aesirUp(town, 'thor-girdle') ? aesirRules.thor.girdle.health : 1) *
  (id === 'tyr' && aesirUp(town, 'tyr-shield') ? aesirRules.tyr.shieldHealth : 1);
/** Walks a god toward `goal` until within `stop`, on his side's ground. */
function walk(town: CombatTown, h: Hero, goal: Point, stop: number, dt: number): number {
  const gap = distance(h.position, goal);
  if (gap > stop) {
    const step = Math.min(gap - stop, aesirRules.pace * dt),
      next = { x: h.position.x + ((goal.x - h.position.x) / gap) * step, y: h.position.y + ((goal.y - h.position.y) / gap) * step };
    if (town.grid.walkable(next) && (!bounded(town) || inPlay(town.world, next))) h.position = next;
  }
  const dx = goal.x - goal.y - (h.position.x - h.position.y);
  if (Math.abs(dx) > 0.05) h.facing = dx > 0 ? 1 : -1;
  return gap;
}

function horn(town: CombatTown, s: State, h: Hero): boolean {
  const r = aesirRules.heimdall.horn, now = town.time;
  const marks = liveMarks(town, now).filter((mark) => !mark.lingering && mark.until - now <= r.warning);
  const covered = marks.length ? peopleNear(town, h.position, r.reach, (p) =>
    p.faction === town.controlFaction && p.health > 0 && p.downedAt < 0 && !p.inside && !hornGuarded(p, now) &&
    distance(p.position, h.position) <= r.reach && marks.some((mark) => insideShape(mark.shape, p.position)))
    .sort((a, b) => distance(a.position, h.position) - distance(b.position, h.position) || a.id - b.id)
    .slice(0, aesirUp(town, 'heimdall-ward') ? r.more : r.most) : [];
  const silenced = aesirUp(town, 'heimdall-echo') ? within(town, h.position, r.echoReach, Infinity)
    .find((m) => interruptCry(town, m)) : undefined;
  if (!covered.length && !silenced) return false;
  const from = { ...h.position };
  record(town, s, { god: h.id, kind: 'horn', from, to: { ...(silenced?.position ?? from) }, radius: 0, span: 0 });
  for (const p of covered) giveHornGuard(p, now + r.lasts);
  h.skillReady = now + r.every;
  h.castAt = now;
  return true;
}

const reachOf = (town: CombatTown, h: Hero): number =>
  aesirRules[h.id].reach + (h.id === 'skadi' && aesirUp(town, 'skadi-reach') ? aesirRules.skadi.farther : 0);

function quarry(town: CombatTown, s: State, odin: Person, h: Hero, reach: number, notice: number): Monster | null {
  const now = town.time, r = aesirRules.skadi.mark, previous = s.hunt;
  if (previous && previous.until > now && foe(previous.target) && distance(previous.target.position, odin.position) <= notice + 1)
    return previous.target;
  s.hunt = undefined;
  const passing = previous && previous.until > now && !foe(previous.target) && aesirUp(town, 'skadi-trail');
  if (!passing && now < h.skillReady) return null;
  const targets = creaturesNear(town, h.position, reach, true).filter((m) => foe(m) &&
    distance(m.position, h.position) <= reach && distance(m.position, odin.position) <= notice + 1);
  targets.sort((a, b) => distance(a.position, h.position) - distance(b.position, h.position) || a.id - b.id);
  const archer = targets.find((m) => m.rank === MonsterRank.Spitter);
  const target = archer ?? (passing ? undefined : targets.find((m) => m.rank === MonsterRank.Guardian) ?? targets[0]);
  if (!target) return null;
  s.hunt = { target, until: passing ? previous.until : now + r.lasts };
  if (!passing) h.skillReady = now + r.every;
  return target;
}

function drawBow(town: CombatTown, s: State, odin: Person, h: Hero, target: Monster, blow: number, reach: number): void {
  const r = aesirRules.skadi, damage = f(blow * r.power * (aesirQuarry(town) === target ? r.mark.power : 1));
  h.struckAt = town.time;
  h.ready = town.time + r.every;
  s.flying.push({ god: h.id, at: town.time + r.draw, act: () => {
    if (h.down >= 0 || !foe(target) || distance(h.position, target.position) > reach + 0.35) return;
    const from = { ...h.position }, to = { ...target.position }, span = Math.max(0.09, distance(from, to) / r.speed);
    record(town, s, { god: h.id, kind: 'arrow', from, to, radius: 0, span, creature: target.id });
    s.flying.push({ god: h.id, at: town.time + span, act: () => hit(town, odin, target, damage, StrikeKind.Pierce, from) });
  } });
}
/** Each god's own blow and skill. `target` is his foe, within his notice; `gap` how far it stands. */
function act(town: CombatTown, s: State, odin: Person, h: Hero, target: Monster | null, gap: number): void {
  striking = h.id;
  const blow = town.blowStrength(odin), now = town.time, r = aesirRules;
  switch (h.id) {
    case 'thor': {
      const t = r.thor, might = aesirUp(town, 'thor-girdle') ? t.girdle.power : 1;
      if (target && gap <= t.reach && now >= h.ready) {
        for (const m of within(town, target.position, t.round, t.most)) hit(town, odin, m, f(blow * t.power * might), StrikeKind.Crush, h.position);
        h.ready = now + t.every;
        h.struckAt = now;
        record(town, s, { god: h.id, kind: 'strike', from: { ...h.position }, to: { ...target.position }, radius: t.round, span: 0 });
      }
      if (now >= h.skillReady) {
        const bolts: Point[] = [];
        for (let k = aesirUp(town, 'thor-storm') ? t.thunder.storm : 1; k > 0; --k) {
          const at = knot(town, h.position, t.thunder.reach, t.thunder.round, bolts);
          if (!at) break;
          bolts.push(at);
          for (const m of within(town, at, t.thunder.round, t.thunder.most)) hit(town, odin, m, f(blow * t.thunder.power * might), StrikeKind.Splash, at);
          // The bolt itself is the one Thor's visits call down (`world-thor.ts`, its thunder `god-sounds.ts`).
          town.thor.bolts.push({ serial: town.thor.nextBolt++, kind: BoltKind.Hammer, at: now, position: { ...at } });
          record(town, s, { god: h.id, kind: 'thunder', from: { ...h.position }, to: at, radius: t.thunder.round, span: 0 });
        }
        if (bolts.length) [h.skillReady, h.castAt] = [now + t.thunder.every, now];
        else h.skillReady = now + 0.5;
      }
      if (aesirUp(town, 'thor-mjolnir') && now >= h.extraReady) {
        const far = creaturesNear(town, h.position, t.hammer.reach, true).filter((m) => foe(m) && distance(m.position, h.position) <= t.hammer.reach).at(-1);
        if (!far) h.extraReady = now + 0.5;
        else {
          const from = { ...h.position }, to = { ...far.position }, len = Math.max(0.01, distance(from, to)),
            flight = t.hammer.flight * Math.max(0.6, len / 4);
          h.extraReady = now + t.hammer.every;
          h.castAt = now;
          record(town, s, { god: h.id, kind: 'hammer', from, to, radius: t.hammer.half, span: flight });
          s.flying.push({ god: h.id, at: now + flight, act: () => {
            const struck: Monster[] = [];
            for (const m of creaturesNear(town, { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 }, len / 2 + 1, true)) {
              if (struck.length >= t.hammer.most || !foe(m)) continue;
              const u = Math.max(0, Math.min(1, ((m.position.x - from.x) * (to.x - from.x) + (m.position.y - from.y) * (to.y - from.y)) / (len * len))),
                off = distance(m.position, { x: from.x + (to.x - from.x) * u, y: from.y + (to.y - from.y) * u });
              if (off <= t.hammer.half) struck.push(m);
            }
            for (const m of struck) hit(town, odin, m, f(blow * t.hammer.power * might), StrikeKind.Crush, from);
          } });
        }
      }
      return;
    }
    case 'loki': {
      const l = r.loki;
      if (target && gap <= l.reach && now >= h.ready) {
        for (const m of arc(town, h.position, target, l.reach, l.arc, l.most)) hit(town, odin, m, f(blow * l.power), StrikeKind.Single, h.position);
        [h.ready, h.struckAt] = [now + l.every, now];
      }
      if (now >= h.skillReady) {
        const placed: Point[] = [], wild = aesirUp(town, 'loki-logi'), round = wild ? l.fire.wide : l.fire.round;
        for (let k = aesirUp(town, 'loki-twin') ? 2 : 1; k > 0; --k) {
          const at = knot(town, h.position, l.fire.reach, round, placed);
          if (!at) break;
          placed.push(at);
          const lasts = wild ? l.fire.longer : l.fire.lasts;
          s.fires.push({ at, until: now + lasts, next: now, round, bewilder: aesirUp(town, 'loki-bewilder') });
          record(town, s, { god: h.id, kind: 'fire', from: { ...h.position }, to: at, radius: round, span: lasts });
        }
        if (placed.length) [h.skillReady, h.castAt] = [now + l.fire.every, now];
        else h.skillReady = now + 0.5;
      }
      return;
    }
    case 'freyja': {
      const y = r.freyja;
      if (target && gap <= y.reach && now >= h.ready) {
        const from = { ...h.position }, id = target.id, flight = y.flight * Math.max(0.5, gap / 3);
        record(town, s, { god: h.id, kind: 'bolt', from, to: { ...target.position }, radius: 0.4, span: flight });
        s.flying.push({ god: h.id, at: now + flight, act: () => {
          const m = town.beasts.find((b) => b.id === id);
          if (m) hit(town, odin, m, f(blow * y.power), StrikeKind.Single, from);
        } });
        [h.ready, h.struckAt] = [now + (aesirUp(town, 'freyja-falcon') ? y.falcon : y.every), now];
      }
      if (now >= h.skillReady) {
        const wide = aesirUp(town, 'freyja-necklace'), reach = wide ? y.mend.wide : y.mend.reach,
          hurt = peopleNear(town, h.position, reach, (p) => isTreeBorn(p) && p.health > 0 && p.health < 0.8 && distance(p.position, h.position) <= reach);
        if (hurt.length) {
          for (const p of hurt) p.health = Math.min(1, p.health + (wide ? y.mend.more : y.mend.amount));
          [h.skillReady, h.castAt] = [now + y.mend.every, now];
          record(town, s, { god: h.id, kind: 'mend', from: { ...h.position }, to: { ...h.position }, radius: reach, span: 0 });
        } else h.skillReady = now + 0.5;
      }
      if (aesirUp(town, 'freyja-valkyries') && now >= h.extraReady) {
        const v = y.valkyries, marks: Point[] = [];
        for (let k = v.spears; k > 0; --k) {
          const at = knot(town, h.position, v.reach, v.round, marks);
          if (!at) break;
          marks.push(at);
          record(town, s, { god: h.id, kind: 'spear', from: { ...h.position }, to: at, radius: v.round, span: 0.25 });
          s.flying.push({ god: h.id, at: now + 0.25, act: () => { for (const m of within(town, at, v.round, v.most)) hit(town, odin, m, f(blow * v.power), StrikeKind.Pierce, at); } });
        }
        h.extraReady = now + (marks.length ? v.every : 0.5);
      }
      return;
    }
    case 'tyr': {
      const t = r.tyr;
      if (target && gap <= t.reach && now >= h.ready) {
        for (const m of arc(town, h.position, target, t.reach, t.arc, t.most)) hit(town, odin, m, f(blow * t.power), StrikeKind.Cleave, h.position);
        [h.ready, h.struckAt] = [now + t.every, now];
      }
      if (now >= h.skillReady) {
        const round = within(town, h.position, t.sweep.round, t.sweep.most);
        if (round.length >= t.sweep.least) {
          const bind = aesirUp(town, 'tyr-gleipnir');
          for (const m of round) {
            hit(town, odin, m, f(blow * t.sweep.power), StrikeKind.Cleave, h.position);
            if (bind) holdFast(m, now + t.sweep.bind);
          }
          [h.skillReady, h.castAt] = [now + (aesirUp(town, 'tyr-shield') ? t.sweep.shield : t.sweep.every), now];
          record(town, s, { god: h.id, kind: 'sweep', from: { ...h.position }, to: { ...h.position }, radius: t.sweep.round, span: 0 });
        } else h.skillReady = now + 0.4;
      }
      return;
    }
    case 'heimdall': {
      if (now >= h.skillReady) {
        if (horn(town, s, h)) return;
        h.skillReady = now + 0.08;
      }
      const sword = r.heimdall;
      if (target && gap <= sword.reach && now >= h.ready) {
        hit(town, odin, target, f(blow * sword.power), StrikeKind.Cleave, h.position);
        [h.ready, h.struckAt] = [now + sword.every, now];
      }
      return;
    }
    case 'skadi': {
      const reach = reachOf(town, h);
      if (target && gap <= reach && now >= h.ready) drawBow(town, s, odin, h, target, blow, reach);
      return;
    }
    case 'freyr': {
      const { boar } = r.freyr;
      if (now >= h.skillReady && !s.boar) {
        const reach = boar.reach + (aesirUp(town, 'freyr-reach') ? boar.farther : 0),
          most = boar.most + (aesirUp(town, 'freyr-breach') ? boar.more : 0),
          at = knot(town, h.position, reach, boar.half * 2),
          charge = at && planBoarCharge(town, h.position, at, { ...boar, reach, most });
        if (charge) {
          s.boar = { charge, damage: f(blow * boar.power) };
          h.castAt = now;
          h.skillReady = now + boar.every;
          const lean = charge.to.x - charge.to.y - (charge.from.x - charge.from.y);
          if (Math.abs(lean) > 0.05) h.facing = lean > 0 ? 1 : -1;
          record(town, s, { god: h.id, kind: 'boar', from: charge.from, to: charge.to, radius: boar.half, span: charge.span });
          return;
        }
        h.skillReady = now + 0.2;
      }
      if (target && gap <= r.freyr.reach && now >= h.ready) {
        hit(town, odin, target, f(blow * r.freyr.power), StrikeKind.Pierce, h.position);
        [h.ready, h.struckAt] = [now + r.freyr.every, now];
      }
      return;
    }
  }
}
/** Each tick: the gods who have joined fight beside Odin. */
export function castAesir(town: CombatTown): void {
  const joined = aesirJoined(town), s = joined.length ? stateOf(town) : states.get(town);
  if (!s) return;
  const odin = odinOf(town), now = town.time, dt = 1 / 60, r = aesirRules;
  s.heroes = s.heroes.filter((h) => joined.includes(h.id));
  if (!odin || odin.health <= 0 || odin.downedAt >= 0) {
    setAura(town, null);
    return;
  }
  for (const [i, id] of joined.entries())
    if (!s.heroes.some((h) => h.id === id)) {
      const at = town.grid.nearestWalkable(sideOf(odin, i));
      s.heroes.push({ id, position: at, facing: 1, health: 1, down: -1, foe: -1, ready: now, skillReady: now + 1.5, struckAt: -1, castAt: -1, extraReady: now + 2 });
      record(town, s, { god: id, kind: 'join', from: at, to: at, radius: 0, span: 0 });
    }
  // Shots, throws and spears in flight land; Loki's fires burn.
  if (s.flying.length) {
    const due = s.flying.filter((x) => x.at <= now);
    if (due.length) {
      s.flying = s.flying.filter((x) => x.at > now);
      for (const x of due) {
        striking = x.god;
        x.act();
      }
    }
  }
  if (s.fires.length) {
    const l = r.loki.fire, blow = town.blowStrength(odin);
    s.fires = s.fires.filter((fire) => fire.until > now);
    striking = 'loki';
    for (const fire of s.fires) {
      if (now < fire.next) continue;
      const first = fire.bewilder;
      fire.next = now + l.tick;
      for (const m of within(town, fire.at, fire.round, l.most)) {
        hit(town, odin, m, f(blow * l.power), StrikeKind.Splash, fire.at);
        if (first) holdFast(m, now + l.bewilder);
      }
      fire.bewilder = false;
    }
  }
  if (s.boar) {
    const { charge, damage } = s.boar;
    striking = 'freyr';
    if (stepBoarCharge(town, charge, (m) => hit(town, odin, m, damage, StrikeKind.Crush, charge.from))) s.boar = undefined;
  }
  let aura: Parameters<typeof setAura>[1] = null;
  s.heroes.forEach((h, i) => {
    if (h.down >= 0) {
      if (now < h.down) return;
      Object.assign(h, { down: -1, health: 1, foe: -1, position: town.grid.nearestWalkable(sideOf(odin, i)) });
    }
    const reach = reachOf(town, h), notice = Math.max(r.notice, reach);
    const marked = h.id === 'skadi' ? quarry(town, s, odin, h, reach, notice) : null;
    let target = marked ?? (h.foe >= 0 ? town.beasts.find((m) => m.id === h.foe) : undefined);
    if (!target || !foe(target) || distance(target.position, odin.position) > notice + 1) {
      target = creaturesNear(town, odin.position, notice, true).find((m) => foe(m) && distance(m.position, odin.position) <= notice);
    }
    h.foe = target?.id ?? -1;
    const completeAction = h.id === 'heimdall' || h.id === 'skadi' || h.id === 'freyr';
    const recovering = completeAction && ((h.castAt >= 0 && now - h.castAt < aesirActionSeconds.call) ||
      (h.struckAt >= 0 && now - h.struckAt < aesirActionSeconds.strike));
    if (!recovering) {
      walk(town, h, target ? target.position : sideOf(odin, i), target ? reach * 0.8 : 0.2, dt);
      act(town, s, odin, h, target ?? null, target ? distance(h.position, target.position) : Infinity);
    }
    if (h.id === 'tyr') {
      const oath = aesirUp(town, 'tyr-oath'), a = r.tyr.aura;
      aura = { at: { ...h.position }, reach: oath ? a.oathReach : a.reach, boost: oath ? a.oathBoost : a.boost };
    }
    // What stands at him bites him, each by its own bite a second.
    let hurt = 0;
    for (const m of creaturesNear(town, h.position, 0.8))
      if (foe(m) && distance(m.position, h.position) <= 0.8) {
        const breed = lairBreed(town.world, m);
        hurt += (breed.bite * m.strength * (m.raider ? siegeRaids.raiderBite : 1)) / Math.max(0.3, breed.pause);
      }
    if (hurt > 0) h.health = f(h.health - (hurt * dt) / healthOf(town, h.id));
    if (h.health <= 0) {
      h.down = now + r.back;
      h.foe = -1;
      if (h.id === 'skadi') s.hunt = undefined;
      record(town, s, { god: h.id, kind: 'fall', from: { ...h.position }, to: { ...h.position }, radius: 0, span: 0 });
    }
  });
  setAura(town, aura);
}
