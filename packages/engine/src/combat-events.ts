import type { Point } from './geometry';
import type { MarkShape } from './danger-marks';

/** Tunable combat numbers shared by the engine, the renderer and the HUD. */
export const combatRules = {
  critChance: 0.1,
  critDamage: 2,
  /** Chance that a resident with a shield turns a blow aside entirely. */
  blockChance: 0.25,
  /** Combat cues stay listed this long for the renderer, HUD and sound to pick up. */
  eventSeconds: 3,
};
/** What happened, for presentation. The engine decides; the renderer, HUD and sound only react. */
export enum CombatCue {
  /** A resident's blow that hit for extra damage. `amount` is the damage, as on `Hit`. */
  Crit,
  /** A blow turned aside by a shield. */
  Block,
  /** A monster or animal died. `person` is the killer, or -1. */
  Kill,
  /** `amount` is the new level. */
  LevelUp,
  /** A monster winds up an area blow that lands `duration` seconds later within `radius` tiles of `position`. */
  Telegraph,
  /** The telegraphed blow landed. */
  Slam,
  /** A den was destroyed. `creature` is the den, `person` whoever finished it. */
  DenDestroyed,
  /** A breached dungeon summons its guardian and defenders at its mouth. */
  SiegeHorde,
  /** A tree child was struck down and is gone. `person` is its id, `amount` its style (`TreeSpecies`), `text` the cause. */
  SproutLost,
  /** A mage restored an ally's health. `person` is the ally and `amount` is the percentage restored. */
  SproutHeal,
  /** A skald's song heartened those about it. `person` is the skald, `radius` the song's reach, `amount` how many it
   * heartened and `duration` how long. */
  SkaldSong,
}
export interface CombatEvent {
  serial: bigint;
  cue: CombatCue;
  /** Town clock seconds. */
  at: number;
  position: Point;
  /** Resident concerned, or -1. */
  person: number;
  /** Monster or animal concerned, or -1. */
  creature: number;
  /** The source gate of a raid wave. */
  gate?: number;
  amount: number;
  /** Ground radius in tiles for area cues, else 0. */
  radius: number;
  /** Seconds the cue lasts in the world. */
  duration: number;
  text: string;
  /** A boss pattern's mark (`boss-patterns.ts`): its shape on the ground, for a telegraph and the strike it lays. */
  mark?: MarkShape;
}
export enum MonsterRank {
  Grunt,
  /** Slow, tough, hits hard. */
  Brute,
  /** Fast and frail; goes for whoever stands at the back. */
  Stalker,
  /** The floor's guardian. */
  Guardian,
  /** The bulk of a brood: small, quick, dies to a blow or two and comes in numbers. */
  Swarmer,
  /** Frail; spits from a distance and keeps away. */
  Spitter,
  /** A nest that does not move or bite: monsters climb out of it until it is destroyed. */
  Den,
}
/** A resident the settlement has lost. Enough is kept to draw their likeness and tell their deeds. */
export interface Fallen {
  id: number;
  name: string;
  past: string;
  look: number;
  calling: number;
  race: number;
  level: number;
  /** Days lived in the settlement. */
  days: number;
  kills: number;
  cause: string;
  /** Where it happened: a world beyond a gate, or Midgard. */
  place: string;
  day: number;
  /** Town clock seconds of the death. */
  at: number;
  position: Point;
}
/** Deeds counted for quests and unlocks. Only ever grows. */
export class Chronicle {
  raidsRepelled = 0;
  guardiansSlain = 0;
  /** Parties that stepped through a gate, and the size of the largest. */
  partiesLed = 0;
  largestParty = 0;
  /** Downed residents brought back to their feet. */
  rescues = 0;
  weaponsForged = 0;
  monstersSlain = 0;
}
