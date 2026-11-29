import { describe, expect, it } from 'vitest';
import { point, type Point } from '../../packages/engine/src/geometry';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Calling, Race, Role, type Person } from '../../packages/engine/src/person';
import { TreeSpecies, makeSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { Cue, Sound, noticeCue } from '../../packages/native-audio/src/sound-types';
import { createCombatTown, presetSetup } from '../../apps/web/src/native/combat-simulator';
import { CombatSoundState, combatSounds, type CombatSoundApp } from '../../apps/web/src/native/game-combat-sound';
import { sproutSounds } from '../../apps/web/src/native/sprout-sound';

/** Odin on an empty field, everything in view. */
function field() {
  const town = createCombatTown(presetSetup('duel'));
  town.folk = [];
  town.beasts = [];
  const odin = town.makePerson(Role.Resident, Calling.Settler, point(12, 16), Race.God);
  odin.past = odinPast;
  odin.level = 8;
  odin.autoMode = false;
  town.folk.unshift(odin);
  const app: CombatSoundApp & { guide: { logOpen: boolean } } = {
    town,
    cues: [],
    camera: { zoom: 1 },
    renderer: { visible: () => true },
    combatHud: { sound: new CombatSoundState() },
    spatial: (cue: Cue) => new Sound(cue, 0.45),
    sayLine: () => false,
    guide: { logOpen: false },
  };
  const child = (at: Point): Person => {
    const p = makeSprout(town, TreeSpecies.GreenFir, at);
    p.autoMode = false;
    return p;
  };
  /** Runs `seconds` of frames; every cue sent, with the town second it was sent at. */
  const run = (seconds: number, each: (frame: number) => void = () => {}) => {
    const sent: { t: number; sound: Sound }[] = [];
    let heard = 0n;
    for (let frame = 0; frame < Math.round(seconds * 60); ++frame) {
      each(frame);
      town.advance(1 / 60);
      const events = town.combatEvents().filter((e) => e.serial >= heard);
      if (events.length) heard = events.at(-1)!.serial + 1n;
      combatSounds(app, events, town.clock());
      sproutSounds(app, town.clock());
      for (const sound of app.cues.splice(0)) sent.push({ t: town.clock(), sound });
    }
    return sent;
  };
  run(0.1);
  return { town, app, odin, child, run };
}
const at = (sent: { t: number; sound: Sound }[], cue: Cue) => sent.filter((s) => s.sound.cue === cue).map((s) => s.t);

describe('notices are heard', () => {
  it('sounds a made item and the dusk warning by their notices', () => {
    expect(noticeCue("Flint sword made for Odin's stock")).toBe(Cue.StockArrive);
    expect(noticeCue('Flint sword made into Iron sword')).toBe(Cue.StockArrive);
    expect(noticeCue('A horde gathers at the Barrow of Frost. It comes tonight.')).toBe(Cue.DuskHorn);
    expect(noticeCue('A pack from Barrow of Frost will raid Camp #1 tonight')).toBe(Cue.Notice);
  });
});
