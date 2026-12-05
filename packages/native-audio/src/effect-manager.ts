// Which sounds get a mixer slot: priorities, intervals and the limits that keep a crowd legible.
import { Cue, Sound, isHitCue } from './sound-types';
export interface EffectStatistics {
  effects: number;
  accepted: number;
  dropped: number;
  replaced: number;
}
interface Slot {
  token: bigint;
  cue: Cue;
  priority: number;
  boss: boolean;
}
const slot = (): Slot => ({ token: 0n, cue: Cue.Place, priority: 0, boss: false });
/** A boss's blows and patterns (the user, 2026-12-02: "when the giants attack / use skills, make sound effects play"):
 * above the melee and the horde's arrival, two voices of a cue at once, keyed apart from the same cue of the crowd. */
export const bossVoice = { priority: 7, most: 2, interval: 0.12, keyOffset: 128 } as const;
/** A giant's war cry: an event above the melee and the bosses' blows, two at most, one a second, never in the crowd. */
export const giantCry = { priority: 9, most: 2, interval: 1 } as const;
const statistics = (): EffectStatistics => ({
  effects: 0,
  accepted: 0,
  dropped: 0,
  replaced: 0,
});
function priority(cue: Cue): number {
  if (isHitCue(cue)) return 3;
  switch (cue) {
    case Cue.Alarm:
    case Cue.RallyCall:
      return 10;
    case Cue.GiantCry:
      return giantCry.priority;
    case Cue.DenFall:
    case Cue.WaveHorn:
    case Cue.BossArrive:
      return 6;
    case Cue.BossSlam:
      return 5;
    case Cue.GearClack:
    case Cue.SproutVoice:
      return 2;
    case Cue.LifeRise:
      return 5;
    case Cue.LifeFold:
    case Cue.SproutPop:
    case Cue.Shatter:
      return 3;
    case Cue.Click:
    case Cue.Order:
    case Cue.Refuse:
    case Cue.Open:
    case Cue.StockOpen:
    case Cue.StockClose:
    // Odin's heart in danger is never lost under a melee.
    case Cue.Heartbeat:
      return 8;
    case Cue.StockArrive:
    case Cue.DuskHorn:
    case Cue.Notice:
    case Cue.Complete:
    case Cue.Growth:
    case Cue.Discover:
    case Cue.Unseal:
    case Cue.ThunderCrack:
    case Cue.ThunderStrike:
      return 9;
    case Cue.Slam:
    case Cue.Swing:
      return 4;
    case Cue.Place:
    case Cue.Demolish:
    case Cue.TreeFall:
    case Cue.Coins:
    case Cue.ThunderClap:
    case Cue.ThunderRumble:
      return 4;
    default:
      return 2;
  }
}
function interval(cue: Cue): number {
  if (isHitCue(cue)) return 0.05;
  switch (cue) {
    case Cue.RallyCall:
      return 0.5;
    case Cue.Heartbeat:
      return 0.3;
    case Cue.Lyre:
      return 0.5;
    // A pattern lasts a bar and a half; the song's pulses come every two beats.
    case Cue.SkaldDrum:
      return 0.4;
    case Cue.SkaldHorn:
      return 1.5;
    case Cue.GearClack:
      return 0.12;
    case Cue.StockOpen:
    case Cue.StockClose:
      return 0.08;
    case Cue.StockArrive:
      return 0.3;
    case Cue.DuskHorn:
      return 4;
    case Cue.GiantCry:
      return giantCry.interval;
    // A chorus is several voices in one instant; the page spaces them, the mixer only counts them.
    case Cue.SproutVoice:
      return 0;
    case Cue.SproutPop:
      return 0.03;
    case Cue.Shatter:
      return EffectManager.deathGap;
    case Cue.LifeRise:
    case Cue.LifeFold:
      return 0.15;
    case Cue.Click:
      return 0.04;
    case Cue.Order:
    case Cue.Place:
    case Cue.Open:
      return 0.08;
    case Cue.Refuse:
      return 0.2;
    case Cue.Notice:
    case Cue.Complete:
      return 0.3;
    case Cue.Growth:
    case Cue.Coins:
    case Cue.Discover:
    case Cue.Unseal:
      return 0.5;
    case Cue.Alarm:
      return 1;
    case Cue.Chop:
    case Cue.Mine:
    case Cue.Hammer:
      return 0.12;
    case Cue.TreeFall:
    case Cue.Slam:
      return 0.4;
    case Cue.BossArrive:
      return 2;
    case Cue.BossSlam:
      return 0.3;
    case Cue.DenFall:
      return 0.6;
    case Cue.WaveHorn:
      return 4;
    case Cue.Raven:
      return 4;
    case Cue.Pig:
      return 1.25;
    case Cue.Chicken:
      return 1.5;
    case Cue.Dog:
      return 2;
    case Cue.ThunderCrack:
    case Cue.ThunderStrike:
    case Cue.ThunderClap:
    case Cue.ThunderRumble:
      return 1.5;
    default:
      return 0.1;
  }
}
const interaction = (cue: Cue): boolean =>
  cue === Cue.Click ||
  cue === Cue.Order ||
  cue === Cue.Place ||
  cue === Cue.Refuse ||
  cue === Cue.Open ||
  cue === Cue.RallyCall ||
  cue === Cue.StockOpen ||
  cue === Cue.StockClose;
