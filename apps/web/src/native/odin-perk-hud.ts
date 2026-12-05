// Odin's choices on screen: the row of unit types to give life as, the three cards of a level gained, and the bar of
// his mana beside him. The engine's rules are `odin-perks.ts`, `unit-types.ts` and `odin-mana.ts`.
import { isSprout, nextBirths, sproutsPerTree } from '../../../../packages/engine/src/sprouts';
import { birthShort, fightersCost, fighterWeights } from '../../../../packages/engine/src/fighter-births';
import { Product } from '../../../../packages/engine/src/building-catalog';
import { drawResourceIcon } from './resource-icon-hud';
import { cardLine } from './perk-card-line';
import type { Shape } from '@thorvg/webcanvas';
import { Align, ButtonStyle, EventType, Rect, board, button, tag, well, type Color } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import {
  openTypes,
  pendingPerks,
  perkCount,
  perkOffer,
  perkUnit,
  swapPerk,
  takeOffered,
  type PerkSpec,
} from '../../../../packages/engine/src/odin-perks';
import { project } from '../../../../packages/engine/src/geometry';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { birthChoice, chooseBirth, fighterTypes, unitType, unitTypeOf, type BirthChoice, type UnitType } from '../../../../packages/engine/src/unit-types';
import { workerVarietyOf, type WorkerVariety } from '../../../../packages/engine/src/kind-varieties';
import { drawerRules } from './odin-drawer';
import { kindSwitched } from './first-hints';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { tooltip, wrapText } from './game-combat-hud';
import type { GameCommandApp } from './game-commands';
import { hudGlyph } from './hud-glyphs';
import { kindPicture, perkPicture } from './perk-picture';
import { cardBackPaths, type CardBackTone } from './card-back';
import { windowBackdrop } from './hud-window';
import { floatingWords } from './floating-words';
import { topBand } from './game-windows';
import { holdOdinInput, openBuildOnSet } from './odin-controls';
import { Tool } from '../../../../packages/engine/src/game-tools';
import { openBuildMenu } from './build-window';
import { cornerKey, lastArc, pillTile } from './odin-arc';
import { keysShown, withKey } from './key-words';
import { odinLevelCell, treeBornChipBounds } from './tree-born-hud';
import { shownPosition } from './presented-motion';
import { bossFallHolds, takeFallLevel } from './boss-fall-moment';
import { aesirLacks, deferAesir } from '../../../../packages/engine/src/aesir';
import type { Town } from '../../../../packages/engine/src/town';

// ------------------------------------------------------------------ worker or fighter

/** Keys 1 and 2: whether the next tree gives workers or fighters. The user, 2026-12-03: "Fighter → costs resources /
 * worker → no resource cost."; a fighter's kind is drawn at its birth (`fighter-births.ts`). */
const choiceLines: Record<BirthChoice, string> = {
  worker: 'Works faster than the others and uses tools well. Born a woodcutter or a miner, whichever there are fewer of. Costs nothing.',
  fighter: 'Born a warrior, an archer or a mage by lot. Your cards of a kind make it come more often.',
};
/** The choices for the next tree: the worker, and the fighter while any fighting kind is open. */
export const choosableTypes = (town: GameCommandApp['town']): BirthChoice[] =>
  fighterWeights(town).length ? ['worker', 'fighter'] : ['worker'];
export function pickTypeByKey(app: GameCommandApp, slot: number): boolean {
  const id = choosableTypes(app.town)[slot];
  if (id) chooseType(app, id);
  return true;
}
function chooseType(app: Pick<GameAppState, 'town' | 'cues'>, id: BirthChoice): void {
  if (birthChoice(app.town) === id) return;
  chooseBirth(app.town, id);
  kindSwitched(app.town);
  app.cues.push(new Sound(Cue.Click, 0.7));
}
/** The fighter tile's cost for the next tree's children, on a small recess straddling the tile's top edge; in the danger ink while the
 * stores lack it for the next tree. */
function fighterCost(app: GameCommandApp, r: Rect, short: boolean): void {
  const c = app.context,
    cost = fightersCost(sproutsPerTree(app.town)),
    px = 10,
    words = [String(cost.wood), String(cost.stone)],
    w = Math.ceil(c.textWidth(words[0], 9, true) + c.textWidth(words[1], 9, true)) + 2 * px + 12,
    badge = new Rect(Math.round(r.x + (r.w - w) / 2), r.y - 7, w, 13),
    ink = short ? app.theme.danger : app.theme.text;
  well(c, badge);
  let x = badge.x + 3;
  ([[Product.Wood, words[0]], [Product.Stone, words[1]]] as const).forEach(([product, word]) => {
    drawResourceIcon(c, product, x + px / 2, badge.y + badge.h / 2, px);
    x += px + 1;
    const tw = Math.ceil(c.textWidth(word, 9, true));
    c.text(new Rect(x, badge.y, tw + 2, badge.h), word, ink, 9, true, Align.Start);
    x += tw + 3;
  });
}
const workerCount = (town: GameCommandApp['town'], variety: WorkerVariety): number =>
  town.folk.filter((p) => p.health > 0 && workerVarietyOf(p) === variety).length;
/** The two tiles, Worker and Fighter, with a picture and no word, the chosen one trimmed in gilt: under each how many
 * live now (the fighters' tooltip tells them by kind), and on the fighter's what one costs. Nothing while only workers
 * can be made. */
