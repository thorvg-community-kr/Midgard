// A tree child: Codex's folk, traced (studies/sprouts), assembled from data: two legs, tunic, head, the haircut of
// its tree or what is worn on the head, armour, two arms, what a hand holds, the load on the back and the shield
// on the arm. One person; the tree gives the haircut and the dyes, the gear tells what it does. Every part's
// outline is carried by its own turn (a leg about its hip, an arm about its shoulder, the item in the hand) and
// written into a few fills, each rewritten only when something that moves its pieces changed. From the usual zoom
// outward, where it stands sixteen pixels tall, the fills are at most ten and a bare person is five (four in a
// crowd, and one with sword, shield, helmet and mail is five); up close
// every traced ink is its own fill. The code knows parts and items; what the figure looks like is the asset's.
import { palette, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Matrix, type Rgb } from './paint';
import { Rings } from './outline-rings';
import { recoilSeconds } from './hit-response';
import data from './assets/sprouts.json';

/**
 * How a figure is cut: `fine` up close, every traced ink a fill; `coarse` from the usual zoom outward; `crowd` when
 * many are on screen or the view is wide: the coarse cut without the tunic's shaded side and with a held item as
 * one fill.
 */
export type SproutDetail = 'fine' | 'coarse' | 'crowd';
interface Piece {
  /** A role of the style (`skin`, `cloth`, `hair`), of the make (`work`), or a palette tone; `.shade` is the second. */
  ink: string;
  /** The fill it joins up close, and from afar; with no `far` it is too small to draw there. */
  fill: string;
  far?: string;
  /** Its ink colours the far fill it joins. */
  lead?: boolean;
  /** The traced outline cut into chords, every outer ring wound one way and a hole the other. */
  fine: readonly (readonly number[])[];
  coarse: readonly (readonly number[])[];
}
/** How a held thing is used at work and in a fight; with none, the figure shoves. */
export type SproutUse = 'swing' | 'tap' | 'cut' | 'heavy' | 'thrust' | 'shoot' | 'carry';
export type SproutMake = 'wood' | 'stone' | 'iron';
interface Part {
  pieces: readonly Piece[];
  use?: SproutUse;
  /** The way a held item's working end points from the grip, in radians, and how far it reaches. */
  aim?: number;
  reach?: number;
  /** The one ink a held item takes in a crowd. */
  whole?: string;
}
interface Style {
  inks: Record<string, string>;
  hair: string;
}
type Pair = readonly [number, number];
const kit = data as unknown as {
  height: number;
  pivots: Record<'hips' | 'farHip' | 'nearHip' | 'shoulder' | 'farShoulder' | 'shieldShoulder' | 'hand' | 'shield', Pair>;
  stance: Record<'nearRest' | 'nearHold' | 'nearShield' | 'farRest' | 'farHold', number>;
  styles: Record<string, Style>;
  makes: Record<SproutMake, Record<string, string>>;
  /** The engine's item looks and the part that shows each; a list is by make. */
  items: Record<string, string | readonly string[]>;
  parts: Record<string, Part>;
};
/** The styles, in the order of the engine's kinds of tree: green fir, russet fir, snow tree, dead snag. */
export const sproutStyles = Object.keys(kit.styles);
const makeTiers: readonly SproutMake[] = ['wood', 'stone', 'iron'];
/** The make an item's working face is painted in: wood or bone, stone, iron and better. */
export const sproutMake = (tier: number): SproutMake => makeTiers[Math.min(2, Math.max(0, tier - 1))];
/** The part that shows an item look of the engine (`axe`, `sword`, `logs`) in a make, or null when the kit has none. */
export function sproutItem(visual: string | null | undefined, make: SproutMake = 'wood'): string | null {
  const part = visual ? kit.items[visual] : null;
  return !part ? null : typeof part === 'string' ? part : part[makeTiers.indexOf(make)];
}
export const sproutUse = (item: string | null): SproutUse | null => (item && kit.parts[item]?.use) || null;
/** The way an item part's working end points when it is held upright, in radians (up is minus a quarter turn). */
export const sproutAim = (item: string | null): number => (item && kit.parts[item]?.aim) || -Math.PI / 2;
/** A tree child stands this tall in world units: a third of Odin, sixteen pixels at the usual zoom. */
export const sproutHeight = 11.4;
const unit = sproutHeight / kit.height;
/**
 * The most fills one tree child is drawn with from the usual zoom outward, where the crowd is, with everything it
 * can wear and hold; and up close, where every traced ink of every part is its own fill.
 */
