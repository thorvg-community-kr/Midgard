import { describe, expect, it } from 'vitest';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { point, type Point } from '../../packages/engine/src/geometry';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { castOdinSkill } from '../../packages/engine/src/odin-skills';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { addStock, restock } from '../../packages/engine/src/odin-stock';
import { Calling, Monster, Race, Role, type Person } from '../../packages/engine/src/person';
import { TreeSpecies, makeSprout } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { Cue, Sound, VoiceLine, noticeCue } from '../../packages/native-audio/src/sound-types';
import { createCombatTown } from '../../apps/web/src/native/combat-simulator';
import { CombatSoundState, combatSounds, type CombatSoundApp } from '../../apps/web/src/native/game-combat-sound';
import { odinSkillSounds } from '../../apps/web/src/native/odin-skill-sound';
import { sproutSounds } from '../../apps/web/src/native/sprout-sound';
import { stockSounds } from '../../apps/web/src/native/stock-sound';
import { closeStock, toggleStock } from '../../apps/web/src/native/stock-panel';

/** Odin at level 8 on an empty field, everything in view. */
function field() {
  const town = createCombatTown('duel');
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
  const foe = (at: Point): Monster => {
    const beast = new Monster(town.nextMonster++, 0, at);
    beast.home = { ...at };
    beast.angry = true;
    beast.health = 400;
    town.beasts.push(rankMonster(beast, MonsterRank.Swarmer));
    return beast;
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
      odinSkillSounds(app, town.clock());
      stockSounds(app, town.clock());
      sproutSounds(app, town.clock());
      for (const sound of app.cues.splice(0)) sent.push({ t: town.clock(), sound });
    }
    return sent;
  };
  run(0.1);
  return { town, app, odin, foe, child, run };
}
const at = (sent: { t: number; sound: Sound }[], cue: Cue) => sent.filter((s) => s.sound.cue === cue).map((s) => s.t);

describe("Odin's skills are heard", () => {
  it('throws Gungnir once, knocks through those it passes instead of an arrow, and catches it when it is back', () => {
    const { town, foe, run } = field();
    for (let i = 0; i < 4; ++i) foe(point(14 + i * 1.5, 16));
    const sent = run(1.5, (frame) => frame === 6 && castOdinSkill(town, 'gungnir', point(21, 16)));
    const thrown = at(sent, Cue.GungnirThrow),
      caught = at(sent, Cue.GungnirCatch);
    expect(thrown).toHaveLength(1);
    expect(at(sent, Cue.SpearKnock).length).toBeGreaterThan(0);
    expect(at(sent, Cue.ArrowRime)).toHaveLength(0);
    expect(caught).toHaveLength(1);
    // Out over the whole range and back takes 0.65 s.
    expect(caught[0] - thrown[0]).toBeCloseTo(0.65, 1);
  });
  it("gives the Call in Odin's voice over the ground, and four of thirty cheer as its front passes them", () => {
    const { town, child, run } = field();
    for (let i = 0; i < 30; ++i) child(point(12 + Math.cos(i) * (1 + (i % 6)), 16 + Math.sin(i) * (1 + (i % 6))));
    // Past the second in which the newly made are heard: those voices count against the crowd's budget.
    run(1.2);
    const sent = run(1.5, (frame) => frame === 6 && castOdinSkill(town, 'call'));
    expect(at(sent, Cue.OdinCall)).toHaveLength(1);
    expect(at(sent, Cue.CallGround)).toHaveLength(1);
    const cheers = sent.filter((s) => s.sound.cue === Cue.SproutVoice && s.sound.line === VoiceLine.SproutCheer).map((s) => s.t);
    expect(cheers).toHaveLength(4);
    // The front crosses the circle in about half a second: the chorus travels with it, never all at once.
    expect(cheers[3] - cheers[0]).toBeGreaterThan(0.2);
    expect(cheers[3] - cheers[0]).toBeLessThan(0.6);
  });
  it('bursts the roots, creaks while they hold and sinks them when they let go', () => {
    const { town, foe, run } = field();
    for (let i = 0; i < 6; ++i) foe(point(17 + (i % 3) * 0.4, 16 + Math.floor(i / 3) * 0.4));
    const sent = run(5, (frame) => frame === 6 && castOdinSkill(town, 'roots', point(17.4, 16.2)));
    const burst = at(sent, Cue.RootsBurst),
      creaks = at(sent, Cue.RootsCreak),
      sunk = at(sent, Cue.RootsSink);
    expect(burst).toHaveLength(1);
    expect(creaks).toHaveLength(2);
    expect(sunk).toHaveLength(1);
    // They hold for three and a half seconds after rising.
    expect(sunk[0] - burst[0]).toBeCloseTo(3.72, 1);
  });
});

describe("Odin's stock is heard", () => {
  it('folds twelve handed at once into one clack, gives back in silence and opens and shuts its lid', () => {
    const { town, app, child, run } = field();
    const band = Array.from({ length: 12 }, (_, i) => child(point(14 + (i % 4) * 0.6, 15 + Math.floor(i / 4) * 0.6)));
    town.band.members = band.map((p) => p.id);
    town.band.share = 1;
    run(0.2);
    const handed = run(0.5, (frame) => {
      if (frame === 0) toggleStock(app);
      if (frame !== 3) return;
      addStock(town, 'flint-sword', 12);
      restock(town);
    });
    expect(band.every((p) => p.equipment.weapon > 0)).toBe(true);
    expect(at(handed, Cue.StockOpen)).toHaveLength(1);
    expect(at(handed, Cue.GearClack)).toHaveLength(1);
    const back = run(0.5, (frame) => {
      if (frame === 0) closeStock(app);
      if (frame === 3) town.band.share = 0;
    });
    expect(band.every((p) => p.equipment.weapon <= 0)).toBe(true);
    expect(at(back, Cue.StockClose)).toHaveLength(1);
    expect(at(back, Cue.GearClack)).toHaveLength(0);
  });
  it('sounds a made item, a skill opening and the dusk warning by their notices', () => {
    expect(noticeCue("Flint sword made for Odin's stock")).toBe(Cue.StockArrive);
    expect(noticeCue('Flint sword made into Iron sword')).toBe(Cue.StockArrive);
    expect(noticeCue('Odin can now throw Gungnir.')).toBe(Cue.Growth);
    expect(noticeCue('A horde gathers at the Barrow of Frost. It comes tonight.')).toBe(Cue.DuskHorn);
    expect(noticeCue('A pack from Barrow of Frost will raid Camp #1 tonight')).toBe(Cue.Notice);
  });
});
