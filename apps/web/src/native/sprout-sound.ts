// The sounds of the tree children: Give life (the wood rising, the tree folding down, a pop for each one that stands
// up), their small voices, the band's answer to a rally, and the budget that keeps a hundred of them a handful of
// voices. Their voices are tones in the mixer's effect slots (`Cue.SproutVoice`), never a resident's speech.
import { buzz, hapticRules } from './haptics';
import { slotOf } from '../../../../packages/engine/src/night-roles';
import { mergeCalls, type MergeCall } from '../../../../packages/engine/src/merge-calls';
import { recentMerges, type Merge } from '../../../../packages/engine/src/sprout-merge';
import type { Point } from '../../../../packages/engine/src/geometry';
import { distance } from '../../../../packages/engine/src/geometry';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { Activity, TreeWorkKind, type Person } from '../../../../packages/engine/src/person';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { givingLife, isSprout } from '../../../../packages/engine/src/sprouts';
import type { Town } from '../../../../packages/engine/src/town';
import { unitTypeOf, unitTypes } from '../../../../packages/engine/src/unit-types';
import { treePosition } from '../../../../packages/engine/src/world-map';
import {
  Cue,
  Sound,
  VoiceLine,
  sproutSeed,
  toneDuration,
  toneLead,
  voiceSeed,
  voiceVolume,
} from '../../../../packages/native-audio/src';

/** The budget of a crowd, and the timing of what a tree child is heard doing. */
export const sproutSoundRules = {
  /** Tree-child voices that may begin in any one second, whatever they say. */
  voicesPerSecond: 6,
  /** The end of a tree child: seconds between two peeps, and the most peeps in any one second. */
  goneGap: 0.11,
  gonePerSecond: 4,
  /** Give life: the tree folds, then one pop a unit, this far apart; this many of the new ones also speak. */
  foldToPop: 0.14,
  popGap: 0.11,
  madeVoices: 3,
  /** The band's answer: this many voices at most, this long after Odin's call began, this far apart. */
  answerVoices: 4,
  answerAfter: 0.8,
  answerSpread: 0.07,
  /** One tree child at work is heard about this often, in seconds: the shortest and the longest wait. */
  workEvery: [7, 12],
  /** Levels against a resident's line. */
  madeLevel: 0.75,
  answerLevel: 0.9,
  workLevel: 0.5,
  goneLevel: 0.7,
  popLevel: 0.8,
  riseLevel: 0.9,
  foldLevel: 0.8,
  /** A merge: the fold's growth over its pop, this long after the fold (the three running in). */
  mergeStand: 0.32,
  growthLevel: 0.6,
};
export interface SproutSoundApp {
  town: Town;
  cues: Sound[];
  renderer: { visible(at: Point): boolean };
  spatial(cue: Cue, at: Point): Sound;
}
interface Known {
  at: Point;
  seed: number;
}
class SproutSoundState {
  heardTree = 0n;
  /** The tree children alive at the last frame: where each stood and its voice. */
  alive = new Map<number, Known>();
  /** When the recent voices began, and the recent peeps among them. */
  began: number[] = [];
  gone: number[] = [];
  /** Sounds that wait for their moment: a pop for each unit, the answer after the call. */
  waiting: { at: number; sound: Sound; voice: boolean }[] = [];
  nextWork = -1;
  /** The tree Odin holds his spear to, once its rising wood has been started; -1 with none. */
  rising = -1;
  /** A day has begun and its cheer is still to be heard (`dawnCheer`): the formation's, or everyone's at the ending. */
  cheer: false | 'formation' | 'all' = false;
  /** The merge calls whose rise, and the merges whose fold, have been heard. */
  risen = new WeakSet<MergeCall>();
  folded = new WeakSet<Merge>();
  constructor(readonly town: Town) {}
}
const states = new WeakMap<SproutSoundApp, SproutSoundState>();
// A voice is a little apart by its kind (worker, warrior, archer, mage): four colours of one small chorus.
const seedOf = (person: Person): number => sproutSeed(voiceSeed(person.look, person.id), unitTypes.findIndex((t) => t.id === unitTypeOf(person)));
const standing = (person: Person): boolean => isSprout(person) && person.health > 0 && person.downedAt < 0;

