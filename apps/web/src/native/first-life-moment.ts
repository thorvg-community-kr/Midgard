// The first tree given life is a moment of its own (the user, 2026-12-04: "on the tree a 'Tap' arrow; the more you
// tap-tap, the more it zooms in, with emphasis + screen shake. And when the first unit comes out: a presentation → zoom
// in + an explanation window pops up (Worker)"). Only the first giving of a game, before any tree child stands: each
// press draws the view a step nearer the tree and kicks it a little, the tree sheds a few leaves; when the children
// stand the view punches in, gilt leaves rise, and after a beat a paper card beside the newborn says what it is and does.
// A press on it, a walk, the next giving or five seconds put it away and the view eases back to the zoom it had. Kept
// once in `town.told`, so a load never plays it again; it never pauses the game or holds Odin. With reduced motion
// nothing zooms, shakes or bursts: the card simply appears. While the life hint stands a gilt ring breathes on the
// ground at the foot of the tree a press would give life (`first-hints.ts` points at it from above).
// The first merge of a game is played the same way (the user, 2026-12-04: "When the first merge event happens, do the
// same as the first unit creation ... And from then on, no."): the view goes to the one that stood up and punches in, it
// stands while a card beside it says what merging is, and the view eases back; kept once in `town.told`. It waits for
// the first giving's moment to be over and does not run its clock while a level's cards stand. Later merges never move
// the view.
import { Align, EventType, Rect, tag } from '../../../../packages/native-ui/src';
import { SceneNode, ShapeNode } from '../../../../packages/native-renderer/src/paint';
import { appendTaperArc, tone } from '../../../../packages/native-renderer/src/combat-paint';
import { burstAt } from '../../../../packages/native-renderer/src/particles/particle-emitters';
import { localeRevision, translate } from '../../../../packages/localization/src/index';
import { project, type Point } from '../../../../packages/engine/src/geometry';
import { clamp } from '../../../../packages/engine/src/numeric';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { isSprout } from '../../../../packages/engine/src/sprouts';
import { sproutRules } from '../../../../packages/engine/src/sprout-rules';
import { holdNewborns, holdOne, releaseNewborns } from '../../../../packages/engine/src/newborn-pose';
import { unitType, unitTypeOf, type UnitType } from '../../../../packages/engine/src/unit-types';
import { rankWord, recentMerges } from '../../../../packages/engine/src/sprout-merge';
import { workerVarietyNames, workerVarietyOf } from '../../../../packages/engine/src/kind-varieties';
import type { Person } from '../../../../packages/engine/src/person';
import type { Town } from '../../../../packages/engine/src/town';
import { GameAppState } from './game-app-state';
import type { GameCommandApp } from './game-commands';
import { nearestLifeTree } from './placement-mode';
import { shownPosition } from './presented-motion';
import { topBand } from './game-windows';
import { drawerTop } from './odin-drawer';
import { wrapText } from './game-progress-hud';
import { perkCardsOpen } from './odin-perk-hud';