export function unitTypeTiles(app: GameCommandApp, kinds: Rect[], _side: 1 | -1): void {
  const town = app.town;
  const types = choosableTypes(town);
  if (types.length < 2) return;
  const c = app.context,
    chosen = birthChoice(town);
  const counts = new Map<UnitType, number>();
  for (const p of town.folk) if (isSprout(p) && p.health > 0) counts.set(unitTypeOf(p), (counts.get(unitTypeOf(p)) ?? 0) + 1);
  const short = birthShort(town, Math.max(1, nextBirths(town)), 'fighter') !== null;
  types.forEach((id, i) => {
    const r = kinds[i];
    if (!r) return;
    const marked = id === chosen,
      key = 'odin/type-' + id,
      p = pillTile(c, key, r, () => chooseType(app, id), { marked, blue: true }),
      lip = 3;
    // A worker, or a warrior standing for the fighters, centred on the tile's face inside its trim.
    kindPicture(c, id === 'fighter' ? 'warrior' : 'worker', new Rect(r.x + 4, r.y + 3 + p.lift + lip / 2, r.w - 8, r.h - lip - 6));
    if (keysShown(app)) cornerKey(c, r, String(i + 1), p.lift, -1);
    const count = id === 'worker' ? counts.get('worker') ?? 0 : fighterTypes.reduce((sum, kind) => sum + (counts.get(kind) ?? 0), 0),
      ink = count ? app.theme.text : app.theme.muted;
    if (app.touchMode) {
      const w = Math.max(13, Math.ceil(c.textWidth(String(count), 9, true)) + 5),
        badge = new Rect(r.x + r.w - w, r.y + r.h - 13, w, 13);
      well(c, badge);
      c.text(badge, String(count), ink, 9, true, Align.Center);
    } else c.text(new Rect(r.x - 4, r.y + r.h + 1, r.w + 8, 13), String(count), ink, 11, true, Align.Center);
    if (id === 'fighter') fighterCost(app, r, short);
    const byKind = id === 'fighter'
      ? [fighterTypes.map((kind) => `${unitType(kind).name}s ${counts.get(kind) ?? 0}`).join(' · ')]
      : [`Woodcutters ${workerCount(town, 'woodcutter')} · Miners ${workerCount(town, 'miner')}`];
    tooltip(c, key, p.hovered, [withKey(app, id === 'fighter' ? 'Give life: fighter' : 'Give life: worker', String(i + 1)), choiceLines[id], ...byKind]);
    litTileRing(app, id, r);
  });
}
// ------------------------------------------------------------------ the choice of a level gained

// The user, 2026-11-29: "when Odin levels up, don't let the choice be put off: make the window come up together with
// the level-up, so it can be chosen right away; pause. And the presentation. And when a building is chosen, the
// building's construction comes up at once."

/**
 * The moment of a level gained and its choice, in interface seconds. A level comes every ten to thirty seconds, so
 * the moment is a quick reward and not a wait: the first card can be taken under half a second after the level and
 * play goes on a third of a second after the choice; the leaves and the ring play on behind the cards.
 */
export const levelMomentRules = {
  /** The world dims a step over this. */
  dim: 0.18,
  /** The share of the window backdrop used in daylight and at full night. */
  shade: 0.85,
  nightShade: 0.55,
  /** The leaves and the ring round Odin, under the cards as they rise over him. */
  burst: 1.1,
  ring: 0.75,
  /** Screen pixels a zoom either side of Odin's feet and above them that his figure hides of the ring's far half, and
   * the fade at its edges. */
  body: 9,
  tall: 34,
  bodyFade: 3,
  leaves: 16,
  /** When the heading over the cards rises, and how long it takes. */
  panel: 0.12,
  panelTime: 0.18,
  /** When the chip's level ticks up, and how long it stands large. */
  tick: 0.12,
  pop: 0.4,
  /** Several levels gained at once tick up one after another, this far apart. */
  step: 0.09,
  /** When the first card is dealt, the gap to the next and how long one takes to slide in and turn up. */
  deal: 0.22,
  dealGap: 0.07,
  dealTime: 0.28,
  /** The share of its deal at which a card is face up and can be taken. */
  faceUp: 0.7,
  /** The chosen card's lift and the others' fall; the world brightens over the same. */
  out: 0.3,
  /** How long a new kind's tile stays lit once chosen. */
  lit: 1.8,
};
interface CardsView {
  town: object | null;
  phase: 'closed' | 'in' | 'out';
  /** Interface time the phase began. */
  at: number;
  /** This deal began with a level gained: the leaves, the ring and the chip's tick. */
  burst: boolean;
  previousPaused: boolean;
  /** The level the chip shows, -1 until known; the level before the moment. */
  shown: number;
  from: number;
  /** Where the cards stood in the last frame drawn, and what they were. */
  rects: Rect[];
  cards: PerkSpec[];
  /** The offer in hand could be swapped, so its cards stand over a row of swap buttons (kept as one is chosen). */
  swappable: boolean;
  chosen: { card: number; row: PerkSpec; to: Rect | null } | null;
  /** Another choice follows the one just made. */
  more: boolean;
  /** What was chosen in this run of choices, shown once the last is made. */
  taken: PerkSpec[];
  swap: { card: number; at: number } | null;
  lit: { type: UnitType; until: number } | null;
  /** What the player held when the cards came: the tool in hand and the build window's page, -1 while it is closed
   * (the pack holds the cards back until it closes, `mayPresent`). */
  held: { tool: Tool; page: number } | null;
  /** What the cards in hand are: a level's, the opening choice or an offer of the Æsir. */
  kind: 'level' | 'opening' | 'aesir';
}
const views = new WeakMap<object, CardsView>();
const viewOf = (app: object): CardsView => {
  let view = views.get(app);
  if (!view)
    views.set(app, (view = {
      town: null, phase: 'closed', at: 0, burst: false, previousPaused: false, shown: -1, from: -1, rects: [], cards: [], swappable: false,
      chosen: null, more: false, taken: [], swap: null, lit: null, held: null, kind: 'level',
    }));
  return view;
};
export const perkCardsOpen = (app: object): boolean => (views.get(app)?.phase ?? 'closed') !== 'closed';
/** The level the chip shows: the old one until it ticks up in the moment of a level gained. */
export function chipLevel(app: object, level: number): number {
  const view = views.get(app);
  if (!view || view.phase === 'closed' || !view.burst || view.from < 0) return level;
  if (view.phase !== 'in') return level;
  // Several levels at once (a boss's fall) tick up one by one, a step each `step`.
  const t = (app as GameHudApp).context.time() - view.at - levelMomentRules.tick;
  return t < 0 ? view.from : Math.min(level, view.from + 1 + Math.floor(t / levelMomentRules.step));
}
/** Nothing else stands in the way: no window, the Log, a building's panel or the pack open, and Odin played. */
function mayPresent(app: GameHudApp): boolean {
  const town = app.town;
  return !!odinOf(town) && !town.combatField && !town.isTitleAutoplay() && !app.context.inModal() && !app.guide.logOpen &&
    app.selected < 0 && !app.inventoryOpen;
}
const clamp01 = (v: number) => Math.max(0, Math.min(1, v));
const easeOut = (v: number) => 1 - (1 - clamp01(v)) ** 3;
const easeInOut = (v: number) => {
  const x = clamp01(v);
  return x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2;
};
const lerpRect = (a: Rect, b: Rect, k: number) =>
  new Rect(a.x + (b.x - a.x) * k, a.y + (b.y - a.y) * k, a.w + (b.w - a.w) * k, a.h + (b.h - a.h) * k);
