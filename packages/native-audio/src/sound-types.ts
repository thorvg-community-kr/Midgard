// Cues, voiced lines and the message a sound is sent as.
export enum Cue {
  Place,
  Demolish,
  Click,
  Notice,
  Alarm,
  Order,
  Complete,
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
  /** One heavy crash: a guardian's slam or fall. */
  Slam,
  // A blow as it sounded before the audio refactor (2026-11-27), by the weapon that lands.
  /** A melee blow: steel on steel, a shield's knock. */
  Clash,
  /** A monster's blow on one of Odin's: a short dry blow into flesh and bone, in the family's own takes (`variant`). */
  Bite,
  /** A monster's blow on a wall: a claw or a club on timber. */
  WallHit,
  /** Rime spat on one of Odin's by a spitter of the thought. */
  Spit,
  /** A shot striking: a whistle that falls away, synthesised. */
  Arrow,
  /** A shield turning a blow aside. */
  Parry,
  /** A mace's heavy low thud. */
  Crush,
  /** A staff bolt's muffled burst. */
  Splash,
  /** A boss comes into view: two heavy steps and a low growl; `variant` 1 is Surtr's, with fire. */
  BossArrive,
  /** A boss's slam lands, or a boss falls; `variant` 1 is Surtr's, with fire. */
  BossSlam,
  /** A den caving in. */
  DenFall,
  /** A low horn as a raid wave sets out. */
  WaveHorn,
  /** Odin's rally heard: the order's click; the tree children answer it (`sprout-sound.ts`). Odin has no voice. */
  RallyCall,
  /** A tree child's small voice: a tone line (`line`, `seed`) in the effect slots, so a crowd is a few voices. */
  SproutVoice,
  /** Living wood rising while Odin holds his spear to a tree, about a second before it wakes. */
  LifeRise,
  /** The tree folding down as it becomes tree children. */
  LifeFold,
  /** One tree child standing up: a small round pop of wood. */
  SproutPop,
  // Odin's stock.
  /** A unit handed gear: a soft wooden clack. */
  GearClack,
  StockOpen,
  StockClose,
  /** A finished item laid into the stock. */
  StockArrive,
  /** The dusk warning of a night wave: the raid horn, far off. */
  DuskHorn,
  /** An enemy's end: its body breaking, a short rime crack in the family's own takes (`variant`, as `Bite`). */
  Shatter,
  /** A frost or fire giant's war cry: a long, eerie bellow in a cave's tail; `variant` 0 is the frost's, 1 the fire's.
   * The blows give way a few dB under it for a moment. */
  GiantCry,
  /** Odin's heart while his health is low: one low lub-dub, synthesised; `pitch` above 1 draws the dub nearer (a
   * quicker heart). Sent by nothing now: Odin in danger was removed. */
  Heartbeat,
  /** A skald's song: a plucked lyre rising over four notes, synthesised; `pitch` sets its key. */
  Lyre,
  /** A skald's shot: one stroke of a deep war drum, in five takes (`scripts/audio/skald_audio.py`). */
  SkaldDrum,
  /** Odin's wolves: a short howl, in two takes cut from the wolves' old howl (`scripts/audio/companion_audio.py`). */
  CompanionHowl,
  /** Odin's wolves: a low growl while one bites, in two takes. */
  CompanionGrowl,
  /** Odin's ravens: one croak, in three takes. */
  CompanionCroak,
  Count,
}
/** One blow. */
export const isHitCue = (cue: Cue): boolean => cue >= Cue.Clash && cue <= Cue.Splash;
export enum VoiceLine {
  None = -1,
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
  Count,
}
export class Sound {
  gain = 1;
  pan = 0;
  line = VoiceLine.None;
  /** A tree child's voice only: its own seed, from which the mixer builds its tone voice. */
  seed = 0;
  /** Which of a cue's groups of takes plays (a family of the horde, Surtr's own); -1 picks among them at random. */
  variant = -1;
  take = 0;
  pitch = 1;
  delay = 0;
  offset = 0;
  duration = 0;
  track = '';
  /** Music only: the track starts over at its end instead of fading out. */
  loop = false;
  /** A boss's blow or pattern: it has room of its own in the mixer, never yielding to the melee's crowd. */
  boss = false;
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
  if (text.includes(' gold')) return Cue.Coins;
  if (text.includes(' grew into ') || text.includes(' merged into ') || text.includes(' reached level '))
    return Cue.Growth;
  if (text.startsWith('Discovered ')) return Cue.Discover;
  if (text.endsWith(' is open to adventurers')) return Cue.Unseal;
  return Cue.Notice;
}