/** Kept in `town.told` once the first children have stood. */
export const firstLifeTold = 'hint:first-life';
/** Kept in `town.told` once the first merge's moment has begun. */
export const firstMergeTold = 'hint:first-merge';
export const firstLifeRules = {
  /** The zoom the presses reach by the last one, and the punch as the children stand, as shares of the zoom at the first. */
  reach: 1.45,
  punch: 1.6,
  /** Seconds on the newborn before its card, the card's longest stay, the least before a walk puts it away, and the ease back. */
  hold: 0.8,
  card: 5,
  least: 1,
  back: 0.9,
  /** A giving let go before its end: the view eases back after this many seconds without a press. */
  lapse: 1.4,
  /** The kick of a press, from the first to the last, and of the children standing, in screen pixels; and how long each lasts. */
  kick: [1.2, 3.4] as const,
  punchKick: 6,
  kickSeconds: 0.22,
  punchSeconds: 0.42,
  /** The view leans this share of the way from Odin toward the tree; the newborn it centres. */
  lean: 0.45,
  /** The newborn's middle over its feet, in world pixels. */
  childMiddle: 8,
  /** Seconds of the town's clock the newborn stands for its moment at most, should the card never close. */
  stand: 8,
  /** The ring at the tree's foot: its radii in world pixels and its breath. */
  ring: { rx: 22, ry: 11, beat: 1.1, swell: 0.14 },
};
interface Moment {
  /** Seconds of the frame clock since it began. */
  now: number;
  base: number;
  presses: number;
  pressedAt: number;
  tree: Point;
  cell: number;
  kickAt: number;
  kick: number;
  kickSeconds: number;
  born: { id: number; at: number } | null;
  /** When the card was put away (seconds of `now`), -1 while it stands. */
  away: number;
  /** The zoom this moment last asked for; another means the player took the zoom. */
  asked: number;
  free: boolean;
  /** Fully over: the view is back. */
  over: boolean;
  /** Since the moment last saw a giving end without children. */
  lapsedAt: number;
  /** The framing at which the player's first steered step interrupted the giving's camera. */
  walked?: { at: number; zoom: number };
  /** Once Odin walks or the giving lapses, the lean held as an offset from him (world px) and when it began to ease out. */
  frozen?: { x: number; y: number; at: number };
  /** The first merge's: what stood up. */
  merged?: { kind: UnitType; tier: number };
}
const moments = new WeakMap<Town, Moment>();
const mergeMoments = new WeakMap<Town, Moment>();
const live = (town: Town): Moment[] => [moments.get(town), mergeMoments.get(town)].filter((m): m is Moment => !!m && !m.over);
const presses = (town: Town): number => {
  const g = town.giving;
  return g ? (g.since < 0 ? g.pending : Math.round(g.done * sproutRules.giveSteps)) : 0;
};
const ease = (v: number): number => {
  const t = clamp(v, 0, 1);
  return t * t * (3 - 2 * t);
};
/** The newest tree child standing. */
function newest(town: Town): Person | null {
  let best: Person | null = null;
  for (const p of town.folk) if (isSprout(p) && p.health > 0 && (!best || p.id > best.id)) best = p;
  return best;
}
function treeFoot(town: Town, cell: number): Point {
  const w = town.world.width();
  return nearestLifeTree(town)?.at ?? { x: (cell % w) + 0.5, y: Math.trunc(cell / w) + 0.5 };
}
/** Once a frame, before the zoom eases and the view follows: the moment's zoom, kicks and bursts. */
export function firstLifeFrame(app: GameCommandApp, elapsed: number): void {
  lifeFrame(app, elapsed);
  firstMergeFrame(app, elapsed);
}
function lifeFrame(app: GameCommandApp, elapsed: number): void {
  const town = app.town;
  groundRing(app);
  let m = moments.get(town);
  if (!m) {
    if (!town.giving || town.told.includes(firstLifeTold) || town.folk.some((p) => isSprout(p) && p.health > 0)) return;
    m = {
      now: 0, base: app.zoomGoal > 0 ? app.zoomGoal : app.camera.zoom, presses: 0, pressedAt: 0, cell: town.giving.cell,
      tree: treeFoot(town, town.giving.cell), kickAt: -9, kick: 0, kickSeconds: 0, born: null, away: -1, asked: -1, free: false,
      over: false, lapsedAt: -1,
    };
    moments.set(town, m);
  }
  if (m.over) return;
  if (town.odinDirection && !m.walked) {
    // The kick is normally applied only for drawing. Start the follow at the position the player last saw.
    if (!app.theme.reducedMotion) {
      const last = kickOf(m, app.camera.zoom);
      app.camera.x += last.x;
      app.camera.y += last.y;
    }
    m.walked = { at: m.now, zoom: app.camera.zoom };
    m.frozen = undefined;
  } else if (!town.odinDirection && m.walked && !m.born && town.giving && m.lapsedAt >= 0) {
    // A fresh attempt at the first giving can play its own presses.
    m.walked = undefined;
    m.frozen = undefined;
    m.kick = 0;
    m.presses = 0;
  }
  m.now += Math.max(0, elapsed);
  const r = firstLifeRules, still = app.theme.reducedMotion;
  if (!m.born) {
    const n = presses(town);
    if (town.giving) {
      // The children it makes stand for the moment from their first tick (`newborn-pose.ts`).
      holdNewborns(town, r.stand);
      m.lapsedAt = -1;
      if (town.giving.cell !== m.cell) {
        m.cell = town.giving.cell;
        m.tree = treeFoot(town, m.cell);
      }
    }
    if (n > m.presses) {
      m.presses = n;
      m.pressedAt = m.now;
      const share = (n - 1) / Math.max(1, sproutRules.giveSteps - 1);
      kick(m, r.kick[0] + (r.kick[1] - r.kick[0]) * share, r.kickSeconds);
      if (!still)
        burstAt(app.renderer as never, town, 'shed-leaf', {
          foot: m.tree, lift: 40, seed: 7919 * (m.cell + 1) + n,
          change: { count: 2 + Math.round(share * 3), speed: [20, 46], spread: 1.6, direction: -Math.PI / 2 },
        });
    }
    const child = newest(town);
    if (child) {
      m.born = { id: child.id, at: m.now };
      holdNewborns(town, r.stand);
      if (!town.told.includes(firstLifeTold)) town.told.push(firstLifeTold);
      kick(m, r.punchKick, r.punchSeconds);
    } else if (!town.giving) {
      // Let go before the end: the view eases back, and the moment waits for the next first giving.
      if (m.lapsedAt < 0) m.lapsedAt = m.now;
      if (m.now - m.lapsedAt > r.lapse || !m.presses) {
        m.presses = 0;
        if (m.now - m.lapsedAt > r.lapse + r.back) {
          releaseNewborns(town);
          moments.delete(town);
          return;
        }
      }
    }
  } else if (m.away < 0) {
    const shownFor = m.now - m.born.at - r.hold;
    if (shownFor > r.card || (shownFor > r.least && (town.odinDirection || town.giving)) || !town.person(m.born.id)) m.away = m.now;
  }
  // The card put away: the newborn goes about its work.
  if (m.away >= 0) releaseNewborns(town);
  steerZoom(app, m);
  if (m.away >= 0 && m.now - m.away > r.back) m.over = true;
}
/** The first merge: armed as the first one with three drawn in completes, while nothing else of the kind plays. */
function firstMergeFrame(app: GameCommandApp, elapsed: number): void {
  const town = app.town,
    r = firstLifeRules,
    cards = perkCardsOpen(app);
  let m = mergeMoments.get(town);
  if (!m) {
    if (town.told.includes(firstMergeTold) || cards || moments.get(town)?.over === false) return;
    const merge = [...recentMerges(town)].reverse().find((x) => x.kind && x.absorbed.length > 0 && town.time - x.at < 1),
      keeper = merge && town.person(merge.keeper);
    if (!merge?.kind || !keeper || keeper.health <= 0) return;
    town.told.push(firstMergeTold);
    holdOne(town, keeper.id, r.stand);
    m = {
      now: 0, base: app.zoomGoal > 0 ? app.zoomGoal : app.camera.zoom, presses: 0, pressedAt: 0, cell: -1, tree: keeper.position,
      kickAt: -9, kick: 0, kickSeconds: 0, born: { id: keeper.id, at: 0 }, away: -1, asked: -1, free: false, over: false,
      lapsedAt: -1, merged: { kind: merge.kind, tier: merge.tier },
    };
    kick(m, r.punchKick, r.punchSeconds);
    mergeMoments.set(town, m);
  }
  if (m.over) return;
  // Under a level's cards the moment waits, its card and its view kept.
  if (!cards) m.now += Math.max(0, elapsed);
  if (m.away < 0) {
    const shownFor = m.now - m.born!.at - r.hold;
    if (shownFor > r.card || (shownFor > r.least && (town.odinDirection || town.giving)) || !town.person(m.born!.id)) m.away = m.now;
  }
  if (m.away >= 0) releaseNewborns(town);
  steerZoom(app, m);
  if (m.away >= 0 && m.now - m.away > r.back) m.over = true;
}
function kick(m: Moment, pixels: number, seconds: number): void {
  m.kickAt = m.now;
  m.kick = pixels;
  m.kickSeconds = seconds;
}
/** The zoom the moment wants now, as a share of where it began. */
function zoomShare(m: Moment): number {
  const r = firstLifeRules;
  if (m.walked) return 1 + (m.walked.zoom / m.base - 1) * (1 - ease((m.now - m.walked.at) / r.back));
  if (m.born) {
    if (m.away >= 0) return 1 + (r.punch - 1) * (1 - ease((m.now - m.away) / r.back));
    return r.punch;
  }
  const pressed = 1 + ((r.reach - 1) * m.presses) / sproutRules.giveSteps;
  if (m.lapsedAt >= 0 && m.now - m.lapsedAt > r.lapse) return 1 + (pressed - 1) * (1 - ease((m.now - m.lapsedAt - r.lapse) / r.back));
  return pressed;
}
function steerZoom(app: GameCommandApp, m: Moment): void {
  if (m.free || app.theme.reducedMotion) return;
  // The player wheeled or pinched meanwhile: the zoom is theirs.
  if (m.asked > 0 && app.zoomGoal > 0 && Math.abs(app.zoomGoal - m.asked) > 1e-3) {
    m.free = true;
    return;
  }
  const goal = clamp(m.base * zoomShare(m), m.base, GameAppState.maxZoom);
  if (Math.abs(goal - app.camera.zoom) < 1e-3 && app.zoomGoal <= 0) return;
  app.zoomGoal = goal;
  app.zoomAnchor = null;
  m.asked = goal;
}
/** The view's kick now, in world pixels to add to the camera for the world's drawing; none with reduced motion. */
export function firstLifeShake(app: Pick<GameAppState, 'town' | 'camera' | 'theme'>): Point {
  if (app.theme.reducedMotion) return { x: 0, y: 0 };
  return live(app.town).reduce((sum, m) => {
    const k = kickOf(m, app.camera.zoom);
    return { x: sum.x + k.x, y: sum.y + k.y };
  }, { x: 0, y: 0 });
}
function kickOf(m: Moment, zoom: number): Point {
  const age = m.now - m.kickAt;
  if (m.walked || age < 0 || age > m.kickSeconds) return { x: 0, y: 0 };
  const k = (m.kick * (1 - age / m.kickSeconds) ** 2) / Math.max(0.5, zoom),
    t = m.kickAt * 7 + age;
  return { x: Math.sin(t * 90) * k, y: Math.cos(t * 71 + 1) * k * 0.7 };
}
/** Where the follow leans: toward the tree while it is given life, then toward the newborn, in world pixels from Odin. */
export function firstLifeLean(app: Pick<GameAppState, 'town' | 'theme'>, shown: Point): Point {
  if (app.theme.reducedMotion) return { x: 0, y: 0 };
  return live(app.town).reduce((sum, m) => {
    const k = leanOf(app.town, m, shown);
    return { x: sum.x + k.x, y: sum.y + k.y };
  }, { x: 0, y: 0 });
}
function leanOf(town: Town, m: Moment, shown: Point): Point {
  const odin = odinOf(town);
  if (!odin) return { x: 0, y: 0 };
  const r = firstLifeRules;
  // He walks (or the giving lapsed): the lean no longer holds a point of the world against him, it is an offset from him
  // that eases out once, so the view moves with him and never surges after him.
  if (!m.frozen && m.walked) {
    // The punch may only be partway to the newborn. Return from the framing already on screen.
    m.frozen = { ...shown, at: m.walked.at };
  } else if (!m.frozen && (town.odinDirection || m.away >= 0 || (m.lapsedAt >= 0 && !m.born && !m.presses))) {
    const held = leanAt(town, m, odin);
    m.frozen = { ...held, at: m.now };
  }
  if (m.frozen) {
    const k = 1 - ease((m.now - m.frozen.at) / r.back);
    return { x: m.frozen.x * k, y: m.frozen.y * k };
  }
  return leanAt(town, m, odin);
}
function leanAt(town: Town, m: Moment, odin: Person): Point {
  const r = firstLifeRules,
    child = m.born ? town.person(m.born.id) : null,
    to = child ? child.position : m.tree,
    k = m.born || m.presses ? ease(m.now / 0.4) : 0,
    a = project(odin.position.x, odin.position.y),
    b = project(to.x, to.y - (child ? 0 : 0.3)),
    // Once it stands the newborn is the middle of the view (the user, 2026-12-04): the follow aims at Odin's middle, 24
    // px over his feet, and the child's middle stands `childMiddle` over its own.
    share = child ? 1 : r.lean,
    dy = child ? 24 - r.childMiddle : 0;
  return { x: (b.x - a.x) * share * k, y: (b.y - a.y + dy) * share * k };
}
/** Whether the first child's or the first merge's card stands or the view is still on it: the hints wait meanwhile. */
export const firstLifeShowing = (town: Town): boolean => live(town).some((m) => !!m.born);
/** What the card says of the first child: its kind, its name and two lines of what it does. */
function cardWords(p: Person, m: Moment): { kind: string; name: string; lines: string[] } {
  if (m.merged)
    return {
      kind: 'Merged', name: `${unitType(m.merged.kind).name} · Rank ${rankWord(m.merged.tier)}`,
      lines: ['Three alike, at peace together, become one.', 'It is stronger and keeps the room of the three.'],
    };
  const variety = workerVarietyOf(p);
  if (variety === 'miner') return { kind: 'Worker', name: workerVarietyNames.miner, lines: ['Breaks rocks for stone by itself.', 'Builds whatever you stake.'] };
  if (variety === 'woodcutter') return { kind: 'Worker', name: workerVarietyNames.woodcutter, lines: ['Fells trees for wood by itself.', 'Builds whatever you stake.'] };
  return { kind: 'Fighter', name: unitType(unitTypeOf(p)).name, lines: ['Fights the horde when day comes.', 'Draw a formation to say where it stands.'] };
}
const wrapped = new Map<string, string[]>();
/** The card beside the newborn, drawn with the HUD. */
export function firstLifeCard(app: GameCommandApp): void {
  if (perkCardsOpen(app)) return;
  for (const m of live(app.town)) if (m.born) momentCard(app, m);
}
function momentCard(app: GameCommandApp, m: Moment): void {
  const town = app.town;
  if (!m.born) return;
  const r = firstLifeRules,
    since = m.now - m.born.at - r.hold,
    child = town.person(m.born.id);
  if (since < 0 || !child) {
    if (child) app.context.requestAnimationFrame();
    return;
  }
  const c = app.context,
    t = app.theme,
    touch = app.touchMode,
    out = m.away >= 0 ? clamp((m.now - m.away) / 0.18, 0, 1) : 0,
    shown = app.theme.reducedMotion ? (out > 0 ? 0 : 1) : Math.min(ease(since / 0.18), 1 - out);
  c.requestAnimationFrame();
  if (shown <= 0) return;
  const words = cardWords(child, m),
    w = Math.min(app.viewWidth - 24, touch ? 260 : 280),
    inner = w - 28,
    key = `${words.name}|${inner}|${localeRevision()}`;
  let rows = wrapped.get(key);
  if (!rows) wrapped.set(key, (rows = wrapText(c, words.lines.map((l) => translate(l)).join(' '), inner, 12, 4)));
  const h = 14 + 16 + 24 + rows.length * 17 + 12,
    at = app.camera.toScreen(project(shownPosition(town, child).x, shownPosition(town, child).y), app.viewWidth, app.viewHeight),
    top = topBand(app),
    floor = Math.min(app.viewHeight, drawerTop(app)) - 8,
    // Beside the newborn at its right and over its head, kept on the screen; where its right has no room (a phone), over
    // its head in the middle, clear of the figure.
    beside = at.x + 26 + w <= app.viewWidth - 8,
    x = beside ? at.x + 26 : clamp(at.x - w / 2, 8, Math.max(8, app.viewWidth - 8 - w)),
    rise = (1 - shown) * 10,
    y = clamp(at.y - (beside ? 40 : 22 * app.camera.zoom + 14) - h, top + 4, Math.max(top + 4, floor - h)) + rise,
    card = new Rect(Math.round(x), Math.round(y), w, h);
  c.layer(card, () => {
    c.control(m.merged ? 'first-merge-card' : 'first-life-card', card, (event) => {
      if (event.type === EventType.Activate && m.away < 0) m.away = m.now;
    }, true, false);
    tag(c, card, { cut: 5, lip: 3 });
    const left = card.x + 14;
    let ty = card.y + 12;
    c.text(new Rect(left, ty, inner, 16), words.kind, t.inkAccent, 10, true);
    ty += 16;
    c.text(new Rect(left, ty, inner, 24), c.elideText(words.name, inner, 15, true), t.ink, 15, true);
    ty += 26;
    for (const row of rows) {
      c.text(new Rect(left, ty, inner, 17), row, t.ink, 12, false, Align.Start);
      ty += 17;
    }
    // What is left of its time, a thin line along its foot.
    const left01 = m.away >= 0 ? 0 : clamp(1 - since / r.card, 0, 1);
    c.rect(new Rect(card.x + 6, card.y + card.h - 5, (card.w - 12) * left01, 2), { ...t.inkAccent, a: 170 }, 0);
  }, Math.round(255 * shown));
}
/** The gilt ring breathing on the ground at the foot of the tree the life hint points at. */
const rings = new WeakMap<SceneNode, ShapeNode>();
function groundRing(app: GameCommandApp): void {
  const renderer = app.renderer,
    layer = 'combatGround' in renderer && renderer.combatGround instanceof SceneNode ? renderer.combatGround : null;
  if (!layer) return;
  let ring = rings.get(layer);
  const town = app.town,
    due = !town.told.includes('hint:give-life') && !town.folk.some((p) => isSprout(p) && p.health > 0),
    tree = due ? nearestLifeTree(town) : null;
  if (!tree) {
    ring?.opacity(0);
    return;
  }
  const r = firstLifeRules.ring;
  if (!ring) {
    ring = new ShapeNode();
    appendTaperArc(ring, r.rx, r.ry, -Math.PI * 0.95, Math.PI * 0.85, 3.4, 0.25, 0.3, 0.5);
    const gilt = tone.ochre;
    ring.fill(gilt[0], gilt[1], gilt[2], 235);
    rings.set(layer, ring);
  }
  if (!layer.children.includes(ring)) layer.add(ring);
  const at = project(tree.at.x, tree.at.y),
    s = app.theme.reducedMotion ? 1 : 1 + r.swell * Math.sin((Math.PI * 2 * app.context.time()) / r.beat);
  ring.transform([s, 0, at.x, 0, s, at.y, 0, 0, 1]).opacity(255);
}