const thunder = (cue: Cue): boolean => cue >= Cue.ThunderCrack && cue <= Cue.ThunderRumble;
/** The many small sounds of a melee; together they never hold more than `maxCrowd` slots. */
export const crowdCue = (cue: Cue): boolean =>
  isHitCue(cue);
/** The horde's share of the melee: its bites and spit never hold more than `maxHorde` of the crowd's slots, so the
 * blows of Odin and his tree children always have room. */
export const hordeCue = (cue: Cue): boolean => cue === Cue.Bite || cue === Cue.WallHit || cue === Cue.Spit;
/** A skald's instruments: lyre, drum and horn together hold at most `EffectManager.maxSkald` voices. */
export const skaldCue = (cue: Cue): boolean => cue === Cue.Lyre || cue === Cue.SkaldDrum || cue === Cue.SkaldHorn;
export class EffectManager {
  static readonly maxEffects = 8;
  static readonly maxCrowd = 6;
  static readonly maxHorde = 3;
  /** Voices of one hit cue at once; a clip is short, so three is a flurry and not a smear. */
  static readonly maxPerHit = 3;
  /** Tree-child voices at once, and pops at once: a hundred units are a handful of voices. */
  static readonly maxSprout = 4;
  /** Skald instrument voices at once, whatever the number of skalds: one pattern and its answer. */
  static readonly maxSkald = 2;
  /** Enemies breaking at once, and the least time between two: thirty deaths a second are busy, not loud. They sit
   * beside the crowd's slots, never taking a blow's. */
  static readonly maxDeaths = 2;
  static readonly deathGap = 0.07;
  private slots: Slot[] = Array.from({ length: EffectManager.maxEffects }, slot);
  private nextAllowed = new Float64Array(256);
  private now = 0;
  private serial = 1n;
  private totals = statistics();
  request(sound: Sound): bigint {
    const reject = () => {
      ++this.totals.dropped;
      return 0n;
    };
    if (
      sound.cue === Cue.Music ||
      (sound.cue & 0xff) >= Cue.Count ||
      !Number.isFinite(sound.gain) ||
      sound.gain <= 0 ||
      !Number.isFinite(sound.pan)
    )
      return reject();
    const boss = sound.boss === true && sound.cue !== Cue.GiantCry,
      key = boss ? sound.cue + bossVoice.keyOffset : sound.cue,
      rank = boss ? bossVoice.priority : priority(sound.cue);
    let chosen = -1;
    if (this.now + 1e-9 < this.nextAllowed[key]) return reject();
    let same = 0,
      oldest = -1,
      crowd = 0,
      horde = 0,
      skald = 0,
      quietest = -1;
    for (let i = 0; i < EffectManager.maxEffects; ++i) {
      const s = this.slots[i];
      if (!s.token && chosen < 0) chosen = i;
      if (s.token && s.cue === sound.cue && s.boss === boss) {
        ++same;
        if (oldest < 0 || s.token < this.slots[oldest].token) oldest = i;
      }
      if (s.token && !s.boss && hordeCue(s.cue)) ++horde;
      if (s.token && skaldCue(s.cue)) ++skald;
      if (s.token && !s.boss && crowdCue(s.cue)) {
        ++crowd;
        const q = quietest >= 0 ? this.slots[quietest] : null;
        if (!q || s.priority < q.priority || (s.priority === q.priority && s.token < q.token)) quietest = i;
      }
    }
    const limit = boss
      ? bossVoice.most
      : interaction(sound.cue) ||
      sound.cue === Cue.Alarm ||
      sound.cue === Cue.TreeFall ||
      sound.cue === Cue.Raven ||
      sound.cue === Cue.Pig ||
      sound.cue === Cue.Chicken ||
      sound.cue === Cue.Dog ||
      sound.cue === Cue.Growth ||
      sound.cue === Cue.WaveHorn ||
      sound.cue === Cue.DenFall ||
      sound.cue === Cue.BossArrive ||
      sound.cue === Cue.BossSlam ||
      sound.cue === Cue.RallyCall ||
      sound.cue === Cue.DuskHorn ||
      sound.cue === Cue.StockArrive ||
      thunder(sound.cue)
        ? 1
        : isHitCue(sound.cue)
          ? EffectManager.maxPerHit
          : sound.cue === Cue.SproutVoice || sound.cue === Cue.SproutPop
            ? EffectManager.maxSprout
            : sound.cue === Cue.Shatter
              ? EffectManager.maxDeaths
              : sound.cue === Cue.GiantCry
                ? giantCry.most
                : 2;
    if (same >= limit) {
      if (!interaction(sound.cue)) return reject();
      chosen = oldest;
    }
    if (!boss && hordeCue(sound.cue) && horde >= EffectManager.maxHorde) return reject();
    if (skaldCue(sound.cue) && skald >= EffectManager.maxSkald) return reject();
    // A full crowd yields only to a more important crowd sound, never to one of its own rank.
    if (!boss && crowdCue(sound.cue) && crowd >= EffectManager.maxCrowd) {
      if (priority(sound.cue) <= this.slots[quietest].priority) return reject();
      chosen = quietest;
    }
    if (chosen < 0) {
      let lowest = 0;
      for (let i = 1; i < EffectManager.maxEffects; ++i) {
        const a = this.slots[i],
          b = this.slots[lowest];
        if (a.priority < b.priority || (a.priority === b.priority && a.token < b.token)) lowest = i;
      }
      if (rank <= this.slots[lowest].priority) return reject();
      chosen = lowest;
    }
    if (this.slots[chosen].token) ++this.totals.replaced;
    let token = this.serial;
    this.serial = BigInt.asUintN(64, this.serial + 1n);
    if (!token) {
      token = this.serial;
      this.serial = BigInt.asUintN(64, this.serial + 1n);
    }
    this.slots[chosen] = { token, cue: sound.cue, priority: rank, boss };
    this.nextAllowed[key] = this.now + (boss ? bossVoice.interval : interval(sound.cue));
    ++this.totals.accepted;
    return token;
  }
  active(token: bigint): boolean {
    return !!token && this.slots.some((s) => s.token === token);
  }
  finish(token: bigint): void {
    const i = this.slots.findIndex((s) => !!token && s.token === token);
    if (i >= 0) this.slots[i] = slot();
  }
  advance(seconds: number): void {
    if (Number.isFinite(seconds) && seconds > 0) this.now += seconds;
  }
  clear(): void {
    this.slots = Array.from({ length: EffectManager.maxEffects }, slot);
    this.nextAllowed.fill(0);
    this.now = 0;
    this.totals = statistics();
  }
  statistics(): EffectStatistics {
    const result = { ...this.totals };
    for (let i = 0; i < EffectManager.maxEffects; ++i) result.effects += Number(!!this.slots[i].token);
    return result;
  }
}