/** Interface seconds into the phase; with reduced motion every phase is already over. */
const phaseTime = (app: GameHudApp, view: CardsView): number => (app.theme.reducedMotion ? 1e9 : app.context.time() - view.at);

function begin(app: GameHudApp, view: CardsView, burst: boolean): void {
  const odin = odinOf(app.town);
  view.phase = 'in';
  view.at = app.context.time();
  view.burst = burst;
  view.chosen = null;
  view.swap = null;
  if (burst) {
    view.previousPaused = app.paused;
    // After a boss's fall, the level before it: the chip ticks up through every level it brought.
    const fell = takeFallLevel(app);
    view.from = fell >= 0 ? fell : view.shown >= 0 ? view.shown : (odin?.level ?? 1);
    view.taken = [];
    view.held = { tool: app.tool, page: app.globalCard };
    app.cues.push(new Sound(Cue.Notice, 0.7));
  }
  app.paused = true;
  // Keys held and a thumb on the joystick stay held: they steer him again when play goes on.
  holdOdinInput(app.town);
  app.context.cancelPointer();
}
/** The last choice is made: play goes on at the speed it had, and what was chosen is shown where it changed things. */
function finish(app: GameHudApp, view: CardsView): void {
  view.phase = 'closed';
  app.paused = view.previousPaused;
  const now = app.context.time(),
    set = view.taken.filter((row) => row.kind === 'set').at(-1),
    type = view.taken.filter((row) => row.kind === 'type').at(-1);
  if (type) view.lit = { type: type.id.slice(5) as UnitType, until: now + levelMomentRules.lit };
  // A building set opens the build menu or puts its tool in hand; else what the player held is in hand again.
  if (set) openBuildOnSet(app, set.id.slice(4));
  else if (view.held) giveBack(app, view.held);
  view.taken = [];
  view.held = null;
}
/** The tool in hand and the build window on its page, as they were when the cards came. */
function giveBack(app: GameHudApp, held: NonNullable<CardsView['held']>): void {
  if (held.tool !== Tool.Select && app.tool !== held.tool) app.selectTool(held.tool);
  if (held.page >= 0 && app.tool === Tool.Select && app.globalCard !== held.page) openBuildMenu(app, held.page);
}
/** Where a chosen card goes: the Build tile, the new kind's tile, else Odin's level on the chip. */
function targetOf(app: GameAppState, row: PerkSpec): Rect | null {
  if (row.kind === 'set') {
    return lastArc(app)?.tiles.build ?? null;
  }
  if (row.kind === 'type') {
    const types = openTypes(app.town),
      at = types.indexOf(row.id.slice(5) as UnitType);
    return (at >= 0 ? lastArc(app)?.kinds[at] : undefined) ?? null;
  }
  const chip = treeBornChipBounds(app);
  return chip ? new Rect(chip.x, chip.y, chip.w / 2, chip.h) : null;
}
function take(app: GameAppState, card: number): void {
  const view = viewOf(app),
    row = view.cards[card];
  if (view.phase !== 'in' || !row || !takeOffered(app.town, card)) return;
  app.cues.push(new Sound(Cue.Growth, 0.8));
  view.phase = 'out';
  view.at = app.context.time();
  view.chosen = { card, row, to: targetOf(app, row) };
  view.more = pendingPerks(app.town) > 0;
  view.taken.push(row);
}
/** An offer of the Æsir is put by until the next day's battle is over. */
function putBy(app: GameHudApp, view: CardsView): void {
  deferAesir(app.town);
  app.cues.push(new Sound(Cue.Click, 0.8));
  finish(app, view);
}
function swap(app: GameAppState, card: number): void {
  const view = viewOf(app);
  if (view.phase !== 'in' || !swapPerk(app.town, card)) return;
  app.cues.push(new Sound(Cue.Click, 0.8));
  view.swap = { card, at: app.context.time() };
}
/** Keys while the cards are open: 1, 2, 3 take a card once it is face up, so the keys 1 to 5 pressed to choose a kind
 * as the level comes never take a card unseen. True when the key was theirs. */
export function perkCardsKey(app: GameAppState, text: string): boolean {
  const view = views.get(app);
  if (!view || view.phase === 'closed') return false;
  // Escape puts an offer of the Æsir by, so one the stores cannot pay never holds the game.
  if (text === 'escape' && view.kind === 'aesir' && view.phase === 'in') {
    putBy(app as GameHudApp, view);
    return true;
  }
  const card = ['1', '2', '3'].indexOf(text);
  if (card >= 0 && view.phase === 'in' && dealtShare(app as GameHudApp, view, card) >= levelMomentRules.faceUp) take(app, card);
  return card >= 0;
}
/** How far card `i` of the deal in hand has been dealt, 0 to 1. */
function dealtShare(app: GameHudApp, view: CardsView, i: number): number {
  const rules = levelMomentRules;
  let u = (phaseTime(app, view) - (view.burst ? rules.deal : 0.05) - i * rules.dealGap) / rules.dealTime;
  if (view.swap?.card === i) u = Math.min(u, phaseTime(app, { ...view, at: view.swap.at }) / rules.dealTime);
  return clamp01(u);
}