export const sproutFarBudget = 10;
export const sproutFillBudget = 28;

export function sproutInk(ink: string, style?: Style, make: SproutMake = 'iron'): Rgb {
  const name = style?.inks[ink] ?? kit.makes[make][ink] ?? ink,
    [material, tone] = name.split('.'),
    found = palette[material as MaterialName];
  if (!found) throw new Error(`The tree children name an unknown material '${name}'`);
  return tone === 'shade' ? found.shade : found.lit;
}

/** Everything a pose sets, in design units and radians; `restingPose` is the stand of the sheet. */
export interface SproutPose {
  /** The whole figure off the ground (a hop is negative). */
  lift: number;
  /** The upper body's drop over the legs and its lean about the hips, positive toward the way it faces. */
  bob: number;
  lean: number;
  /** Each leg's turn about its hip from the standing stride, positive swings the foot back. */
  farLeg: number;
  nearLeg: number;
  /** The turn of the arm that holds the item (or of the free near arm) from its stand: negative lifts the hand forward and up. */
  arm: number;
  /** The other arm: the one hanging behind, or the one behind the shield. */
  off: number;
  /** What is held turns in the hand by this much more than the arm that holds it. */
  prop: number;
  /** The shield pushed out from its place on the arm. */
  guardX: number;
  guardY: number;
}
export const restingPose = (): SproutPose => ({ lift: 0, bob: 0, lean: 0, farLeg: 0, nearLeg: 0, arm: 0, off: 0, prop: 0, guardX: 0, guardY: 0 });
const poseKeys = Object.keys(restingPose()) as (keyof SproutPose)[];

const farStep = { turn: 0.12, lean: 0.1, move: 1, bob: 4 };
const stepped = (value: number, step: number): number => Math.round(value / step) * step;
/** What carries a piece: a leg's own turn, the upper body's lean and bob, an arm on top of that, the item in a hand, the shield. */
const enum Moves { FarLeg, NearLeg, Upper, NearArm, FarArm, Item, Shield, Count }
interface Placed {
  piece: Piece;
  color: Rgb;
  moves: Moves;
  /** The far fill it joins here, when not the piece's own. */
  far: string | undefined;
  /** The colour its whole part takes in a crowd. */
  whole?: Rgb;
  /** The make's working tone, which everything worn and held of that make takes in a crowd. */
  work?: Rgb;
}
/**
 * From afar the fills are laid in this order whatever the parts' own: the load behind, the legs as one dark shape
 * each with its boot, the tunic's two tones, skin, hair, then what is worn and held, then the shield. What is worn and held is one fill a
 * colour: an iron helmet, mail and blade are a single fill.
 */
const farRank: Record<string, number> = { load: 0, legs: 1, cloth: 2, cloth2: 2, skin: 3, hair: 4, shield: 6 };
const gear = new Set(['hat', 'mail', 'blade', 'haft']);
interface Fill {
  rank: number;
  shape: ShapeNode;
  rings: Rings;
  pieces: Placed[];
  /** One bit a way of moving that any of its pieces has. */
  moved: number;
}
/**
 * What a figure wears: the style of its tree, what is on its head in place of the hair, the armour over the tunic
 * and the shield on its arm, each in its make. What the hand holds and the load on the back are set by `hold` and `carry`.
 */
export interface SproutLook {
  style: string;
  head?: { part: 'cap' | 'helmet'; make: SproutMake } | null;
  mail?: SproutMake | null;
  shield?: SproutMake | null;
}
export const sproutLookKey = (look: SproutLook): string =>
  `${look.style}|${look.head ? look.head.part + look.head.make : ''}|${look.mail ?? ''}|${look.shield ?? ''}`;

const [hipsX, hipsY] = kit.pivots.hips,
  [handX, handY] = kit.pivots.hand,
  legLength = -kit.pivots.farHip[1];

