// Cues, voiced lines and the message a sound is sent as.
export enum Cue {
  Place,
  Demolish,
  Click,
  Notice,
  Alarm,
  Order,
  Complete,
  Speech,
  SpeechStop,
  Howl,
  Chop,
  TreeFall,
  Refuse,
  Open,
  Growth,
  Coins,
  Raven,
  ThunderCrack,
  ThunderStrike,
  ThunderClap,
  ThunderRumble,
  Discover,
  Unseal,
  Mine,
  Music,
  Cow,
  Pig,
  Chicken,
  Wolf,
  Dog,
  Cat,
  Hammer,
  /** A heavy swing drawn back: a guardian's wind-up, a cast. */
  Swing,
  /** One heavy crash: a guardian's slam, a body falling. */
  Slam,
  /** A low stone thud for a death. */
  Fall,
  // The hit matrix: a weapon's shape by what it strikes. Monsters are rime and old bone; a resident is warm.
  EdgeRime,
  PointRime,
  BluntRime,
  ArrowRime,
  BoltRime,
  /** A blade or a point in an animal. */
  EdgeFlesh,
  BluntFlesh,
  ArrowFlesh,
  /** A monster's claw or bite in a resident. */
  ClawFlesh,
  /** Any blow a shield turns aside. */
  Shield,
  /** A monster at a wall. */
  ClawWood,
  /** A blade or a point on the stone of a dungeon. */
  EdgeStone,
  BluntStone,
  ArrowStone,
  /** The air of a swing, played ahead of the contact it leads to; it holds no impact. */
  Whoosh,
  // One cue per calling skill, so each has its own priority and interval.
  Challenge,
  Whirl,
  AimedShot,
  Volley,
  RuneBurst,
  FrostRing,
  Mend,
  Sanctuary,
  Rally,
  Dirge,
  /** One monster of a swarm falling: short and dull, made to be heard in numbers. */
  SwarmDeath,
  /** A monster scrabbling out of the wet earth of its den. */
  Spawn,
  /** A den caving in. */
  DenFall,
  /** The brood breaking: a low roll that dies away. */
  BroodBreak,
  /** A low horn as a raid wave sets out. */
  WaveHorn,
  /** A resident struck down: the same crash as `Slam`, mixed above the crowd. */
  Downed,
  /** A bard's lyre phrase; `take` names the phrase. */
  Lyre,
  OfferFood,
  OfferWater,
  OfferBones,
  OfferGold,
  OfferStone,
  OfferAccepted,
  OfferTakeFood,
  OfferTakeWater,
  OfferTakeBones,
  OfferTakeGold,
  OfferTakeStone,
  /** Odin calling the band to him: a short rising call, synthesised, heard over any fight. */
  RallyCall,
  /** A tree child's small voice: a tone line (`line`, `seed`) in the effect slots, so a crowd is a few voices. */
  SproutVoice,
  /** Living wood rising while Odin holds his spear to a tree, about a second before it wakes. */
  LifeRise,
  /** The tree folding down as it becomes tree children. */
  LifeFold,
  /** One tree child standing up: a small round pop of wood. */
  SproutPop,
  // Odin's skills.
  /** Gungnir thrown: a heavy shaft's low rush and thrum. */
  GungnirThrow,
  /** Gungnir passing through an enemy: a short hard knock; many at once are folded like blows. */
  SpearKnock,
  /** Gungnir back in Odin's hand. */
  GungnirCatch,
  /** The Allfather's Call: Odin's own voice, low and long, synthesised like the rally call. */
  OdinCall,
  /** The ground answering under the call. */
  CallGround,
  /** Roots bursting out of the ground. */
  RootsBurst,
  /** Roots straining while they hold. */
  RootsCreak,
  /** Roots sinking back when they let go. */
  RootsSink,
  // Odin's stock.
  /** A unit handed gear: a soft wooden clack. */
  GearClack,
  StockOpen,
  StockClose,
  /** A finished item laid into the stock. */
  StockArrive,
  /** The dusk warning of a night wave: the raid horn, far off. */
  DuskHorn,
  Count,
}
/** One blow of the hit matrix. */
export const isHitCue = (cue: Cue): boolean => cue >= Cue.EdgeRime && cue <= Cue.ArrowStone;
export const isOfferingCue = (cue: Cue): boolean => cue >= Cue.OfferFood && cue <= Cue.OfferTakeStone;
export enum SpeechChannel {
  Selected,
  Nearby,
}
export enum VoiceLine {
  None = -1,
  Hmm,
  Ahh,
  Attack,
  Hut,
  Phew,
  Murmur,
  Mumble,
  Select,
  Ack,
  Work,
  Yawn,
  Sleep,
  Complain,
  Thanks,
  Alarm,
  Death,
  // Appended reactions retain the original native speech IDs.
  Rain,
  Snow,
  Thunder,
  /** The cry of someone struck down: a pressed drop that carries over a fight. */
  Fall,
  // A tree child's lines, in its own small voice; they are sent as `Cue.SproutVoice`.
  /** Made: a glad little rise as it stands up. */
  SproutMade,
  /** Answering Odin's rally; a few together are the band's chorus. */
  SproutAnswer,
  /** Setting to work, now and then. */
  SproutWork,
  /** Enemies near the base. */
  SproutAlarm,
  /** Its end: one tiny falling peep. */
  SproutGone,
  /** Glad as the Allfather's Call reaches it: a quick lift. */
  SproutCheer,
  Count,
}
export const isSproutLine = (line: VoiceLine): boolean => line >= VoiceLine.SproutMade && line <= VoiceLine.SproutCheer;
export class Sound {
  gain = 1;
  pan = 0;
  line = VoiceLine.None;
  /** Speech only: the speaker's own seed, from which the mixer builds their tone voice. */
  seed = 0;
  take = 0;
  pitch = 1;
  delay = 0;
  offset = 0;
  duration = 0;
  speaker = -2;
  speechChannel = SpeechChannel.Selected;
  track = '';
  /** Music only: the track starts over at its end instead of fading out. */
  loop = false;
  constructor(
    public cue: Cue,
    gain = 1,
    pan = 0,
  ) {
    this.gain = Math.fround(gain);
    this.pan = Math.fround(pan);
  }
}
export class Ambience {
  rain = 0;
  wind = 0;
  night = 0;
  birds = 0;
  hammering = 0;
  fire = 0;
  hammerPan = 0;
  firePan = 0;
  water = 0;
  waterPan = 0;
  woods = 0;
  chopping = 0;
  chopPan = 0;
  music = 0;
  raid = 0;
  dark = 0;
  winter = 0;
  gloom = 0;
  /** A large pack of monsters close by: 0 for none, 1 for a swarm filling the view. */
  swarm = 0;
  swarmPan = 0;
}
export function effectVolume(zoom: number): number {
  zoom = Math.fround(zoom);
  return Number.isFinite(zoom)
    ? Math.max(
        Math.fround(0.2),
        Math.min(1, Math.fround(Math.fround(0.2) + Math.fround(zoom * Math.fround(0.25)))),
      )
    : 0;
}
export function noticeCue(text: string): Cue {
  // The besieged game's dusk warning of the night's wave; a pack by day says nothing.
  if (text.endsWith(' tonight.')) return Cue.DuskHorn;
  if (text.endsWith(" made for Odin's stock") || text.includes(' made into ')) return Cue.StockArrive;
  // A skill Odin's level opens is good news like a level gained.
  if (text.startsWith('Odin can now ')) return Cue.Growth;
  if (text.includes(' gold')) return Cue.Coins;
  if (text.includes(' grew into ') || text.includes(' merged into ') || text.includes(' reached level '))
    return Cue.Growth;
  if (text.startsWith('Discovered ')) return Cue.Discover;
  if (text.endsWith(' is open to adventurers')) return Cue.Unseal;
  return Cue.Notice;
}
