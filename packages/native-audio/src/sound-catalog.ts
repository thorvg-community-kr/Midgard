import { Cue } from './sound-types';

const offeringBank = 'sfx/offering/altar';
export const cueClips: Partial<Record<Cue, string[]>> = {
  [Cue.Place]: ['ui/rune_'],
  [Cue.Demolish]: ['sfx/collapse_'],
  [Cue.Click]: ['ui/click_'],
  [Cue.Notice]: ['ui/notify_'],
  [Cue.Alarm]: ['sfx/horn_'],
  [Cue.Order]: ['ui/confirm_'],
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
  [Cue.Fall]: ['sfx/stone_door_'],
  [Cue.EdgeRime]: ['sfx/combat/edge_rime_'],
  [Cue.PointRime]: ['sfx/combat/point_rime_'],
  [Cue.BluntRime]: ['sfx/combat/blunt_rime_'],
  [Cue.ArrowRime]: ['sfx/combat/arrow_rime_'],
  [Cue.BoltRime]: ['sfx/combat/bolt_rime_'],
  [Cue.EdgeFlesh]: ['sfx/combat/edge_flesh_'],
  [Cue.BluntFlesh]: ['sfx/combat/blunt_flesh_'],
  [Cue.ArrowFlesh]: ['sfx/combat/arrow_flesh_'],
  [Cue.ClawFlesh]: ['sfx/combat/claw_flesh_'],
  [Cue.Shield]: ['sfx/combat/shield_'],
  [Cue.ClawWood]: ['sfx/combat/claw_wood_'],
  [Cue.EdgeStone]: ['sfx/combat/edge_stone_'],
  [Cue.BluntStone]: ['sfx/combat/blunt_stone_'],
  [Cue.ArrowStone]: ['sfx/combat/arrow_stone_'],
  [Cue.Whoosh]: ['sfx/combat/whoosh_'],
  [Cue.LifeRise]: ['sfx/sprout/life_rise_'],
  [Cue.LifeFold]: ['sfx/sprout/life_fold_'],
  [Cue.SproutPop]: ['sfx/sprout/pop_'],
  [Cue.GungnirThrow]: ['sfx/odin/gungnir_throw_'],
  [Cue.SpearKnock]: ['sfx/odin/spear_knock_'],
  [Cue.GungnirCatch]: ['sfx/odin/gungnir_catch_'],
  [Cue.CallGround]: ['sfx/odin/call_ground_'],
  [Cue.RootsBurst]: ['sfx/odin/roots_burst_'],
  [Cue.RootsCreak]: ['sfx/odin/roots_creak_'],
  [Cue.RootsSink]: ['sfx/odin/roots_sink_'],
  [Cue.GearClack]: ['sfx/stock/gear_clack_'],
  [Cue.StockOpen]: ['sfx/stock/stock_open_'],
  [Cue.StockClose]: ['sfx/stock/stock_close_'],
  [Cue.StockArrive]: ['sfx/stock/stock_arrive_'],
  [Cue.DuskHorn]: ['sfx/combat/dusk_horn_'],
  [Cue.Challenge]: ['sfx/combat/challenge_'],
  [Cue.Whirl]: ['sfx/combat/whirl_'],
  [Cue.AimedShot]: ['sfx/combat/aimed_'],
  [Cue.Volley]: ['sfx/combat/volley_'],
  [Cue.RuneBurst]: ['sfx/combat/burst_'],
  [Cue.FrostRing]: ['sfx/combat/frost_'],
  [Cue.Mend]: ['sfx/combat/mend_'],
  [Cue.Sanctuary]: ['sfx/combat/sanctuary_'],
  [Cue.Rally]: ['sfx/combat/rally_'],
  [Cue.Dirge]: ['sfx/combat/dirge_'],
  [Cue.SwarmDeath]: ['sfx/combat/swarm_death_'],
  [Cue.Spawn]: ['sfx/combat/spawn_'],
  [Cue.DenFall]: ['sfx/combat/den_fall_'],
  [Cue.BroodBreak]: ['sfx/combat/brood_break_'],
  [Cue.WaveHorn]: ['sfx/combat/wave_horn_'],
  [Cue.Downed]: ['sfx/collapse_'],
  [Cue.Lyre]: ['sfx/bard/lyre_'],
  [Cue.OfferFood]: [offeringBank],
  [Cue.OfferWater]: [offeringBank],
  [Cue.OfferBones]: [offeringBank],
  [Cue.OfferGold]: [offeringBank],
  [Cue.OfferStone]: [offeringBank],
  [Cue.OfferAccepted]: [offeringBank],
};
/** The loop under a large pack nearby: skitter, breath and a low growl, seamless end to start. */
/** Seconds from the start of a pre-swing to the contact it leads to. */
export const whooshLead = 0.13;
/** Seconds of living wood rising before a tree wakes: the lead-in is started this long ahead. */
export const lifeRiseSeconds = 1;
export const swarmBedPrefix = 'sfx/combat/swarm_bed_';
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
  [Cue.Downed]: [{ source: 'sfx/collapse_01', from: 1.9, to: 2.75 }],
  [Cue.Fall]: [{ source: 'sfx/stone_door_01', from: 3.92, to: 4.75 }],
};
/** All six gestures arrive in one small download, separated by silent guards in the bank. */
export const offeringClipWindows: Partial<Record<Cue, readonly ClipWindow[]>> = {
  [Cue.OfferFood]: [{ source: offeringBank, from: 0, to: 0.20 }],
  [Cue.OfferWater]: [{ source: offeringBank, from: 0.26, to: 0.93 }],
  [Cue.OfferBones]: [{ source: offeringBank, from: 0.99, to: 1.08 }],
  [Cue.OfferGold]: [{ source: offeringBank, from: 1.14, to: 1.51 }],
  [Cue.OfferStone]: [{ source: offeringBank, from: 1.57, to: 1.87 }],
  [Cue.OfferAccepted]: [{ source: offeringBank, from: 1.93, to: 3.08 }],
};
// Lifting a material uses its own cue so the last placement cannot silence a quick reversal.
for (const [place, take] of [
  [Cue.OfferFood, Cue.OfferTakeFood],
  [Cue.OfferWater, Cue.OfferTakeWater],
  [Cue.OfferBones, Cue.OfferTakeBones],
  [Cue.OfferGold, Cue.OfferTakeGold],
  [Cue.OfferStone, Cue.OfferTakeStone],
]) {
  cueClips[take] = cueClips[place];
  offeringClipWindows[take] = offeringClipWindows[place];
}
// The authored crash peaks at frame 41280; its cropped window begins at 40793.
// The caller can subtract this lead-in when scheduling the visible landing.
export const treeFallClipImpactSeconds = 487 / 22050;
/** File-backed dependencies of the opening UI and settlement. Ambient weather,
 * birds, leaves, water, fire, and mining are synthesized by SoundBoard. */
export const initialEffectPrefixes = [
  ...new Set([
    'sfx/hammer_',
    offeringBank,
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