export class SproutFigure {
  /** Set this node's transform to the foot's place; x may be mirrored to face left. */
  readonly root = new SceneNode();
  /** The fills drawn now, for the fill budget. */
  fills: ShapeNode[] = [];
  private readonly style: Style;
  private item: string | null = null;
  private itemMake: SproutMake = 'wood';
  private loaded = false;
  private drawn: Fill[] = [];
  private readonly last = restingPose();
  private stale = true;
  private tucked = 0;
  private cut: SproutDetail | null = null;
  /** Each way of moving as a turn and a shift: cos, sin, x, y, four numbers a way. */
  private readonly frames = new Float64Array(Moves.Count * 4);
  private away = false;
  constructor(readonly look: SproutLook, detail: SproutDetail = 'fine') {
    this.style = kit.styles[look.style] ?? kit.styles[sproutStyles[0]];
    this.detail(detail);
  }
  /** Sets the figure up for the zoom it is seen at: every traced ink up close, the few fills from afar. */
  detail(detail: SproutDetail): void {
    if (detail === this.cut) return;
    this.cut = detail;
    this.build();
  }
  /** Puts an item part in the hand (see `sproutItem`) in its make, or empties it; rebuilt only when it changes. */
  hold(item: string | null, make: SproutMake = 'wood'): void {
    if (item === this.item && (make === this.itemMake || !item)) return;
    this.item = item;
    this.itemMake = make;
    this.build();
  }
  /** Puts the load on the back or takes it off. */
  carry(loaded: boolean): void {
    if (loaded === this.loaded) return;
    this.loaded = loaded;
    this.build();
  }
  /** The parts in paint order, as Codex's standing recipes lay them. */
  private worn(): Placed[] {
    const { look, style } = this,
      out: Placed[] = [],
      put = (name: string, moves: Moves, make: SproutMake = 'iron', far?: (piece: Piece) => string | undefined) => {
        const part = kit.parts[name],
          whole = part.whole ? sproutInk(part.whole, style, make) : undefined,
          // A part with no working face (the bow) keeps its own colour in a crowd.
          work = part.pieces.some((piece) => piece.ink.startsWith('work')) ? sproutInk('work', style, make) : whole;
        for (const piece of part.pieces) out.push({ piece, color: sproutInk(piece.ink, style, make), moves, far: far ? far(piece) : piece.far, whole, work });
      },
      hidden = () => undefined;
    if (this.loaded) put('load', Moves.Upper, 'wood');
    put('legFar', Moves.FarLeg);
    put('legNear', Moves.NearLeg);
    // Without a shield the far arm hangs behind the body in the skin's shade: a nub too small to draw from afar.
    if (!look.shield) put('armBack', Moves.FarArm);
    // Under armour the tunic's shaded side is covered.
    if (look.mail && this.cut === 'crowd') {
      // In a crowd the hem that shows under the armour is drawn as the armour: one fill fewer.
      const from = out.length,
        tone = sproutInk('work', style, look.mail);
      put('tunic', Moves.Upper, look.mail, (piece) => (piece.far === 'cloth' ? 'mail' : undefined));
      for (let i = from; i < out.length; i++) out[i].work = tone;
    } else put('tunic', Moves.Upper, 'iron', look.mail ? (piece) => (piece.far === 'cloth2' ? undefined : piece.far) : undefined);
    if (look.mail) put('mail', Moves.Upper, look.mail);
    put('head', Moves.Upper);
    if (look.head) put(look.head.part, Moves.Upper, look.head.make);
    else put(style.hair, Moves.Upper);
    if (this.item) put(this.item, Moves.Item, this.itemMake);
    if (look.shield) {
      // The weapon is in the far hand, and the near arm is behind the shield.
      put('arm', Moves.FarArm);
      put('arm', Moves.NearArm, 'iron', hidden);
      put('shield', Moves.Shield, look.shield);
    } else put('arm', Moves.NearArm);
    return out;
  }
  private build(): void {
    this.stale = true;
    for (const fill of this.drawn) this.root.remove(fill.shape);
    const far = this.cut !== 'fine',
      crowd = this.cut === 'crowd',
      found = new Map<string, Fill>(),
      worn = this.worn(),
      // A piece of gear takes the colour that leads its own part's far fill.
      led = new Map<string, Rgb>();
    if (far) for (const placed of worn) if (placed.far && placed.piece.lead) led.set(`${placed.moves}|${placed.far}`, placed.color);
    this.drawn = [];
    for (const placed of worn) {
      let name = far ? placed.far : placed.piece.fill,
        color = placed.color,
        rank = 0;
      if (!name || (crowd && name === 'cloth2')) continue;
      if (far) {
        color = led.get(`${placed.moves}|${name}`) ?? color;
        rank = farRank[name] ?? 5;
        if (gear.has(name)) {
          // In a crowd what is worn and held is one fill a make, in the make's working tone.
          if (crowd) color = placed.work ?? placed.whole ?? color;
          name = `gear${color.join()}`;
        }
      }
      let fill = found.get(name);
      if (!fill) {
        fill = { rank, shape: new ShapeNode().fill(...color), rings: new Rings(), pieces: [], moved: 0 };
        found.set(name, fill);
        this.drawn.push(fill);
      }
      fill.pieces.push(placed);
      fill.moved |= 1 << placed.moves;
    }
    if (far) this.drawn.sort((a, b) => a.rank - b.rank);
    for (const fill of this.drawn) this.root.add(fill.shape);
    this.fills = this.drawn.map((fill) => fill.shape);
  }
  /**
   * 1 leaves only the head and body on the ground (legs, arms and what is held put away); 0 stands the figure up.
   * Between, it rises.
   */
  tuck(amount: number): void {
    if (amount === this.tucked) return;
    this.tucked = amount;
    this.stale = true;
  }
  /** How far the whole figure is off its foot in world units (a hop is negative): add it to its place. */
  rise = 0;
  /** Sets every pivot. A pose equal to the last one touches nothing. */
  pose(p: SproutPose): void {
    const far = this.cut !== 'fine',
      was = this.last;
    if (far) {
      // Sixteen pixels tall: a turn or a shift under a third of a pixel is not drawn.
      p.lift = stepped(p.lift, farStep.move);
      p.bob = stepped(p.bob, farStep.bob);
      p.lean = stepped(p.lean, farStep.lean);
      p.farLeg = stepped(p.farLeg, farStep.turn);
      p.nearLeg = stepped(p.nearLeg, farStep.turn);
      p.arm = stepped(p.arm, farStep.turn);
      p.off = stepped(p.off, farStep.turn * 2);
      p.prop = stepped(p.prop, farStep.turn);
      p.guardX = stepped(p.guardX, farStep.bob);
      p.guardY = stepped(p.guardY, farStep.bob);
    }
    let posed = this.stale;
    for (const key of poseKeys)
      if (p[key] !== was[key]) {
        was[key] = p[key];
        posed = true;
      }
    if (!posed) return;
    const force = this.stale;
    this.stale = false;
    // Tucked, the upper body sits on the ground: lowered by the legs' length. No outline changes for a lift.
    this.rise = (p.lift + this.tucked * legLength) * unit;
    const { frames, look } = this,
      { stance, pivots } = kit,
      c = Math.cos(p.lean),
      s = Math.sin(p.lean),
      // The upper body leans about the hips and drops by its bob.
      topX = hipsX - (c * hipsX - s * hipsY),
      topY = hipsY - (s * hipsX + c * hipsY) + p.bob;
    // One bit a way of moving whose turn or place is not what it was.
    let changed = 0;
    const set = (moves: Moves, angle: number, x: number, y: number) => {
        const at = moves * 4,
          cos = Math.cos(angle),
          sin = Math.sin(angle);
        if (frames[at] === cos && frames[at + 1] === sin && frames[at + 2] === x && frames[at + 3] === y) return;
        frames[at] = cos;
        frames[at + 1] = sin;
        frames[at + 2] = x;
        frames[at + 3] = y;
        changed |= 1 << moves;
      },
      // A part that rides the upper body: its own turn and place, carried by the lean.
      ride = (moves: Moves, angle: number, x: number, y: number) => set(moves, angle + p.lean, c * x - s * y + topX, s * x + c * y + topY),
      // With a shield the far arm holds the weapon and the near arm is behind the shield.
      nearBase = look.shield ? stance.nearShield : this.item ? stance.nearHold : stance.nearRest,
      farBase = look.shield && this.item ? stance.farHold : stance.farRest,
      near = nearBase + (look.shield ? p.off : p.arm),
      farArm = farBase + (look.shield ? p.arm : p.off),
      nearAt = look.shield ? pivots.shieldShoulder : pivots.shoulder,
      [gripAtX, gripAtY] = look.shield ? pivots.farShoulder : nearAt,
      grip = look.shield ? farArm : near,
      gc = Math.cos(grip),
      gs = Math.sin(grip);
    set(Moves.FarLeg, p.farLeg, pivots.farHip[0], pivots.farHip[1]);
    set(Moves.NearLeg, p.nearLeg, pivots.nearHip[0], pivots.nearHip[1]);
    set(Moves.Upper, p.lean, topX, topY);
    ride(Moves.NearArm, near, nearAt[0], nearAt[1]);
    ride(Moves.FarArm, farArm, pivots.farShoulder[0], pivots.farShoulder[1]);
    // The item sits in the hand; it turns as its arm turns from the stand, and in the hand.
    ride(Moves.Item, p.arm + p.prop, gripAtX + gc * handX - gs * handY, gripAtY + gs * handX + gc * handY);
    ride(Moves.Shield, 0, pivots.shield[0] + p.guardX, pivots.shield[1] + p.guardY);
    const away = this.tucked >= 1,
      all = force || away !== this.away,
      detail = far ? 'coarse' : 'fine';
    this.away = away;
    for (const fill of this.drawn) {
      if (!all && !(fill.moved & changed)) continue;
      const out = fill.rings.clear();
      for (const { piece, moves } of fill.pieces) {
        if (away && moves !== Moves.Upper) continue;
        const at = moves * 4,
          cos = frames[at] * unit,
          sin = frames[at + 1] * unit,
          x = frames[at + 2] * unit,
          y = frames[at + 3] * unit;
        for (const ring of piece[detail]) {
          for (let i = 0; i < ring.length; i += 2) out.corner(cos * ring[i] - sin * ring[i + 1] + x, sin * ring[i] + cos * ring[i + 1] + y);
          out.close();
        }
      }
      fill.shape.outline(out);
    }
  }
}

