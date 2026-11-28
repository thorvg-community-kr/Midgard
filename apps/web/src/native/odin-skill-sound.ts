// What Odin's skills sound like, read from `odinCasts`: Gungnir's throw and its catch (the knocks of the enemies it
// passes are blows, `game-combat-sound.ts`), the Allfather's Call in his own voice over the ground's answer with the
// tree children's glad chorus as its front passes them, and the roots bursting, straining and sinking back.
import { distance, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { odinCasts, odinSkillRules, type OdinCast } from '../../../../packages/engine/src/odin-skills';
import type { Person } from '../../../../packages/engine/src/person';
import type { Town } from '../../../../packages/engine/src/town';
import { Cue, Sound } from '../../../../packages/native-audio/src';
import { sproutCheer, type SproutSoundApp } from './sprout-sound';

/** Levels against a blow, the floor that keeps Odin's own skill heard at any zoom, and the roots' creak. */
export const odinSkillSoundRules = {
  throwLevel: 0.9,
  catchLevel: 0.8,
  groundLevel: 0.85,
  burstLevel: 0.9,
  creakLevel: 0.7,
  sinkLevel: 0.75,
  floor: 0.3,
  /** The roots creak this long after they rise, then again every so often while they hold. */
  creakAfter: 0.12,
  creakEvery: 1.6,
  /** No creak begins this close to the roots letting go. */
  creakBefore: 0.6,
};
interface Heard {
  caught: boolean;
  sunk: boolean;
  nextCreak: number;
}
class OdinSkillSoundState {
  next = 0;
  casts = new Map<number, Heard>();
  constructor(readonly town: Town) {}
}
const states = new WeakMap<SproutSoundApp, OdinSkillSoundState>();

function placed(app: SproutSoundApp, cue: Cue, at: Point, level: number, floor = odinSkillSoundRules.floor): void {
  const sound = app.spatial(cue, at);
  sound.gain = Math.fround(Math.min(1, Math.max(floor, sound.gain * level)));
  if (app.cues.length < 32) app.cues.push(sound);
}
/** When the roots of a cast let go: the last hold's end, or at once after rising when they took nobody. */
const letGo = (cast: OdinCast): number => cast.ends - odinSkillRules.roots.sink;
function begin(app: SproutSoundApp, cast: OdinCast, seconds: number, now: number): Heard {
  const rules = odinSkillSoundRules,
    heard: Heard = { caught: false, sunk: false, nextCreak: cast.at + odinSkillRules.roots.rise + rules.creakAfter };
  if (cast.skill === 'gungnir') placed(app, Cue.GungnirThrow, cast.from, rules.throwLevel);
  else if (cast.skill === 'call') {
    // His voice is the call itself: sent whole, placed only by its pan, and carried over any fight like the rally.
    app.cues.push(new Sound(Cue.OdinCall, 1, app.spatial(Cue.OdinCall, cast.from).pan));
    placed(app, Cue.CallGround, cast.from, rules.groundLevel);
    const call = odinSkillRules.call;
    sproutCheer(
      app,
      seconds,
      cast.heartened
        .map((id) => app.town.person(id))
        .filter((p): p is Person => !!p)
        .map((person) => ({
          person,
          reached: cast.at + Math.min(1, distance(person.position, cast.from) / cast.radius) * call.front - now,
        })),
    );
  } else placed(app, Cue.RootsBurst, cast.to, rules.burstLevel);
  return heard;
}
/** Hears Odin's skills this frame: each cast once as it begins, then its catch, creaks and sinking on time. */
export function odinSkillSounds(app: SproutSoundApp, seconds: number): void {
  let state = states.get(app);
  const town = app.town,
    casts = odinCasts(town);
  if (!state || state.town !== town) {
    state = new OdinSkillSoundState(town);
    // A town that is opened is not heard casting what it cast before.
    state.next = (casts.at(-1)?.serial ?? -1) + 1;
    states.set(app, state);
  }
  const rules = odinSkillSoundRules,
    now = town.clock();
  for (const cast of casts) {
    let heard = state.casts.get(cast.serial);
    if (!heard) {
      if (cast.serial < state.next) continue;
      state.next = cast.serial + 1;
      state.casts.set(cast.serial, (heard = begin(app, cast, seconds, now)));
    }
    if (cast.skill === 'gungnir' && !heard.caught && now >= cast.ends) {
      heard.caught = true;
      placed(app, Cue.GungnirCatch, odinOf(town)?.position ?? cast.from, rules.catchLevel);
    }
    if (cast.skill !== 'roots' || heard.sunk) continue;
    if (cast.held.length && now >= heard.nextCreak && now < letGo(cast) - rules.creakBefore) {
      heard.nextCreak = now + rules.creakEvery;
      placed(app, Cue.RootsCreak, cast.to, rules.creakLevel, 0);
    }
    if (now >= letGo(cast)) {
      heard.sunk = true;
      placed(app, Cue.RootsSink, cast.to, rules.sinkLevel);
    }
  }
  const kept = new Set(casts.map((cast) => cast.serial));
  for (const serial of state.casts.keys()) if (!kept.has(serial)) state.casts.delete(serial);
}