function placed(app: SproutSoundApp, cue: Cue, at: Point, level: number): Sound | null {
  const sound = app.spatial(cue, at);
  sound.gain = Math.fround(Math.min(1, sound.gain * level));
  return sound.gain > 0.03 ? sound : null;
}
/** One line in a tree child's own voice, or null where it would not be heard. */
function line(app: SproutSoundApp, which: VoiceLine, seed: number, at: Point, level: number): Sound | null {
  const sound = placed(app, Cue.SproutVoice, at, level * voiceVolume());
  if (!sound) return null;
  sound.line = which;
  sound.seed = seed;
  sound.duration = Math.fround(toneLead + toneDuration(which, seed, 0) + 0.08);
  return sound;
}
/** True when one more voice fits the crowd's budget now; it is then counted. */
function admit(state: SproutSoundState, now: number, peep = false): boolean {
  const rules = sproutSoundRules;
  state.began = state.began.filter((t) => now - t < 1 && t <= now + 2);
  state.gone = state.gone.filter((t) => now - t < 1 && t <= now);
  if (state.began.filter((t) => t <= now).length >= rules.voicesPerSecond) return false;
  if (peep && (state.gone.length >= rules.gonePerSecond || now - (state.gone.at(-1) ?? -1) < rules.goneGap)) return false;
  state.began.push(now);
  if (peep) state.gone.push(now);
  return true;
}
function push(app: SproutSoundApp, sound: Sound | null): void {
  if (sound && app.cues.length < 32) app.cues.push(sound);
}
function stateOf(app: SproutSoundApp): SproutSoundState {
  let state = states.get(app);
  if (!state || state.town !== app.town) {
    state = new SproutSoundState(app.town);
    // A town that is opened is not a town being made: its people and its past events are not heard.
    for (const event of app.town.treeEvents()) if (event.serial >= state.heardTree) state.heardTree = event.serial + 1n;
    for (const person of app.town.people()) if (standing(person)) state.alive.set(person.id, { at: { ...person.position }, seed: seedOf(person) });
    states.set(app, state);
  }
  return state;
}
/** Odin has set his spear to a tree: living wood rises for about a second before the tree wakes. */
export function beginGiveLife(app: SproutSoundApp, tree: Point): void {
  push(app, placed(app, Cue.LifeRise, tree, sproutSoundRules.riseLevel));
}
/** The band's answer to Odin's call: a few of the tree children who come, as one short chorus, once. */
function answer(app: SproutSoundApp, state: SproutSoundState, seconds: number): void {
  const rules = sproutSoundRules,
    odin = odinOf(app.town),
    members = new Set(app.town.band?.members ?? []),
    band = app.town.people().filter((p) => standing(p) && members.has(p.id));
  if (!odin || !band.length) return;
  band
    .sort((a, b) => distance(a.position, odin.position) - distance(b.position, odin.position) || a.id - b.id)
    .slice(0, rules.answerVoices)
    .forEach((p, i) => {
      // Heard from where Odin stands: the chorus is the band's, not one far unit's.
      const sound = line(app, VoiceLine.SproutAnswer, seedOf(p), odin.position, rules.answerLevel);
      if (sound) state.waiting.push({ at: seconds + rules.answerAfter + i * rules.answerSpread, sound, voice: true });
    });
}
/**
 * The day begins: the tree children of the formation cheer as they run to their places (the user, 2026-12-02: "the horn
 * sounds and they go 'wa-wa-wa-wa' into the formation"), a short chorus of the answer's lines, rationed as the answer is.
 */