const smooth = (t: number): number => {
  const x = Math.min(1, Math.max(0, t));
  return x * x * (3 - 2 * x);
};
/** A small sway at rest, in eight steps a second so a standing crowd is not redrawn every frame. */
export function idlePose(p: SproutPose, seconds: number, seed: number): SproutPose {
  const t = Math.floor(seconds * 8) / 8;
  p.lean = Math.round(Math.sin(t * 1.9 + seed * 2.3) * 2) * 0.012;
  p.bob = Math.round(Math.sin(t * 1.3 + seed) * 2) * 0.3;
  return p;
}
/**
 * Walking or running, after the sheet's two walk keys: the open stride of the contact and the gathered passing.
 * `stride` runs a full step cycle every two pi; `run` opens the stride and leans in; `holding`, a hand carries an item.
 */
export function stridePose(p: SproutPose, stride: number, run = 0, holding = false): SproutPose {
  const swing = Math.sin(stride),
    reach = 0.5 + 0.25 * run;
  p.farLeg = swing * reach;
  p.nearLeg = -swing * reach;
  p.bob = Math.abs(swing) * (1.5 + run) - 0.5;
  p.lean = 0.08 + 0.14 * run;
  p.lift = -run * (1 - Math.abs(swing)) * 2.5;
  // An arm that holds something keeps it nearly still.
  p.arm = swing * (holding ? 0.08 : 0.3 + 0.2 * run);
  p.off = -swing * (0.5 + 0.3 * run);
  return p;
}
/** Under a load on the back the body pitches forward. */
export function carryPose(p: SproutPose): SproutPose {
  p.lean += 0.26;
  p.bob += 1.5;
  return p;
}
/** Turns what is held so that its working end points along `toward` (radians; 0 is ahead, a quarter turn is down). */
const point = (p: SproutPose, aim: number, toward: number): void => {
  p.prop = toward - aim - p.arm;
};
const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/**
 * A swing of a tool or a weapon: `phase` runs 0 to 1 over one stroke and it lands at `contact`. What is done is
 * what is held (`use`, and `aim`, the way its working end points in the hand). An axe, pick or club goes back over
 * the head and lands ahead below the waist; a hammer is lifted on a high elbow and tapped down; a sword is cut
 * level ahead of the hand; a spear is drawn back and driven out level; a bow is raised, drawn and loosed; a maul
 * goes overhead and comes down with the whole body. Empty-handed it shoves; with `shield` it gathers behind the
 * shield before the blow.
 */