interface CardsLayout {
  /** The heading over the row, and all that the cards, their swap buttons and the heading cover. */
  title: Rect;
  block: Rect;
  /** Each card whole, its board and its paper face; the whole card is what a press takes. */
  cards: Rect[];
  /** A phone held upright: three small cards side by side. */
  narrow: boolean;
  /** The round swap button under each card (its width and height), 0 when the offer cannot be swapped. */
  sb: number;
}
/** Each card is a board of its own, and nothing stands behind them: always a row of upright cards, small on a phone. */
const cardRules = { pad: 8, narrowPad: 5, gap: 20, narrowGap: 8, margin: 24, narrowMargin: 10, titleH: 54, lift: 6, swapGap: 10, tall: 1.18, narrowTall: 1.62, narrowLeast: 190 };
function layout(app: GameHudApp, width: number, height: number, count: number, swappable: boolean): CardsLayout {
  const r = cardRules,
    narrow = count > 1 && width < 640 && height > width,
    gap = narrow ? r.narrowGap : r.gap,
    sb = swappable ? (app.touchMode ? 44 : 34) : 0,
    below = sb ? sb + r.swapGap : 0,
    // The heading keeps under the top band, so it never lies over the clock or the tally dimmed behind it.
    band = Math.min(topBand(app), height / 4),
    room = height - band - 16,
    most = room - r.titleH - below - (narrow ? 8 : 24),
    wide = Math.min(count === 1 ? 304 : 260, (width - (narrow ? r.narrowMargin : r.margin) * 2 - gap * (count - 1)) / count),
    cardH = Math.floor(Math.min(narrow ? Math.max(wide * r.narrowTall, r.narrowLeast) : 270, most)),
    // A card stays upright however short the window: never wider than it is tall.
    cardW = Math.floor(narrow ? wide : Math.min(wide, cardH / r.tall)),
    innerW = cardW * count + gap * (count - 1),
    innerH = cardH + below,
    x = Math.round((width - innerW) / 2),
    y = Math.round(Math.max(band, (height - innerH - r.titleH) / 2)),
    top = y + r.titleH;
  const cards = Array.from({ length: count }, (_, i) => new Rect(x + i * (cardW + gap), top, cardW, cardH));
  return { title: new Rect(x, y, innerW, r.titleH - 10), block: new Rect(x, y, innerW, r.titleH + innerH), cards, narrow, sb };
}
/** The paper face of a card, inside its board. */
const faceOf = (card: Rect, look: CardsLayout): Rect => {
  const pad = look.narrow ? cardRules.narrowPad : cardRules.pad;
  return new Rect(card.x + pad, card.y + pad, card.w - pad * 2, card.h - pad * 2);
};
/** The round swap button under a card. */
const swapOf = (card: Rect, look: CardsLayout): Rect =>
  new Rect(Math.round(card.x + card.w / 2 - look.sb / 2), card.y + card.h + cardRules.swapGap, look.sb, look.sb);
/** A card's own board: dusk with its thickness and hard shadow; a thin gilt trim on a rare card or under the pointer,
 * a pale one on a mastery. */
function cardBoard(app: GameHudApp, r: Rect, row: PerkSpec | null, hovered = false): void {
  const rare = !!row?.rare, mastery = !!row?.mastery;
  board(app.context, r, rare || hovered ? { trim: tone(palette.gilt.lit), trimWidth: 1.5, cut: 8 } :
    mastery ? { trim: tone(palette.limewash.shade), trimWidth: 1.5, cut: 8 } : { cut: 8 });
}
/** A whole card at rest or lifted: its board, its face, and the shadow it leaves where it lay. */
function cardBody(app: GameHudApp, row: PerkSpec, card: Rect, look: CardsLayout, lift: number, hovered: boolean): void {
  if (lift > 0) app.context.rect(new Rect(card.x + 2, card.y + 6, card.w - 4, card.h), app.theme.shadow, 8);
  const at = new Rect(card.x, card.y - lift, card.w, card.h);
  cardBoard(app, at, row, hovered);
  cardFace(app, row, faceOf(at, look));
}
const costWords = (cost: { wood: number; stone: number }): string[] => [cost.wood ? `${cost.wood} wood` : '', cost.stone ? `${cost.stone} stone` : ''];
/** The picture above the words; a phone's small card sets them smaller, never under 11 pixels. */
function cardFace(app: GameHudApp, row: PerkSpec, face: Rect): void {
  const c = app.context, t = app.theme, rare = !!row.rare, mastery = !!row.mastery;
  // A rare card is trimmed in gilt and counts twice; a mastery's trim is pale (`cardBoard`).
  tag(c, face, { cut: 5 });
  const small = face.w < 140,
    compact = small || face.h < 190 || face.w < 180,
    edge = small ? 4 : 6,
    textX = face.x + (small ? 5 : 12),
    textW = face.x + face.w - (small ? 5 : 12) - textX,
    align = Align.Center,
    // A word too long for the card's width sets its words a step smaller, never under 11 pixels.
    fit = (text: string, size: number) => {
      while (size > 11 && text.split(' ').some((word) => c.textWidth(word, size, true) > textW)) size--;
      return size;
    },
    titleSize = fit(row.name, small ? 13 : compact ? 14 : 16),
    bodySize = fit(cardLine(row, perkCount(app.town, row.id) + 1), small ? 12 : compact ? 13 : 14),
    titleH = titleSize + (small ? 3 : 5), lineH = bodySize + (small ? 3 : 4),
    title = wrapText(c, row.name, textW, titleSize, 3, true),
    taken = perkCount(app.town, row.id),
    counted = row.most > 1 && (taken > 0 || rare),
    // A card of the Æsir: what it costs, or what the stores still lack, on its foot.
    lacks = row.cost ? aesirLacks(app.town as unknown as Town, row.cost) : null,
    // The narrowest card sets its cost on two lines, one a good.
    costRows = row.cost && small ? costWords(lacks ?? row.cost).filter((word) => word) : [],
    split = costRows.length > 1 && c.textWidth(costRows.join(', '), 11, true) > textW,
    lines = wrapText(c, cardLine(row, taken + 1), textW, bodySize, 3, true),
    // The words are laid first and the picture takes what is left, so no word is ever cut short.
    foot = split ? 36 : counted || row.cost ? 22 : 6,
    words = title.length * titleH + 3 + lines.length * lineH + (small ? 5 : 8),
    art = new Rect(face.x + edge, face.y + edge, face.w - edge * 2,
      Math.max(24, Math.min(172, face.h * (small ? 0.52 : 0.6), face.h - edge - words - foot))),
    y = art.y + art.h + (small ? 5 : 8);
  c.rect(art, tone(palette.hudPaper.shade), 4);
  perkPicture(c, row, art.inset(4));
  // A row of one kind names it on its picture (the user, 2026-12-02: "as individual kind upgrade cards").
  const unit = perkUnit(row);
  if (unit) {
    // A narrow card's label breaks onto more lines rather than being cut at both sides.
    const word = unitType(unit).name + 's', rows = wrapText(c, word, art.w - 10, 11, 4, true),
      w = Math.min(art.w, Math.max(...rows.map((row) => c.textWidth(row, 11, true))) + 14), h = rows.length * 13 + 5,
      label = new Rect(art.x + art.w - w, art.y + art.h - h, w, h);
    c.rect(label, tone(palette.hudPaper.lit), 3);
    rows.forEach((row, i) => c.text(new Rect(label.x, label.y + 2 + i * 13, w, 14), row, t.ink, 11, true, Align.Center));
  }
  if (rare || mastery) {
    const word = rare ? '×2' : 'Mastery', ribbon = new Rect(art.x, art.y, Math.min(art.w, c.textWidth(word, 11, true) + 14), 18);
    c.rect(ribbon, tone(palette.hudPaper.lit), 3);
    c.text(ribbon, word, tone(rare ? palette.gilt.shade : palette.woad.lit), 11, true, Align.Center);
  }
  title.forEach((word, i) => c.text(new Rect(textX, y + i * titleH, textW, titleH), word, t.ink, titleSize, true, align));
  lines.forEach((line, i) => c.text(new Rect(textX, y + title.length * titleH + 3 + i * lineH, textW, lineH), line, t.ink, bodySize, true, align));
  if (split)
    costRows.forEach((word, i) => c.text(new Rect(textX, face.y + face.h - 34 + i * 14, textW, 16), word, lacks ? t.inkDanger : t.inkAccent, 11, true, align));
  else if (row.cost) {
    const words = (cost: { wood: number; stone: number }) => costWords(cost).filter(Boolean).join(', ');
    c.text(new Rect(textX, face.y + face.h - 20, textW, 16), small ? words(lacks ?? row.cost) : lacks ? `Needs ${words(lacks)} more` : `Costs ${words(row.cost)}`,
      lacks ? t.inkDanger : t.inkAccent, 11, true, align);
  }
  if (counted)
    // The level this card would bring (the user, 2026-11-30: "none of that 'chosen 1 of 4'; just show Lv1, Lv2, Lv3").
    c.text(new Rect(textX, face.y + face.h - 20, textW, 16), rare ? `Rare · Lv ${taken + 2}` : `Lv ${taken + 1}`, rare ? tone(palette.gilt.shade) : t.inkMuted, 11, true, align);
}
/** The back of a card: a dusk board, one inset gilt rule and Odin's knot in the middle (`card-back.ts`).
 * Its outlines are built once for the card's size and squeezed across as it turns. */