export function dawnCheer(app: SproutSoundApp, all = false): void {
  stateOf(app).cheer = all ? 'all' : 'formation';
}
function cheerNow(app: SproutSoundApp, state: SproutSoundState, seconds: number): void {
  // The ending's cheer is everyone's and glad (the made line's little rise); a dawn's is the formation's answer.
  const all = state.cheer === 'all';
  state.cheer = false;
  const rules = sproutSoundRules, odin = odinOf(app.town);
  if (!odin) return;
  app.town.people()
    .filter((p) => standing(p) && (all || slotOf(app.town, p.id)))
    .sort((a, b) => distance(a.position, odin.position) - distance(b.position, odin.position) || a.id - b.id)
    .slice(0, rules.answerVoices)
    .forEach((p, i) => {
      const sound = line(app, all ? VoiceLine.SproutMade : VoiceLine.SproutAnswer, seedOf(p), odin.position, rules.answerLevel);
      if (sound) state.waiting.push({ at: seconds + 0.4 + i * rules.answerSpread, sound, voice: true });
    });
}
/** Hears what became of the tree children this frame. `seconds` is the presentation clock. */
export function sproutSounds(app: SproutSoundApp, seconds: number): void {
  const state = stateOf(app),
    rules = sproutSoundRules,
    town = app.town;
  if (state.cheer) cheerNow(app, state, seconds);
  // Give life begins: the wood rises while Odin holds his spear to the trunk.
  const giving = givingLife(town),
    rising = giving && giving.progress >= 0 ? giving.cell * 8 + giving.index : -1;
  if (giving && rising >= 0 && rising !== state.rising && app.renderer.visible(giving.at)) beginGiveLife(app, giving.at);
  state.rising = rising;
  // Give life: the tree folds down, then each unit stands up with its pop.
  for (const event of town.treeEvents()) {
    if (event.serial < state.heardTree) continue;
    state.heardTree = event.serial + 1n;
    if (event.kind !== TreeWorkKind.Wake) continue;
    // The phone feels the children stand up (`haptics.ts`).
    buzz(hapticRules.born, true);
    const width = town.map().width(),
      at = treePosition(town.map(), event.cell % width, Math.trunc(event.cell / width), event.index);
    if (!app.renderer.visible(at)) continue;
    push(app, placed(app, Cue.LifeFold, at, rules.foldLevel));
    for (let unit = 0; unit < Math.max(1, event.units ?? 1); ++unit) {
      const sound = placed(app, Cue.SproutPop, at, rules.popLevel);
      if (sound) state.waiting.push({ at: seconds + rules.foldToPop + unit * rules.popGap, sound, voice: false });
    }
  }
  // Who is new and who is gone since the last frame.
  const now = new Map<number, Known>();
  let fresh = 0;
  for (const person of town.people()) {
    if (!standing(person)) continue;
    const known = state.alive.get(person.id) ?? { at: { ...person.position }, seed: seedOf(person) };
    if (!state.alive.has(person.id) && fresh < rules.madeVoices && app.renderer.visible(person.position)) {
      // Made: a glad little rise, just after its own pop.
      const sound = line(app, VoiceLine.SproutMade, known.seed, person.position, rules.madeLevel);
      if (sound) state.waiting.push({ at: seconds + rules.foldToPop + fresh * rules.popGap + 0.05, sound, voice: true });
      ++fresh;
    }
    known.at.x = person.position.x;
    known.at.y = person.position.y;
    now.set(person.id, known);
  }
  // A merge (`sprout-merge.ts`): the wood rises while the four stand in their ring, the three fold into the one, it
  // stands up with its pop, the growth over it, and a glad little rise in its voice. The three drawn in make no peep.
  const merges = recentMerges(town),
    absorbed = new Set(merges.flatMap((m) => m.absorbed.map((a) => a.id)));
  for (const call of mergeCalls(town)) {
    if (call.ringAt < 0 || state.risen.has(call)) continue;
    state.risen.add(call);
    if (app.renderer.visible(call.spot)) push(app, placed(app, Cue.LifeRise, call.spot, rules.riseLevel));
  }
  for (const merge of merges) {
    if (!merge.kind || state.folded.has(merge)) continue;
    state.folded.add(merge);
    const keeper = town.person(merge.keeper);
    if (!keeper || !app.renderer.visible(keeper.position)) continue;
    push(app, placed(app, Cue.LifeFold, keeper.position, rules.foldLevel));
    for (const [cue, level] of [[Cue.SproutPop, rules.popLevel], [Cue.Growth, rules.growthLevel]] as const) {
      const sound = placed(app, cue, keeper.position, level);
      if (sound) state.waiting.push({ at: seconds + rules.mergeStand, sound, voice: false });
    }
    const voice = line(app, VoiceLine.SproutMade, seedOf(keeper), keeper.position, rules.madeLevel);
    if (voice) state.waiting.push({ at: seconds + rules.mergeStand + 0.08, sound: voice, voice: true });
  }
  for (const [id, known] of state.alive) {
    if (now.has(id) || absorbed.has(id) || !app.renderer.visible(known.at)) continue;
    // Its end: one tiny falling peep. Many ends in a moment are a few peeps; the rest go unheard.
    if (admit(state, seconds, true)) push(app, line(app, VoiceLine.SproutGone, known.seed, known.at, rules.goneLevel));
  }
  state.alive = now;
  if (app.cues.some((sound) => sound.cue === Cue.RallyCall)) answer(app, state, seconds);
  // Now and then one of them at work is heard.
  if (state.nextWork < 0) state.nextWork = seconds + rules.workEvery[0];
  if (seconds >= state.nextWork) {
    const roll = hash01(town.map().seed(), Math.trunc(seconds), 0, 0x50f7);
    state.nextWork = seconds + rules.workEvery[0] + (rules.workEvery[1] - rules.workEvery[0]) * roll;
    const workers = town
      .people()
      .filter(
        (p) =>
          standing(p) &&
          [Activity.Building, Activity.Roadwork, Activity.Working].includes(p.activity) &&
          app.renderer.visible(p.position),
      );
    const one = workers[Math.trunc(roll * workers.length) % Math.max(1, workers.length)];
    if (one && admit(state, seconds)) push(app, line(app, VoiceLine.SproutWork, seedOf(one), one.position, rules.workLevel));
  }
  // What waited for its moment.
  state.waiting = state.waiting.filter((item) => {
    if (item.at > seconds) return item.at - seconds < 5;
    if (!item.voice || admit(state, seconds)) push(app, item.sound);
    return false;
  });
}
