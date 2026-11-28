// Which sounds get a mixer slot: priorities, intervals and the limits that keep a crowd legible.
import { Cue, Sound, SpeechChannel, isHitCue, isOfferingCue } from './sound-types';
export interface EffectStatistics {
  effects: number;
  speech: number;
  selectedSpeech: number;
  nearbySpeech: number;
  accepted: number;
  dropped: number;
  replaced: number;
}
interface Slot {
  token: bigint;
  cue: Cue;
  speaker: number;
  priority: number;
}
const slot = (): Slot => ({ token: 0n, cue: Cue.Place, speaker: -2, priority: 0 });
const statistics = (): EffectStatistics => ({
  effects: 0,
  speech: 0,
  selectedSpeech: 0,
  nearbySpeech: 0,
  accepted: 0,
  dropped: 0,
  replaced: 0,
});
function priority(cue: Cue): number {
  if (isOfferingCue(cue)) return cue === Cue.OfferAccepted ? 9 : 8;
  if (isHitCue(cue)) return 3;
  switch (cue) {
    case Cue.Alarm:
    case Cue.RallyCall:
    case Cue.OdinCall:
      return 10;
    // A resident's own fall cuts through any crowd.
    case Cue.Downed:
      return 9;
    case Cue.BroodBreak:
      return 8;
    case Cue.Challenge:
    case Cue.Whirl:
    case Cue.AimedShot:
    case Cue.Volley:
    case Cue.RuneBurst:
    case Cue.FrostRing:
    case Cue.Mend:
    case Cue.Sanctuary:
    case Cue.Rally:
    case Cue.Dirge:
    // Odin's skills stand with the callings' skills; his spear's knocks over the crowd's blows.
    case Cue.GungnirThrow:
    case Cue.CallGround:
    case Cue.RootsBurst:
      return 7;
    case Cue.GungnirCatch:
    case Cue.RootsSink:
      return 5;
    case Cue.SpearKnock:
    case Cue.RootsCreak:
      return 4;
    case Cue.DenFall:
    case Cue.WaveHorn:
      return 6;
    case Cue.GearClack:
      return 2;
    case Cue.Whoosh:
    case Cue.SproutVoice:
      return 2;
    case Cue.LifeRise:
      return 5;
    case Cue.LifeFold:
    case Cue.SproutPop:
      return 3;
    case Cue.Spawn:
    // A bard's tune gives way to anything else that needs the slot.
    case Cue.Lyre:
      return 1;
    case Cue.Click:
    case Cue.Order:
    case Cue.Refuse:
    case Cue.Open:
    case Cue.StockOpen:
    case Cue.StockClose:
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
    case Cue.Fall:
      return 9;
    case Cue.Slam:
    case Cue.Swing:
      return 4;
    case Cue.Place:
    case Cue.Demolish:
    case Cue.Howl:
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
    case Cue.OdinCall:
    case Cue.CallGround:
      return 0.5;
    case Cue.SpearKnock:
      return 0.05;
    case Cue.GungnirThrow:
    case Cue.GungnirCatch:
    case Cue.RootsBurst:
    case Cue.RootsSink:
      return 0.15;
    case Cue.RootsCreak:
      return 0.3;
    case Cue.GearClack:
      return 0.12;
    case Cue.StockOpen:
    case Cue.StockClose:
      return 0.08;
    case Cue.StockArrive:
      return 0.3;
    case Cue.DuskHorn:
      return 4;
    case Cue.Whoosh:
      return 0.08;
    // A chorus is several voices in one instant; the page spaces them, the mixer only counts them.
    case Cue.SproutVoice:
      return 0;
    case Cue.SproutPop:
      return 0.03;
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
    case Cue.Howl:
      return 1;
    case Cue.Speech:
      return 0.25;
    case Cue.Chop:
    case Cue.Mine:
    case Cue.Hammer:
      return 0.12;
    case Cue.TreeFall:
    case Cue.Slam:
      return 0.4;
    case Cue.Fall:
      return 1;
    case Cue.SwarmDeath:
      return 0.08;
    case Cue.Spawn:
      return 0.3;
    case Cue.Challenge:
    case Cue.Whirl:
    case Cue.AimedShot:
    case Cue.Volley:
    case Cue.RuneBurst:
    case Cue.FrostRing:
    case Cue.Mend:
    case Cue.Sanctuary:
    case Cue.Rally:
    case Cue.Dirge:
      return 0.15;
    case Cue.Downed:
      return 0.1;
    case Cue.DenFall:
      return 0.6;
    case Cue.BroodBreak:
      return 3;
    case Cue.WaveHorn:
      return 4;
    case Cue.Lyre:
      return 2;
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
  isOfferingCue(cue) ||
  cue === Cue.Click ||
  cue === Cue.Order ||
  cue === Cue.Place ||
  cue === Cue.Refuse ||
  cue === Cue.Open ||
  cue === Cue.StockOpen ||
  cue === Cue.StockClose;
const thunder = (cue: Cue): boolean => cue >= Cue.ThunderCrack && cue <= Cue.ThunderRumble;
/** The many small sounds of a melee; together they never hold more than `maxCrowd` slots. */
export const crowdCue = (cue: Cue): boolean =>
  isHitCue(cue) || cue === Cue.Whoosh || cue === Cue.SwarmDeath || cue === Cue.Spawn;
export class EffectManager {
  static readonly maxEffects = 8;
  static readonly maxSelectedSpeech = 1;
  static readonly maxNearbySpeech = 2;
  static readonly maxSpeech = 3;
  static readonly maxConcurrent = 11;
  static readonly maxCrowd = 6;
  /** Voices of one hit cue at once; a clip is short, so three is a flurry and not a smear. */
  static readonly maxPerHit = 3;
  /** Tree-child voices at once, and pops at once: a hundred units are a handful of voices. */
  static readonly maxSprout = 4;
  private slots: Slot[] = Array.from({ length: EffectManager.maxConcurrent }, slot);
  private nextAllowed = new Float64Array(256);
  private nextSpeechAllowed = new Float64Array(EffectManager.maxSpeech);
  private now = 0;
  private serial = 1n;
  private totals = statistics();
  request(sound: Sound): bigint {
    if (sound.cue === Cue.SpeechStop) {
      this.stopSpeech(sound.speaker);
      return 0n;
    }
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
    const key = sound.cue;
    let chosen = -1,
      previous = -1;
    if (sound.cue === Cue.Speech) {
      if (
        sound.speaker < -1 ||
        !Number.isFinite(sound.duration) ||
        sound.duration <= 0 ||
        !Number.isFinite(sound.offset) ||
        sound.offset < 0 ||
        sound.offset >= sound.duration ||
        !Number.isFinite(sound.delay) ||
        sound.delay < 0 ||
        (sound.speechChannel !== SpeechChannel.Selected && sound.speechChannel !== SpeechChannel.Nearby)
      )
        return reject();
      const first =
        EffectManager.maxEffects +
        (sound.speechChannel === SpeechChannel.Selected ? 0 : EffectManager.maxSelectedSpeech);
      const last =
        first +
        (sound.speechChannel === SpeechChannel.Selected
          ? EffectManager.maxSelectedSpeech
          : EffectManager.maxNearbySpeech);
      for (let i = EffectManager.maxEffects; i < EffectManager.maxConcurrent; ++i)
        if (this.slots[i].token && this.slots[i].speaker === sound.speaker) previous = i;
      for (let i = first; i < last; ++i) {
        if (i === previous) {
          chosen = previous;
          break;
        }
        if (
          chosen < 0 &&
          !this.slots[i].token &&
          this.now + 1e-9 >= this.nextSpeechAllowed[i - EffectManager.maxEffects]
        )
          chosen = i;
      }
      if (chosen < 0) return reject();
    } else {
      if (this.now + 1e-9 < this.nextAllowed[key]) return reject();
      let same = 0,
        oldest = -1,
        crowd = 0,
        quietest = -1;
      for (let i = 0; i < EffectManager.maxEffects; ++i) {
        const s = this.slots[i];
        if (!s.token && chosen < 0) chosen = i;
        if (s.token && s.cue === sound.cue) {
          ++same;
          if (oldest < 0 || s.token < this.slots[oldest].token) oldest = i;
        }
        if (s.token && crowdCue(s.cue)) {
          ++crowd;
          const q = quietest >= 0 ? this.slots[quietest] : null;
          if (!q || s.priority < q.priority || (s.priority === q.priority && s.token < q.token)) quietest = i;
        }
      }
      const limit =
        interaction(sound.cue) ||
        sound.cue === Cue.Alarm ||
        sound.cue === Cue.Howl ||
        sound.cue === Cue.TreeFall ||
        sound.cue === Cue.Raven ||
        sound.cue === Cue.Pig ||
        sound.cue === Cue.Chicken ||
        sound.cue === Cue.Dog ||
        sound.cue === Cue.Growth ||
        sound.cue === Cue.BroodBreak ||
        sound.cue === Cue.WaveHorn ||
        sound.cue === Cue.DenFall ||
        // One lyre at a time: two bards never sound over each other.
        sound.cue === Cue.Lyre ||
        sound.cue === Cue.RallyCall ||
        sound.cue === Cue.OdinCall ||
        sound.cue === Cue.CallGround ||
        sound.cue === Cue.DuskHorn ||
        sound.cue === Cue.StockArrive ||
        thunder(sound.cue)
          ? 1
          : isHitCue(sound.cue) || sound.cue === Cue.SpearKnock
            ? EffectManager.maxPerHit
            : sound.cue === Cue.SproutVoice || sound.cue === Cue.SproutPop
              ? EffectManager.maxSprout
              : 2;
      if (same >= limit) {
        if (!interaction(sound.cue)) return reject();
        chosen = oldest;
      }
      // A full crowd yields only to a more important crowd sound, never to one of its own rank.
      if (crowdCue(sound.cue) && crowd >= EffectManager.maxCrowd) {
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
        if (priority(sound.cue) <= this.slots[lowest].priority) return reject();
        chosen = lowest;
      }
    }
    if (this.slots[chosen].token || previous >= 0) ++this.totals.replaced;
    if (previous >= 0 && previous !== chosen) this.slots[previous] = slot();
    let token = this.serial;
    this.serial = BigInt.asUintN(64, this.serial + 1n);
    if (!token) {
      token = this.serial;
      this.serial = BigInt.asUintN(64, this.serial + 1n);
    }
    this.slots[chosen] = { token, cue: sound.cue, speaker: sound.speaker, priority: priority(sound.cue) };
    if (sound.cue === Cue.Speech)
      this.nextSpeechAllowed[chosen - EffectManager.maxEffects] = this.now + interval(sound.cue);
    else this.nextAllowed[key] = this.now + interval(sound.cue);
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
  stopSpeech(speaker = -2): void {
    for (let i = EffectManager.maxEffects; i < EffectManager.maxConcurrent; ++i) {
      if (speaker !== -2 && this.slots[i].speaker !== speaker) continue;
      this.slots[i] = slot();
      this.nextSpeechAllowed[i - EffectManager.maxEffects] = this.now;
    }
  }
  advance(seconds: number): void {
    if (Number.isFinite(seconds) && seconds > 0) this.now += seconds;
  }
  clear(): void {
    this.slots = Array.from({ length: EffectManager.maxConcurrent }, slot);
    this.nextAllowed.fill(0);
    this.nextSpeechAllowed.fill(0);
    this.now = 0;
    this.totals = statistics();
  }
  statistics(): EffectStatistics {
    const result = { ...this.totals };
    for (let i = 0; i < EffectManager.maxEffects; ++i) result.effects += Number(!!this.slots[i].token);
    for (let i = EffectManager.maxEffects; i < EffectManager.maxConcurrent; ++i) {
      if (!this.slots[i].token) continue;
      ++result.speech;
      if (i < EffectManager.maxEffects + EffectManager.maxSelectedSpeech) ++result.selectedSpeech;
      else ++result.nearbySpeech;
    }
    return result;
  }
}