export function swingPose(p: SproutPose, use: SproutUse | null, aim: number, phase: number, contact: number, shield = false): SproutPose {
  // Up: drawn back, held until just before the contact. Down: lands on the contact and is drawn back after it.
  const up = phase < contact ? smooth(phase / (contact * 0.7)) * (1 - smooth((phase - contact * 0.82) / (contact * 0.18))) : 0,
    down = phase < contact ? smooth((phase - contact * 0.82) / (contact * 0.18)) : 1 - smooth(((phase - contact) / (1 - contact)) * 1.5),
    lunge = (by: number) => {
      p.farLeg = 0.45 * by;
      p.nearLeg = -0.4 * by;
    };
  if (use === 'swing') {
    p.arm = -1.5 * up + 0.5 * down;
    point(p, aim, mix(mix(aim, -2.2, up), 0.75, down));
    p.lean = -0.1 * up + 0.34 * down;
    p.bob = 2.5 * down;
    lunge(0.7 * down);
  } else if (use === 'tap') {
    p.arm = -0.9 * up + 0.3 * down;
    point(p, aim, mix(mix(aim, -1.9, up), 0.1, down));
    p.lean = -0.05 * up + 0.2 * down;
    p.bob = 1.5 * down;
  } else if (use === 'cut') {
    p.arm = -1.1 * up - 0.3 * down;
    point(p, aim, mix(mix(aim, -2.3, up), 0, down));
    p.lean = -0.1 * up + 0.28 * down;
    p.bob = 2 * down;
    lunge(down);
  } else if (use === 'thrust') {
    p.arm = 0.75 * up - 0.3 * down;
    point(p, aim, mix(aim, 0, Math.max(up, down)));
    p.lean = -0.12 * up + 0.34 * down;
    p.bob = 3 * down;
    lunge(1.2 * down);
  } else if (use === 'shoot') {
    // The bow arm comes up level and stays; the other hand draws to the chin and snaps back on the loose.
    const raised = Math.max(up, down);
    p.arm = -0.6 * raised;
    // The bow stays upright as the arm lifts it; drawn, it tips back a little, and comes level again on the loose.
    point(p, aim, aim - 0.22 * up);
    p.off = -1.45 * up - 0.5 * down;
    p.lean = -0.16 * up + 0.05 * down;
    p.bob = 1.5 * up;
    lunge(0.6 * raised);
  } else if (use === 'heavy') {
    p.arm = -1.7 * up + 0.5 * down;
    point(p, aim, mix(mix(aim, -2.5, up), 0.9, down));
    p.off = -1.6 * up;
    p.lean = -0.2 * up + 0.42 * down;
    p.lift = -3 * up;
    p.bob = 3.5 * down;
    lunge(0.9 * down);
  } else {
    // A shove: gathered back, then the whole body goes in.
    p.lean = -0.12 * up + 0.32 * down;
    p.arm = 0.3 * up - 1.1 * down;
    p.bob = 2 * down;
    lunge(down);
  }
  if (shield) {
    // Behind the rim before the blow, and the shield goes in with it.
    p.guardX = 4 * up + 7 * down;
    p.guardY = -3 * up;
    p.bob += 3 * up;
    p.lean += 0.12 * up;
  }
  return p;
}
/** The shield brace of the sheet: crouched into the shield, the head lowered behind its rim. `amount` 0 to 1. */
export function bracePose(p: SproutPose, amount: number): SproutPose {
  p.guardX = 9 * amount;
  p.guardY = -2 * amount;
  p.bob = 7 * amount;
  p.lean = 0.3 * amount;
  p.farLeg = 0.5 * amount;
  p.nearLeg = -0.45 * amount;
  return p;
}
/** The hop of a child just made: `age` in seconds since it stood up; two small jumps with the arms thrown up and the feet tucked. */
export const hopSeconds = 0.7;
export function hopPose(p: SproutPose, age: number): SproutPose {
  if (age < 0 || age >= hopSeconds) return p;
  const t = age / hopSeconds,
    jump = Math.abs(Math.sin(t * 2 * Math.PI)) * (1 - 0.45 * t);
  p.lift = -16 * jump;
  p.arm = -1.9 * jump;
  p.off = -1.9 * jump;
  p.farLeg = 0.6 * jump;
  p.nearLeg = -0.5 * jump;
  p.lean = -0.08 * jump;
  return p;
}