function cardBack(app: GameHudApp, card: Rect, share: number): void {
  const c = app.context,
    w = Math.round(card.w),
    h = Math.round(card.h),
    narrowed = new Rect(card.x + (card.w * (1 - share)) / 2, card.y, card.w * share, card.h);
  board(c, narrowed, { cut: 8, fill: tone(palette.hudBoard.shade), trim: { r: 0, g: 0, b: 0, a: 0 } });
  if (narrowed.w < 6) return;
  const ink: Record<CardBackTone, readonly [number, number, number]> = {
    field: palette.hudBoard.shade,
    gilt: palette.gilt.lit,
    giltShade: palette.gilt.shade,
  };
  c.paint(JSON.stringify(['card-back', w, h]), () => {
    const scene = new c.tvg.Scene(),
      outline = (d: (string | number)[], evenOdd: boolean) => {
        const shape = new c.tvg.Shape();
        for (let i = 0; i < d.length; ) {
          const op = d[i++], n = (k: number) => d[i + k] as number;
          if (op === 'M') shape.moveTo(n(0), n(1)), (i += 2);
          else if (op === 'L') shape.lineTo(n(0), n(1)), (i += 2);
          else if (op === 'C') shape.cubicTo(n(0), n(1), n(2), n(3), n(4), n(5)), (i += 6);
          else shape.close();
        }
        if (evenOdd) shape.fillRule(c.tvg.FillRule.EvenOdd);
        return shape;
      };
    for (const p of cardBackPaths(w, h)) {
      const shape = outline(p.d, !!p.evenOdd);
      const [r, g, b] = ink[p.tone];
      shape.fill(r, g, b, 255);
      if (p.clip) shape.clip(outline(p.clip, true).fill(0, 0, 0, 255));
      scene.add(shape);
      shape.dispose();
    }
    return scene;
  }, { e11: share, e12: 0, e13: narrowed.x, e21: 0, e22: 1, e23: card.y, e31: 0, e32: 0, e33: 1 });
}
/** A card as it is dealt: it slides up into its place and turns face up; under the pointer it lifts, and a press
 * anywhere on it takes it. `u` runs 0 to 1. */
