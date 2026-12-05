import { Cue } from './sound-types';

export const cueClips: Partial<Record<Cue, string[]>> = {
  [Cue.Place]: ['ui/rune_'],
  [Cue.Demolish]: ['sfx/collapse_'],
  [Cue.Click]: ['ui/click_'],
  [Cue.Notice]: ['ui/notify_'],
  [Cue.Alarm]: ['sfx/horn_'],
  [Cue.Order]: ['ui/confirm_'],
  [Cue.RallyCall]: ['ui/confirm_'],
  [Cue.Complete]: ['ui/complete_'],
  [Cue.Chop]: ['sfx/chop_'],
  [Cue.TreeFall]: ['sfx/tree_fall_'],
  [Cue.Hammer]: ['sfx/hammer_'],
  [Cue.Refuse]: ['ui/error_'],
  [Cue.Open]: ['ui/click_'],
  [Cue.Growth]: ['ui/growth_'],
  [Cue.Coins]: ['sfx/coins_'],
  [Cue.Raven]: ['wildlife/raven_'],
  [Cue.ThunderCrack]: ['weather/crack_'],
  [Cue.ThunderStrike]: ['weather/strike_'],
  [Cue.ThunderClap]: ['weather/clap_'],
  [Cue.ThunderRumble]: ['weather/rumble_'],
  [Cue.Discover]: ['sfx/rune_wake_'],
  [Cue.Unseal]: ['sfx/stone_door_'],
  [Cue.Cow]: ['wildlife/cow_'],
  [Cue.Pig]: ['wildlife/pig_'],
  [Cue.Chicken]: ['wildlife/chicken_'],
  [Cue.Wolf]: ['wildlife/wolf_'],
  [Cue.Dog]: ['wildlife/dog_'],
  [Cue.Cat]: ['wildlife/cat_'],
  [Cue.Swing]: ['sfx/swing_'],
  [Cue.Slam]: ['sfx/collapse_'],
  // The blows of 2026-11-27. `sfx/swing_01` was a third of the melee blows then; it is air with no impact, so a blow
  // on its contact frame leaves it to `Cue.Swing`.
  [Cue.Clash]: ['sfx/clash_', 'sfx/block_'],
  [Cue.Parry]: ['sfx/block_'],
  [Cue.Crush]: ['sfx/combat/crush_'],
  [Cue.Splash]: ['sfx/combat/splash_'],
  [Cue.LifeRise]: ['sfx/sprout/life_rise_'],
  [Cue.LifeFold]: ['sfx/sprout/life_fold_'],
  [Cue.SproutPop]: ['sfx/sprout/pop_'],
  [Cue.GearClack]: ['sfx/stock/gear_clack_'],
  [Cue.StockOpen]: ['sfx/stock/stock_open_'],
  [Cue.StockClose]: ['sfx/stock/stock_close_'],
  [Cue.StockArrive]: ['sfx/stock/stock_arrive_'],
  [Cue.DuskHorn]: ['sfx/combat/dusk_horn_'],
  // The skald (`scripts/audio/skald_audio.py`): a war drum's stroke for every shot.
  [Cue.SkaldDrum]: ['sfx/skald/drum_'],
  [Cue.CompanionHowl]: ['sfx/odin/howl_'],
  [Cue.CompanionGrowl]: ['sfx/odin/growl_'],
  [Cue.CompanionCroak]: ['sfx/odin/croak_'],
  // The horde's blows and the bosses (`scripts/audio/horde_audio.py`): a bite has one group of takes for each family,
  // picked by `Sound.variant` (`Family`: Ymir's thought, the frost, the fire); a boss's second group is Surtr's.
  [Cue.Bite]: ['sfx/horde/bite_', 'sfx/horde/frost_bite_', 'sfx/horde/fire_bite_'],
  [Cue.WallHit]: ['sfx/horde/wall_'],
  [Cue.Spit]: ['sfx/horde/spit_'],
  [Cue.Shatter]: ['sfx/horde/shatter_', 'sfx/horde/frost_shatter_', 'sfx/horde/fire_shatter_'],
  [Cue.BossArrive]: ['sfx/horde/boss_arrive_', 'sfx/horde/surtr_arrive_'],
  [Cue.GiantCry]: ['sfx/horde/frost_giant_cry_', 'sfx/horde/fire_giant_cry_'],
  [Cue.BossSlam]: ['sfx/horde/boss_slam_', 'sfx/horde/surtr_slam_'],
  [Cue.DenFall]: ['sfx/combat/den_fall_'],
  [Cue.WaveHorn]: ['sfx/combat/wave_horn_'],
};
/** Seconds of living wood rising before a tree wakes: the lead-in is started this long ahead. */
export const lifeRiseSeconds = 1;
interface ClipWindow {
  source: string;
  from: number;
  to: number;
}
export type AnimalCallWindow = ClipWindow;
/** One animal call from a recording of a whole sequence. */
export const animalCallWindows: Partial<Record<Cue, readonly ClipWindow[]>> = {
  [Cue.Chicken]: [
    { source: 'wildlife/chicken_01', from: 0.04, to: 0.32 },
    { source: 'wildlife/chicken_01', from: 0.6, to: 0.92 },
    { source: 'wildlife/chicken_01', from: 1.02, to: 1.36 },
    { source: 'wildlife/chicken_01', from: 1.61, to: 1.88 },
    { source: 'wildlife/chicken_01', from: 1.88, to: 2.22 },
    { source: 'wildlife/chicken_01', from: 2.27, to: 2.65 },
  ],
  [Cue.Dog]: [
    { source: 'wildlife/dog_01', from: 0.035, to: 0.48 },
    { source: 'wildlife/dog_01', from: 0.605, to: 0.98 },
    { source: 'wildlife/dog_01', from: 1.005, to: 1.5 },
  ],
  [Cue.Pig]: [
    { source: 'wildlife/pig_01', from: 0.045, to: 0.405 },
    { source: 'wildlife/pig_01', from: 0.44, to: 0.76 },
    { source: 'wildlife/pig_01', from: 0.93, to: 1.32 },
    { source: 'wildlife/pig_01', from: 1.34, to: 1.76 },
  ],
};
/** A work cue is one impact, never an entire recording of repeated strikes. */
export const workClipWindows: Partial<Record<Cue, readonly ClipWindow[]>> = {
  [Cue.Hammer]: [
    { source: 'sfx/hammer_01', from: 0, to: 0.34 },
    { source: 'sfx/hammer_01', from: 0.48, to: 0.82 },
    { source: 'sfx/hammer_01', from: 0.96, to: 1.3 },
  ],
  [Cue.TreeFall]: [{ source: 'sfx/tree_fall_01', from: 1.85, to: 2.95 }],
  // The crash after the collapse's quiet gap, and the door's closing thud: short, low and plain.
  [Cue.Slam]: [{ source: 'sfx/collapse_01', from: 1.9, to: 2.75 }],
};
// The authored crash peaks at frame 41280; its cropped window begins at 40793.
// The caller can subtract this lead-in when scheduling the visible landing.
export const treeFallClipImpactSeconds = 487 / 22050;
/** File-backed dependencies of the opening UI and settlement. Ambient weather,
 * birds, leaves, water, fire, and mining are synthesized by SoundBoard. */
export const initialEffectPrefixes = [
  ...new Set([
    'sfx/hammer_',
    ...[
      Cue.Place,
      Cue.Click,
      Cue.Notice,
      Cue.Order,
      Cue.Complete,
      Cue.Chop,
      Cue.TreeFall,
      Cue.Hammer,
      Cue.Refuse,
      Cue.Open,
      Cue.Growth,
      Cue.Coins,
      Cue.Raven,
    ].flatMap((cue) => cueClips[cue] ?? []),
  ]),
];