/** The moments of sheet 06 that come and go: the recoil of a blow, the lift of a new item, the hop of the Allfather's Call. */
export const momentSeconds = { struck: recoilSeconds, take: 0.75, cheer: 0.5 };
/** Turns what is held so its working end points `toward`, by `amount` of the way from where the arm alone points it. */
const lift = (p: SproutPose, aim: number, toward: number, amount: number): void => {
  p.prop = mix(aim, toward, amount) - aim - p.arm;
};
/** The struck key: thrown back off the blow, the near foot kicked up, the arms flung; added to whatever it was doing. */
export function struckPose(p: SproutPose, age: number): SproutPose {
  const t = age / momentSeconds.struck;
  if (t < 0 || t >= 1) return p;
  const a = t < 0.18 ? smooth(t / 0.18) : 1 - smooth((t - 0.18) / 0.82);
  p.lean += -0.42 * a;
  p.bob += 1.5 * a;
  p.lift += -2 * a;
  p.nearLeg += -0.6 * a;
  p.farLeg += 0.2 * a;
  p.arm += -0.8 * a;
  p.off += -1.3 * a;
  return p;
}
/** The take-tool key: a new item is lifted up before the face and lowered again. `aim` is the item's own (see `sproutAim`). */
export function takePose(p: SproutPose, age: number, aim: number): SproutPose {
  const t = age / momentSeconds.take;
  if (t < 0 || t >= 1) return p;
  const a = smooth(t / 0.22) * (1 - smooth((t - 0.7) / 0.3));
  p.arm = mix(p.arm, -1.55, a);
  lift(p, aim, -1.35, a);
  p.lean = mix(p.lean, -0.06, a);
  p.bob = mix(p.bob, -1, a);
  p.lift = mix(p.lift, -2, a);
  return p;
}
/** Heartened by the Allfather's Call: one small hop with what is held thrown up. */
export function cheerPose(p: SproutPose, age: number, aim: number): SproutPose {
  const t = age / momentSeconds.cheer;
  if (t < 0 || t >= 1) return p;
  const jump = Math.sin(t * Math.PI),
    up = smooth(t / 0.25) * (1 - smooth((t - 0.7) / 0.3));
  p.lift = -16 * jump;
  p.arm = -1.8 * up;
  lift(p, aim, -1.45, up);
  p.off = -1.2 * up;
  p.farLeg = 0.5 * jump;
  p.nearLeg = -0.35 * jump;
  p.lean = -0.06 * jump;
  p.bob = 0;
  return p;
}