function dealtCard(app: GameHudApp, screen: Rect, row: PerkSpec, i: number, cr: Rect, look: CardsLayout, u: number, canSwap: boolean): void {
  if (u <= 0) return;
  const c = app.context,
    id = 'perk-cards/card-' + i,
    slide = easeOut(u / 0.6),
    at = new Rect(cr.x, cr.y + (1 - slide) * 90, cr.w, cr.h),
    turn = clamp01((u - 0.4) / ((levelMomentRules.faceUp - 0.4) * 2)),
    width = Math.abs(Math.cos(Math.PI * easeInOut(turn))),
    payable = !row.cost || !aesirLacks(app.town as unknown as Town, row.cost),
    alpha = Math.round(255 * clamp01(u * 4));
  c.layer(screen, () => {
    if (turn < 0.5) {
      cardBack(app, at, width);
      return;
    }
    const face = faceOf(at, look);
    if (turn < 1) {
      const narrowed = new Rect(at.x + (at.w * (1 - width)) / 2, at.y, at.w * width, at.h);
      cardBoard(app, narrowed, row);
      c.clip(narrowed, () => cardFace(app, row, face));
      return;
    }
    // A card of the Æsir the stores cannot pay for cannot be taken.
    const s = c.control(id, at, (e) => {
        if (e.type === EventType.Activate) take(app, i);
      }, payable),
      // The whole card lifts under the pointer; a finger presses it down instead.
      pointer = c.pointer(),
      over = payable && !app.touchMode && at.contains(pointer.x, pointer.y),
      lift = s.pressed ? 0 : over || s.focused ? cardRules.lift : 0;
    cardBody(app, row, at, look, lift, over || s.focused);
    // Its key on a chip standing off the card's top right corner.
    if (keysShown(app)) {
      const chip = new Rect(at.x + at.w - 14, at.y - lift - 7, 20, 20);
      tag(c, chip, { cut: 4 });
      c.text(chip, String(i + 1), app.theme.ink, 12, true, Align.Center);
    }
    if (look.sb) swapButton(app, id + '/swap', swapOf(at, look), canSwap, () => swap(app, i));
  }, alpha);
}
/** Under a card, a round tile with the circling arrows: deal another card in its place, once an offer. */
function swapButton(app: GameHudApp, id: string, r: Rect, enabled: boolean, run: () => void): void {
  const c = app.context,
    s = c.control(id, r, (e) => {
      if (e.type === EventType.Activate) run();
    }, enabled),
    radius = r.w / 2,
    sink = enabled ? (s.pressed ? 1 : 3) : 0,
    face = new Rect(r.x, r.y + 3 - sink, r.w, r.h),
    hot = enabled && (s.hovered || s.focused),
    disc = (x: number, y: number, rr: number, ink: Color) => {
      c.paint(JSON.stringify(['swap-disc', x, y, rr, ink]), () => new c.tvg.Shape().appendCircle(x, y, rr, rr).fill(ink.r, ink.g, ink.b, ink.a));
    },
    cx = face.x + radius, cy = face.y + radius;
  // A round tile: its hard shadow and thickness under it while it can be pressed; under the pointer its arrows turn gilt.
  if (enabled) {
    disc(cx, r.y + radius + 4, radius, app.theme.shadow);
    disc(cx, r.y + radius + 3, radius, tone(palette.hudBoard.shade));
  }
  disc(cx, cy, radius, tone(enabled ? palette.hudBoard.lit : palette.hudWell.lit));
  hudGlyph(c, 'swap', face.x + face.w / 2, face.y + face.h / 2, enabled ? tone(hot ? palette.gilt.lit : palette.limewash.lit) : app.theme.muted, (r.w * 0.62) / 24);
  // Its word under it while the pointer is on it.
  if (!app.touchMode && hot) {
    const w = c.textWidth('Swap', 12, true) + 16, label = new Rect(Math.round(cx - w / 2), r.y + r.h + 8, w, 20);
    tag(c, label, { cut: 4 });
    c.text(label, 'Swap', app.theme.ink, 12, true, Align.Center);
  }
}
/**
 * A band along an ellipse from angle `from` to `to` (screen radians, the lower side between 0 and pi), `width` wide
 * where `share` (of its point's x from the middle and its angle) is 1 and thinning to nothing where it is 0, as one
 * closed outline of smooth cubics; null when nothing of it shows.
 */
function ringBand(shape: Shape, cx: number, cy: number, rx: number, ry: number, width: number, from: number, to: number, share: (x: number, a: number) => number): Shape | null {
  const steps = 28,
    outer: [number, number][] = [],
    inner: [number, number][] = [];
  let any = false;
  for (let i = 0; i <= steps; ++i) {
    const a = from + ((to - from) * i) / steps,
      x = Math.cos(a) * rx,
      half = (width / 2) * clamp01(share(x, a));
    if (half > 0.05) any = true;
    outer.push([cx + Math.cos(a) * (rx + half), cy + Math.sin(a) * (ry + half / 2)]);
    inner.push([cx + Math.cos(a) * (rx - half), cy + Math.sin(a) * (ry - half / 2)]);
  }
  if (!any) return null;
  const loop = [...outer, ...inner.reverse()],
    n = loop.length,
    at = (i: number) => loop[(i + n) % n];
  shape.moveTo(loop[0][0], loop[0][1]);
  // Catmull-Rom through the points, as cubics.
  for (let i = 0; i < n; ++i) {
    const p0 = at(i - 1), p1 = at(i), p2 = at(i + 1), p3 = at(i + 2);
    shape.cubicTo(p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6, p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6, p2[0], p2[1]);
  }
  return shape.close();
}
/** Leaves bursting and rising round Odin and a flat ring spreading from his feet, over the dimmed world. */
function levelBurst(app: GameHudApp, t: number): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin || t >= levelMomentRules.burst) return;
  const c = app.context,
    feet = app.camera.toScreen(project(shownPosition(town, odin).x, shownPosition(town, odin).y), app.viewWidth, app.viewHeight),
    scale = Math.max(0.8, Math.min(1.8, app.camera.zoom / 1.4)),
    lit = palette.gilt.lit,
    shade = palette.gilt.shade,
    seed = odin.level * 977 + town.world.seed();
  c.paint(JSON.stringify(['level-burst', Math.round(t * 60), feet.x, feet.y, scale]), () => {
    const scene = new c.tvg.Scene(),
      add = (shape: Shape) => {
        scene.add(shape);
        shape.dispose();
      };
    // The ring spreading on the ground from his feet: its near half (the lower side on screen) whole, its far half
    // only where it lies beside him, so it passes behind his figure (the user, 2026-11-30: "It should show with its
    // upper side hidden and its lower side showing"). A band in its shade under a band lit, thinning as it spreads.
    const ring = clamp01(t / levelMomentRules.ring);
    if (ring < 1) {
      const rx = (10 + 80 * easeOut(ring)) * scale,
        a = Math.round(255 * (1 - ring * ring)),
        w = (7 - 5 * ring) * scale,
        body = levelMomentRules.body * app.camera.zoom,
        tall = levelMomentRules.tall * app.camera.zoom,
        fade = levelMomentRules.bodyFade * app.camera.zoom;
      // Beyond his sides, or above his head, the far half shows too: all of it is drawn and his figure's box thins it away.
      const behind = Math.PI / 2;
      const clear = rx / 2 - tall >= fade;
      for (const [dy, width, tone] of [[1.5 * scale, w, shade], [0, w * 0.7, lit]] as const) {
        // Its far side wholly above his head: the whole ring shows, a band between two ellipses.
        if (clear) {
          add(new c.tvg.Shape().appendCircle(feet.x, feet.y + dy, rx + width / 2, rx / 2 + width / 4)
            .appendCircle(feet.x, feet.y + dy, rx - width / 2, rx / 2 - width / 4, false).fill(tone[0], tone[1], tone[2], a));
          continue;
        }
        const shape = ringBand(new c.tvg.Shape(), feet.x, feet.y + dy, rx, rx / 2, width, -behind, Math.PI + behind, (x, angle) =>
          Math.sin(angle) < 0 ? Math.max((Math.abs(x) - body) / fade, (-Math.sin(angle) * rx / 2 - tall) / fade) : 1);
        if (shape) add(shape.fill(tone[0], tone[1], tone[2], a));
      }
    }
    // The leaves: lenses of gilt, each half lit and half in shade along its midrib.
    for (let j = 0; j < levelMomentRules.leaves; ++j) {
      const life = 0.85 + 0.25 * hash01(seed, j, 1),
        p = (t - 0.03 * j) / life;
      if (p <= 0 || p >= 1) continue;
      const way = -Math.PI / 2 + (hash01(seed, j, 2) - 0.5) * 2.6,
        reach = (40 + 44 * hash01(seed, j, 3)) * scale,
        out = easeOut(p * 1.6),
        sway = Math.sin(p * 7 + j) * 6 * scale * p,
        x = feet.x + Math.cos(way) * reach * out + sway,
        y = feet.y - 22 * scale + Math.sin(way) * reach * 0.8 * out - 40 * scale * p,
        size = (6.5 + 3 * hash01(seed, j, 4)) * scale * Math.min(1, p / 0.15) * (p > 0.6 ? 1 - (p - 0.6) / 0.4 : 1),
        angle = way + (hash01(seed, j, 5) - 0.5) * 1.6 + p * (hash01(seed, j, 6) - 0.5) * 6,
        dx = Math.cos(angle) * size,
        dy = Math.sin(angle) * size,
        nx = -dy * 0.66,
        ny = dx * 0.66;
      if (size <= 0.2) continue;
      const tipA = [x + dx, y + dy] as const,
        tipB = [x - dx, y - dy] as const,
        half = (side: number, shape: Shape) =>
          shape.cubicTo(x - dx * 0.4 * side + nx * side, y - dy * 0.4 * side + ny * side, x + dx * 0.4 * side + nx * side, y + dy * 0.4 * side + ny * side, ...(side > 0 ? tipA : tipB));
      // The whole leaf in shade: from one tip round the far side to the other and back round the near side.
      add(
        new c.tvg.Shape()
          .moveTo(...tipB)
          .cubicTo(x - dx * 0.4 - nx, y - dy * 0.4 - ny, x + dx * 0.4 - nx, y + dy * 0.4 - ny, ...tipA)
          .cubicTo(x + dx * 0.4 + nx, y + dy * 0.4 + ny, x - dx * 0.4 + nx, y - dy * 0.4 + ny, ...tipB)
          .close()
          .fill(shade[0], shade[1], shade[2], 255),
      );
      // Its lit half, down to the midrib.
      add(half(1, new c.tvg.Shape().moveTo(...tipB)).close().fill(lit[0], lit[1], lit[2], 255));
    }
    return scene;
  });
}
/**
 * A level gained that brings a choice: the game stops at once, the moment plays and the three cards are dealt;
 * nothing puts the choice off. A window open in the way (the Log, a building's panel, the pack) holds it until it
 * closes. Choosing lifts the card toward what it changes, the others fall away and play goes on.
 */
