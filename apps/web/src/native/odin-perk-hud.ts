// Odin's choices on screen: the row of unit types to give life as, the three cards of a level gained, and the bar of
// his mana beside him. The engine's rules are `odin-perks.ts`, `unit-types.ts` and `odin-mana.ts`.
import type { Shape } from '@thorvg/webcanvas';
import { Align, ButtonStyle, EventType, Rect, board, button, tag } from '../../../../packages/native-ui/src';
import { palette } from '../../../../packages/content/src/midgard-palette';
import { Cue, Sound } from '../../../../packages/native-audio/src/sound-types';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { lastManaChange, manaMost, odinMana } from '../../../../packages/engine/src/odin-mana';
import {
  canSwap,
  openTypes,
  pendingPerks,
  perkCount,
  perkOffer,
  swapPerk,
  takeOffered,
  type PerkSpec,
} from '../../../../packages/engine/src/odin-perks';
import { project } from '../../../../packages/engine/src/geometry';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { toggledType, toggleType, unitType, type UnitType } from '../../../../packages/engine/src/unit-types';
import type { Town } from '../../../../packages/engine/src/town';
import type { GameAppState } from './game-app-state';
import type { GameHudApp } from './game-hud-contract';
import { tooltip, wrapText } from './game-combat-hud';
import type { GameCommandApp } from './game-commands';
import { hudGlyph, type HudGlyph } from './hud-glyphs';
import { windowBackdrop } from './hud-window';
import { clearOdinInput, openBuildOnSet } from './odin-controls';
import { discRect, discTile, keyChip, lastArc, type Disc } from './odin-arc';
import { odinLevelCell, treeBornChipBounds } from './tree-born-hud';
import { shownPosition } from './presented-motion';

const typeGlyphs: Record<UnitType, HudGlyph> = { worker: 'work', warrior: 'warrior', archer: 'bow', mage: 'staff', breaker: 'club' };
const typeLines: Record<UnitType, string> = {
  worker: 'Works faster than the others and uses tools well.',
  warrior: 'Born with a spear, an axe or a sword.',
  archer: 'Born with a bow.',
  mage: 'Born with a staff.',
  breaker: 'Born with a club that knocks foes back.',
};
const perkGlyph = (row: PerkSpec): HudGlyph => {
  if (row.kind === 'type') return typeGlyphs[row.id.slice(5) as UnitType] ?? 'unit';
  if (row.kind === 'set') return 'build';
  if (row.kind === 'mana') return 'mana';
  if (row.kind === 'life') return 'wake';
  if (row.kind === 'odin') return 'attack';
  if (row.id === 'units:shields') return 'warrior';
  if (row.id === 'units:sweeps') return 'attack';
  if (row.id === 'units:chain') return 'staff';
  if (row.id === 'units:healing') return 'wake';
  return row.id === 'units:work' ? 'work' : row.id === 'units:stone' || row.id === 'units:iron' ? 'gear' : 'unit';
};

// ------------------------------------------------------------------ the unit types

/** Keys 1 to 5: what the next tree is given life as. False when that type is not open. */
export function pickTypeByKey(app: GameCommandApp, slot: number): boolean {
  const town = app.town;
  const id = openTypes(town)[slot];
  if (!id) return true;
  chooseType(app, id);
  return true;
}
function chooseType(app: Pick<GameAppState, 'town' | 'cues'>, id: UnitType): void {
  if (toggledType(app.town) === id) return;
  toggleType(app.town, id);
  app.cues.push(new Sound(Cue.Click, 0.7));
}
/** The open kinds as round tiles on the arc's outer ring (`odin-arc.ts`), the chosen one lit. Nothing while only workers can be made. */
export function unitTypeTiles(app: GameCommandApp, kinds: Disc[], side: 1 | -1): void {
  const town = app.town;
  const types = openTypes(town);
  if (types.length < 2) return;
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    chosen = toggledType(town);
  types.forEach((id, i) => {
    const disc = kinds[i];
    if (!disc) return;
    const lit = id === chosen,
      key = 'odin/type-' + id,
      s = discTile(c, key, disc, () => chooseType(app, id), { lit }),
      name = unitType(id).name;
    hudGlyph(c, typeGlyphs[id], disc.x, disc.y + s.lift, lit ? t.accentText : t.text, disc.d / 52);
    if (!touch) {
      keyChip(c, disc, side, String(i + 1));
      tooltip(c, key, s.hovered, [`Give life: ${name.toLowerCase()} (${i + 1})`, typeLines[id]]);
    }
    litTileRing(app, id, discRect(disc));
  });
}