export const puffSeconds = 0.45;
/**
 * Where a tree child was struck down: the little two-tone puff of the sheet's `gone` key swells, lifts and thins
 * away. Two fills; call `at` every frame with the age.
 */
export class SproutPuff {
  readonly root = new SceneNode();
  private readonly body = new SceneNode();
  constructor(private readonly seed: number) {
    for (const piece of kit.parts.puff.pieces) {
      const shape = new ShapeNode().fill(...sproutInk(piece.ink));
      for (const ring of piece.fine) {
        shape.moveTo(ring[0] * unit, ring[1] * unit);
        for (let i = 2; i < ring.length; i += 2) shape.lineTo(ring[i] * unit, ring[i + 1] * unit);
        shape.close();
      }
      this.body.add(shape);
    }
    this.root.add(this.body);
  }
  /** False when the puff is over. */
  at(age: number): boolean {
    if (age >= puffSeconds) return false;
    const t = Math.max(0, age) / puffSeconds,
      out = 1 - (1 - t) * (1 - t),
      size = (0.7 + 1.1 * out) * (this.seed % 2 ? -1 : 1);
    this.body.transform([size, 0, 0, 0, Math.abs(size), -3 * out, 0, 0, 1]);
    this.body.opacity(Math.round(255 * (1 - t * t)));
    return true;
  }
}