export function perkCards(app: GameHudApp, width: number, height: number): void {
  const view = viewOf(app),
    town = app.town,
    odin = odinOf(town),
    c = app.context,
    rules = levelMomentRules;
  if (view.town !== town) {
    if (view.phase !== 'closed') app.paused = view.previousPaused;
    Object.assign(view, { town, phase: 'closed', shown: -1, taken: [], lit: null, held: null });
  }
  if (!odin) return;
  if (view.phase === 'closed') {
    if (!pendingPerks(town)) {
      view.shown = odin.level;
      return;
    }
    // A boss's fall holds its levels until its moment is over, then deals them in one (`boss-fall-moment.ts`).
    if (!mayPresent(app) || bossFallHolds(app)) return;
    // The opening choice waits for the arrival on the shore to settle.
    if (perkOffer(town)?.kind === 'opening' && openingHeld(app)) return;
    begin(app, view, true);
  }
  const t = phaseTime(app, view),
    out = view.phase === 'out',
    k = out ? clamp01(t / rules.out) : 0;
  if (out && k >= 1) {
    if (view.more && pendingPerks(town)) begin(app, view, false);
    else {
      finish(app, view);
      return;
    }
  }
  const offer = view.phase === 'in' ? perkOffer(town) : null;
  if (view.phase === 'in') {
    if (!offer) {
      finish(app, view);
      return;
    }
    // A study may stand any rows in the offer's place (`studies/card-words`).
    view.cards = (globalThis as { stagedCards?: PerkSpec[] }).stagedCards ?? offer.cards;
    view.kind = offer.kind ?? 'level';
  }
  if (offer) view.swappable = !offer.fixed;
  const look = layout(app, width, height, view.cards.length, view.swappable),
    screen = new Rect(0, 0, width, height);
  if (view.phase === 'in') view.rects = look.cards;
  const tin = view.phase === 'in' ? phaseTime(app, view) : 1e9,
    dim = view.phase === 'in' ? (view.burst ? easeOut(tin / rules.dim) : 1) : view.more ? 1 : 1 - easeInOut(k),
    shade = rules.shade + (rules.nightShade - rules.shade) * town.climate().night;
  const rise = view.phase === 'in' && view.burst ? easeOut((tin - rules.panel) / rules.panelTime) : 1;
  windowBackdrop(c, screen, look.block, 'perk-cards', 'perk-cards/card-0', () => {}, dim * shade);
  if (view.burst && view.phase === 'in') levelBurst(app, tin);
  // His level on the chip reads over the dim, and ticks up a moment after the level is gained.
  const popAt = view.burst && view.phase === 'in' ? tin - rules.tick : -1,
    pop = popAt >= 0 && popAt < rules.pop ? Math.sin((Math.PI * popAt) / rules.pop) : 0;
  c.layer(screen, () => void odinLevelCell(app, chipLevel(app, odin.level), pop), Math.round(255 * dim));
  // No board behind the cards: the heading is lettering over the dimmed world, risen over the moment once it is seen.
  c.layer(screen, () => {
    const waiting = pendingPerks(town),
      tt = app.theme,
      head = look.title;
    // Several levels at once say whence they came: "From level 14 to 18".
    const title = view.kind === 'opening' ? 'You are Odin' : view.kind === 'aesir' ? 'The Æsir answer' :
      view.from >= 0 && odin.level - view.from > 1 ? `From level ${view.from} to ${odin.level}` : `Odin reached level ${odin.level}`;
    // An offer of the Æsir may be put by until the next day's battle is over.
    const later = view.kind === 'aesir' && view.phase === 'in', words = head,
      // With nothing the stores can pay, Later is the one way on, so it is the gilt button.
      poor = later && view.cards.every((row) => row.cost && aesirLacks(town as unknown as Town, row.cost));
    floatingWords(c, new Rect(words.x, words.y, words.w, 26), title, tt.accent, 20);
    if (view.phase === 'in')
      floatingWords(
        c,
        new Rect(words.x, words.y + 26, words.w, 18),
        view.kind === 'opening' ? 'Breathe life into the trees and make Midgard, the world of humans.' :
          view.kind === 'aesir' ? (poor ? 'The stores cannot pay yet. Choose Later.' : 'One god joins the defence, paid from the stores.') :
          offer?.fixed ? 'Choose how your settlement grows.' :
          waiting > 1 ? `Choose one. ${waiting} choices wait.` : 'Choose one. You may swap one card once.',
        tt.text,
        12,
      );
    if (later) {
      const foot = Math.max(...look.cards.map((r) => r.y + r.h)), lw = 180, lh = app.touchMode ? 48 : 36;
      button(c, 'perk-cards/later', new Rect(width / 2 - lw / 2, foot + 18, lw, lh), 'Later', () => putBy(app, view), poor ? ButtonStyle.Primary : ButtonStyle.Default);
    }
  }, Math.round(255 * Math.min(dim, rise)));
  if (view.phase === 'in') {
    view.cards.forEach((row, i) =>
      dealtCard(app, screen, row, i, look.cards[i], look, dealtShare(app, view, i), offer!.canSwap),
    );
    if (tin < rules.deal + rules.dealGap * 3 + rules.dealTime + rules.burst || view.swap) c.requestAnimationFrame();
    return;
  }
  // Chosen: the card lifts toward what it changes, the others fall away.
  const chosen = view.chosen!;
  view.cards.forEach((row, i) => {
    const cr = view.rects[i];
    if (!cr) return;
    if (i !== chosen.card) {
      const fall = k * k;
      c.layer(screen, () => cardBody(app, row, new Rect(cr.x, cr.y + fall * 140, cr.w, cr.h), look, 0, false), Math.round(255 * (1 - k)));
      return;
    }
    const raised = new Rect(cr.x, cr.y - cardRules.lift - 10, cr.w, cr.h);
    if (k < 0.25) {
      const up = easeOut(k / 0.25);
      cardBody(app, row, cr, look, cardRules.lift + 10 * up, true);
      return;
    }
    // It folds into a token of its picture that flies to what it changes.
    const face = faceOf(raised, look),
      to = chosen.to ?? new Rect(face.x + face.w / 2 - 20, face.y - 80, 40, 40),
      m = easeInOut((k - 0.25) / 0.75),
      token = lerpRect(face, to, m);
    c.layer(screen, () => {
      tag(c, token, { cut: 5 });
      perkPicture(c, row, token.inset(3));
    }, Math.round(255 * (m < 0.8 ? 1 : 1 - (m - 0.8) / 0.2)));
  });
  c.requestAnimationFrame();
}
/**
 * The opening choice waits for the arrival on the shore to come to rest (the user, 2026-12-03: "once the camera has
 * finished moving"): until the arrival's drawing back is over (`holdOpening`) and the view has then stood still a beat.
 * If the view never settles, the cards come anyway once `most` has passed since play began.
 */