// ------------------------------------------------------------------ the choice of a level gained

// The user, 2026-11-29: "when Odin levels up, don't let the choice be put off: make the window come up together with
// the level-up, so it can be chosen right away; pause. And the presentation. And when a building is chosen, the
// building's construction comes up at once."

/** The moment of a level gained and its choice, in interface seconds. */
export const levelMomentRules = {
  /** The world dims a step over this. */
  dim: 0.3,
  /** How dark the dimmed world is, of the windows' backdrop. */
  shade: 0.85,
  /** The leaves and the ring round Odin, before the panel rises over him. */
  burst: 1.1,
  ring: 0.75,
  leaves: 16,
  /** When the panel rises, and how long it takes. */
  panel: 0.45,
  panelTime: 0.25,
  /** When the chip's level ticks up, and how long it stands large. */
  tick: 0.3,
  pop: 0.45,
  /** When the first card is dealt, the gap to the next and how long one takes to slide in and turn up. */
  deal: 0.6,
  dealGap: 0.12,
  dealTime: 0.36,
  /** The chosen card's lift and the others' fall; the world brightens over the same. */
  out: 0.5,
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
  chosen: { card: number; row: PerkSpec; to: Rect | null } | null;
  /** Another choice follows the one just made. */
  more: boolean;
  /** What was chosen in this run of choices, shown once the last is made. */
  taken: PerkSpec[];
  swap: { card: number; at: number } | null;
  lit: { type: UnitType; until: number } | null;
}
const views = new WeakMap<object, CardsView>();
const viewOf = (app: object): CardsView => {
  let view = views.get(app);
  if (!view)
    views.set(app, (view = {
      town: null, phase: 'closed', at: 0, burst: false, previousPaused: false, shown: -1, from: -1, rects: [], cards: [],
      chosen: null, more: false, taken: [], swap: null, lit: null,
    }));
  return view;
};
export const perkCardsOpen = (app: object): boolean => (views.get(app)?.phase ?? 'closed') !== 'closed';
/** The level the chip shows: the old one until it ticks up in the moment of a level gained. */
export function chipLevel(app: object, level: number): number {
  const view = views.get(app);
  if (!view || view.phase === 'closed' || !view.burst || view.from < 0) return level;
  return view.phase === 'in' && (app as GameHudApp).context.time() - view.at < levelMomentRules.tick ? view.from : level;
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
    view.from = view.shown >= 0 ? view.shown : (odin?.level ?? 1);
    view.taken = [];
    app.cues.push(new Sound(Cue.Notice, 0.7));
  }
  app.paused = true;
  clearOdinInput(app.town);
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
  if (set) openBuildOnSet(app, set.id.slice(4));
  view.taken = [];
}
/** Where a chosen card goes: the Build tile, the new kind's tile, else Odin's level on the chip. */
function targetOf(app: GameAppState, row: PerkSpec): Rect | null {
  if (row.kind === 'set') {
    const build = lastArc(app)?.discs.build;
    return build ? discRect(build) : null;
  }
  if (row.kind === 'type') {
    const types = openTypes(app.town),
      at = types.indexOf(row.id.slice(5) as UnitType);
    const disc = at >= 0 ? lastArc(app)?.kinds[at] : undefined;
    return disc ? discRect(disc) : null;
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
function swap(app: GameAppState, card: number): void {
  const view = viewOf(app);
  if (view.phase !== 'in' || !swapPerk(app.town, card)) return;
  app.cues.push(new Sound(Cue.Click, 0.8));
  view.swap = { card, at: app.context.time() };
}
/** Keys while the cards are open: 1, 2, 3 take a card. True when the key was theirs. */
export function perkCardsKey(app: GameAppState, text: string): boolean {
  if (!perkCardsOpen(app)) return false;
  const card = ['1', '2', '3'].indexOf(text);
  if (card >= 0) take(app, card);
  return card >= 0;
}

interface CardsLayout {
  panel: Rect;
  cards: Rect[];
  narrow: boolean;
  /** The height of the Choose and Swap row under each card. */
  bh: number;
}
function layout(app: GameHudApp, width: number, height: number, count: number): CardsLayout {
  const touch = app.touchMode,
    narrow = width < 640,
    gap = 12,
    cardW = narrow ? Math.min(360, width - 48) : Math.min(220, (width - 72 - gap * (count - 1)) / count),
    cardH = narrow ? (touch ? 128 : 112) : 196,
    bh = touch ? 44 : 28,
    innerW = narrow ? cardW : cardW * count + gap * (count - 1),
    innerH = narrow ? cardH * count + gap * (count - 1) : cardH,
    w = innerW + 32,
    h = innerH + 32 + 64,
    panel = new Rect(Math.round((width - w) / 2), Math.round(Math.max(8, (height - h) / 2)), w, Math.min(h, height - 16)),
    top = panel.y + 64 + 8;
  const cards = Array.from({ length: count }, (_, i) =>
    narrow ? new Rect(panel.x + 16, top + i * (cardH + gap), cardW, cardH) : new Rect(panel.x + 16 + i * (cardW + gap), top, cardW, cardH),
  );
  return { panel, cards, narrow, bh };
}
/** The face of a card: paper, its glyph, its name and line. */
function cardFace(app: GameHudApp, row: PerkSpec, face: Rect, narrow: boolean, number: number, hovered: boolean): void {
  const c = app.context,
    t = app.theme;
  tag(c, face, { cut: 5 });
  if (hovered) c.rect(new Rect(face.x + 4, face.y + face.h - 4, face.w - 8, 2), t.inkAccent, 1);
  const glyphAt = narrow ? { x: face.x + 30, y: face.y + face.h / 2 } : { x: face.x + face.w / 2, y: face.y + 34 };
  hudGlyph(c, perkGlyph(row), glyphAt.x, glyphAt.y, t.inkAccent, narrow ? 1.25 : 1.6);
  const textX = narrow ? face.x + 60 : face.x + 12,
    textW = narrow ? face.w - 72 : face.w - 24,
    titleY = narrow ? face.y + 8 : face.y + 66;
  c.text(new Rect(textX, titleY, textW, 20), c.elideText(row.name, textW, 14, true), t.ink, 14, true, narrow ? Align.Start : Align.Center);
  wrapText(c, row.line, textW, 11, narrow ? 2 : 5).forEach((line, n) =>
    c.text(new Rect(textX, titleY + 22 + n * 15, textW, 15), line, t.inkMuted, 11, false, narrow ? Align.Start : Align.Center),
  );
  const taken = perkCount(app.town, row.id);
  if (row.most > 1 && taken > 0)
    c.text(new Rect(textX, face.y + face.h - 18, textW, 14), `Chosen ${taken} of ${row.most}`, t.inkMuted, 9, true, narrow ? Align.End : Align.Center);
  if (!app.touchMode && number > 0) c.text(new Rect(face.x + 6, face.y + 4, 14, 14), String(number), t.inkMuted, 10, true);
}
/** The back of a card: a dusk board with a gilt leaf. */
function cardBack(app: GameHudApp, back: Rect): void {
  board(app.context, back);
  if (back.w > 24) hudGlyph(app.context, 'wake', back.x + back.w / 2, back.y + back.h / 2, tone(palette.gilt.lit), Math.min(1.4, back.w / 60));
}
/** A card as it is dealt: it slides up into its place and turns face up. `u` runs 0 to 1. */
function dealtCard(app: GameHudApp, screen: Rect, row: PerkSpec, i: number, cr: Rect, look: CardsLayout, u: number, canSwap: boolean, swapped: boolean): void {
  if (u <= 0) return;
  const c = app.context,
    id = 'perk-cards/card-' + i,
    slide = easeOut(u / 0.6),
    at = new Rect(cr.x, cr.y + (1 - slide) * 90, cr.w, cr.h),
    turn = clamp01((u - 0.4) / 0.6),
    width = Math.abs(Math.cos(Math.PI * easeInOut(turn))),
    faceH = cr.h - (look.narrow ? look.bh + 8 : look.bh + 12),
    alpha = Math.round(255 * clamp01(u * 4));
  c.layer(screen, () => {
    const narrowed = new Rect(at.x + (at.w * (1 - width)) / 2, at.y, at.w * width, faceH);
    if (turn < 0.5) {
      cardBack(app, narrowed);
      return;
    }
    const s = c.control(id, new Rect(at.x, at.y, at.w, faceH), (e) => {
        if (e.type === EventType.Activate) take(app, i);
      }),
      lift = s.pressed ? 2 : 0;
    c.clip(new Rect(narrowed.x, narrowed.y - 4, narrowed.w, faceH + 12), () =>
      cardFace(app, row, new Rect(at.x, at.y + lift, at.w, faceH), look.narrow, i + 1, s.hovered || s.focused),
    );
    if (turn < 1) return;
    // Under each card: take it, or swap it once.
    const bw = (cr.w - 8) / 2,
      by = at.y + cr.h - look.bh;
    button(c, id + '/take', new Rect(at.x, by, bw, look.bh), 'Choose', () => take(app, i), ButtonStyle.Primary, true, undefined, false, { fontSize: 11 });
    button(c, id + '/swap', new Rect(at.x + bw + 8, by, bw, look.bh), swapped ? 'Swapped' : 'Swap', () => swap(app, i), ButtonStyle.Default, canSwap, undefined, false, { fontSize: 11 });
  }, alpha);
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
    // The ring: a shaded ellipse under a lit one, spreading and thinning.
    const ring = clamp01(t / levelMomentRules.ring);
    if (ring < 1) {
      const rx = (10 + 80 * easeOut(ring)) * scale,
        a = Math.round(255 * (1 - ring * ring)),
        w = (7 - 5 * ring) * scale;
      add(new c.tvg.Shape().appendCircle(feet.x, feet.y + 1.5 * scale, rx, rx / 2).fill(0, 0, 0, 0).stroke({ width: w, color: [shade[0], shade[1], shade[2], a] }));
      add(new c.tvg.Shape().appendCircle(feet.x, feet.y, rx, rx / 2).fill(0, 0, 0, 0).stroke({ width: w * 0.7, color: [lit[0], lit[1], lit[2], a] }));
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
    Object.assign(view, { town, phase: 'closed', shown: -1, taken: [], lit: null });
  }
  if (!odin) return;
  if (view.phase === 'closed') {
    if (!pendingPerks(town)) {
      view.shown = odin.level;
      return;
    }
    if (!mayPresent(app)) return;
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
    view.cards = offer.cards;
  }
  const look = layout(app, width, height, view.cards.length),
    screen = new Rect(0, 0, width, height);
  if (view.phase === 'in') view.rects = look.cards;
  const tin = view.phase === 'in' ? phaseTime(app, view) : 1e9,
    dim = view.phase === 'in' ? (view.burst ? easeOut(tin / rules.dim) : 1) : view.more ? 1 : 1 - easeInOut(k);
  const rise = view.phase === 'in' && view.burst ? easeOut((tin - rules.panel) / rules.panelTime) : 1;
  windowBackdrop(c, new Rect(0, 0, width, height), look.panel, 'perk-cards', 'perk-cards/card-0', () => {}, dim * rules.shade);
  if (view.burst && view.phase === 'in') levelBurst(app, tin);
  // His level on the chip reads over the dim (under the panel where they meet), and ticks up a moment after the level is gained.
  const popAt = view.burst && view.phase === 'in' ? tin - rules.tick : -1,
    pop = popAt >= 0 && popAt < rules.pop ? Math.sin((Math.PI * popAt) / rules.pop) : 0;
  c.layer(screen, () => void odinLevelCell(app, chipLevel(app, odin.level), pop), Math.round(255 * dim));
  // The panel and its words rise over the moment once it has been seen.
  c.layer(screen, () => {
    board(c, look.panel, { header: 64 });
    const waiting = pendingPerks(town),
      tt = app.theme;
    c.text(new Rect(look.panel.x + 16, look.panel.y + 10, look.panel.w - 32, 26), `Odin reached level ${odin.level}`, tt.accent, 18, true);
    if (view.phase === 'in')
      c.text(
        new Rect(look.panel.x + 16, look.panel.y + 38, look.panel.w - 32, 18),
        waiting > 1 ? `Choose one. ${waiting} choices wait.` : 'Choose one. You may swap one card once.',
        tt.muted,
        11,
      );
  }, Math.round(255 * Math.min(dim, rise)));
  if (view.phase === 'in') {
    const dealAt = view.burst ? rules.deal : 0.05,
      swappable = canSwap(town);
    view.cards.forEach((row, i) => {
      let u = (tin - dealAt - i * rules.dealGap) / rules.dealTime;
      if (view.swap?.card === i) u = Math.min(u, phaseTime(app, { ...view, at: view.swap.at }) / rules.dealTime);
      dealtCard(app, screen, row, i, look.cards[i], look, clamp01(u), swappable, offer!.swapped === i);
    });
    if (tin < rules.deal + rules.dealGap * 3 + rules.dealTime + rules.burst || view.swap) c.requestAnimationFrame();
    return;
  }
  // Chosen: the card lifts toward what it changes, the others fall away.
  const chosen = view.chosen!;
  view.cards.forEach((row, i) => {
    const cr = view.rects[i];
    if (!cr) return;
    const faceH = cr.h - (look.narrow ? look.bh + 8 : look.bh + 12),
      face = new Rect(cr.x, cr.y, cr.w, faceH);
    if (i !== chosen.card) {
      const fall = k * k;
      c.layer(screen, () => cardFace(app, row, new Rect(face.x, face.y + fall * 140, face.w, face.h), look.narrow, 0, false), Math.round(255 * (1 - k)));
      return;
    }
    const raised = new Rect(face.x, face.y - 10, face.w, face.h);
    if (k < 0.25) {
      cardFace(app, row, lerpRect(face, raised, easeOut(k / 0.25)), look.narrow, 0, true);
      return;
    }
    const to = chosen.to ?? new Rect(face.x + face.w / 2 - 20, face.y - 80, 40, 40),
      m = easeInOut((k - 0.25) / 0.75),
      token = lerpRect(raised, to, m);
    c.layer(screen, () => {
      tag(c, token, { cut: 5 });
      hudGlyph(c, perkGlyph(row), token.x + token.w / 2, token.y + token.h / 2, app.theme.inkAccent, Math.max(0.6, 1.6 - m));
    }, Math.round(255 * (m < 0.8 ? 1 : 1 - (m - 0.8) / 0.2)));
  });
  c.requestAnimationFrame();
}
/** The chosen kind's tile is ringed in gilt for a moment after the choice. */
function litTileRing(app: GameHudApp | GameCommandApp, id: UnitType, r: Rect): void {
  const lit = views.get(app)?.lit,
    now = app.context.time();
  if (!lit || lit.type !== id || now >= lit.until) return;
  const left = (lit.until - now) / levelMomentRules.lit,
    pulse = 0.5 + 0.5 * Math.cos((1 - left) * Math.PI * 5);
  const ink = tone(palette.gilt.lit, Math.round(255 * Math.min(1, left * 2) * (0.45 + 0.55 * pulse))),
    ring = r.w / 2 + 3;
  app.context.paint(JSON.stringify(['kind-ring', r, ink]), () =>
    new app.context.tvg.Shape()
      .appendCircle(r.x + r.w / 2, r.y + r.h / 2, ring, ring)
      .fill(0, 0, 0, 0)
      .stroke({ width: 2.5, color: [ink.r, ink.g, ink.b, ink.a] }),
  );
  app.context.requestAnimationFrame();
}

// ------------------------------------------------------------------ the mana bar

export const manaBarRules = {
  /** Seconds the bar stands after a change, and the fade after that. */
  stands: 3,
  fades: 0.8,
};
const tone = (rgb: readonly number[], a = 255) => ({ r: rgb[0], g: rgb[1], b: rgb[2], a });
/**
 * Beside Odin, on the side away from the Act tag: a short upright bar of what is left of his mana, the part just spent
 * (or just gained) in its pale tone, for a few seconds after every change.
 */
export function manaBar(app: GameCommandApp, town: Town): void {
  const change = lastManaChange(town),
    odin = odinOf(town);
  if (!change || !odin) return;
  const age = town.time - change.at;
  if (age < 0 || age > manaBarRules.stands + manaBarRules.fades) return;
  const fade = age <= manaBarRules.stands ? 1 : 1 - (age - manaBarRules.stands) / manaBarRules.fades,
    alpha = Math.round(255 * Math.max(0, Math.min(1, fade))),
    most = manaMost(town),
    now = odinMana(town),
    at = app.toScreen(shownPosition(town, odin)),
    // Odin stands 34 world units tall: the bar is most of his height, a little off his left side.
    zoom = app.camera.zoom,
    scale = Math.max(0.8, Math.min(1.8, zoom / 1.4)),
    h = Math.round(Math.max(24, Math.min(64, 26 * zoom))),
    bw = Math.round(6 * Math.min(1.4, scale)),
    x = Math.round(at.x - Math.max(12, 9 * zoom) - bw),
    y = Math.round(at.y - h - 2),
    c = app.context,
    inner = new Rect(x + 1.5, y + 1.5, bw - 3, h - 3),
    left = Math.round((inner.h * Math.min(most, now)) / most),
    moved = Math.round((inner.h * Math.abs(change.before - change.after)) / most),
    crystal = palette.crystal,
    well = palette.hudWell;
  c.rect(new Rect(x, y, bw, h), tone(well.shade, alpha), 2);
  c.rect(new Rect(x + 1, y + 1, bw - 2, h - 2), tone(well.lit, alpha), 1.5);
  if (left > 0) c.rect(new Rect(inner.x, inner.y + inner.h - left, inner.w, left), tone(crystal.shade, alpha), 1);
  // What was just spent stands above what is left; what was just gained is the top of what is left.
  if (moved > 0) {
    const spent = change.after < change.before,
      top = spent ? inner.y + inner.h - left - moved : inner.y + inner.h - left;
    c.rect(new Rect(inner.x, Math.max(inner.y, top), inner.w, Math.min(moved, inner.h)), tone(spent ? palette.rime.lit : crystal.lit, alpha), 1);
  }
  hudGlyph(c, 'mana', x + bw / 2, y - 7 * scale, tone(crystal.lit, alpha), 0.32 * scale);
}