const openingRules = { beat: 0.3, most: 8 };
const openingWaits = new WeakMap<object, { begun: number; still: number; settling: boolean; view: string }>();
/** Play begins (the frozen game drawn behind the saga is let go): the opening choice's wait starts over from now. */
export function startOpeningWait(town: object): void {
  const wait = openingWaits.get(town);
  if (wait) Object.assign(wait, { begun: NaN, still: NaN });
}
/** The arrival's camera is moving (true) or has let go (false). */
export function holdOpening(town: object, settling: boolean): void {
  const wait = openingWaits.get(town);
  if (wait) wait.settling = settling;
  else openingWaits.set(town, { begun: NaN, still: NaN, settling, view: '' });
}
function openingHeld(app: GameHudApp): boolean {
  const now = app.context.time(), camera = app.camera, view = `${camera.x},${camera.y},${camera.zoom}`;
  let wait = openingWaits.get(app.town);
  if (!wait) openingWaits.set(app.town, (wait = { begun: now, still: now, settling: false, view }));
  if (Number.isNaN(wait.begun)) Object.assign(wait, { begun: now, still: now, view });
  if (wait.settling || view !== wait.view) Object.assign(wait, { still: now, view });
  if (now - wait.still >= openingRules.beat || now - wait.begun >= openingRules.most) return false;
  app.context.requestAnimationFrame();
  return true;
}
/** The chosen kind's tile is ringed in gilt for a moment after the choice. */
function litTileRing(app: GameHudApp | GameCommandApp, id: string, r: Rect): void {
  const lit = views.get(app)?.lit,
    now = app.context.time();
  if (!lit || lit.type !== id || now >= lit.until) return;
  const left = (lit.until - now) / levelMomentRules.lit,
    pulse = 0.5 + 0.5 * Math.cos((1 - left) * Math.PI * 5);
  const ink = tone(palette.gilt.lit, Math.round(255 * Math.min(1, left * 2) * (0.45 + 0.55 * pulse))),
    ring = r.h / 2 + 3;
  app.context.paint(JSON.stringify(['kind-ring', r, ink]), () =>
    new app.context.tvg.Shape()
      .appendRect(r.x - 3, r.y - 3, r.w + 6, r.h + 6, { rx: ring, ry: ring })
      .fill(0, 0, 0, 0)
      .stroke({ width: 2.5, color: [ink.r, ink.g, ink.b, ink.a] }),
  );
  app.context.requestAnimationFrame();
}

const tone = (rgb: readonly number[], a = 255) => ({ r: rgb[0], g: rgb[1], b: rgb[2], a });
