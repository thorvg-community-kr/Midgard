// The ending, played in the live world when the last boss falls. The user wrote on 2026-12-01, "when the last one is
// beaten an animation plays ... With the theme 'Midgard, the Shift to humans': 'it became the age of humans' ... the
// red shore changes into a blue shore (and the figures of Odin and the units)", and then, of the saga form first
// tried, "The last part: not the saga way; just another kind of presentation would be better". So it is told by the
// game itself, where the boss fell: the world's clock slows, the horde left on the field crumbles to remains that are
// drawn into Odin, the sea turns from the giant's blood to blue from the shore out and the sky clears, the browned land
// comes to life band by band, the view draws back toward the bay and the World Tree while every tree child walks down
// to the shore and stands in a row beside Odin, and plain words come: "The age of humans has begun", then the run's sheet.
// Everything is timed on the interface clock; Esc or a press goes straight to the sheet, and reduced motion cuts to it.
import { Align, EventType, Rect, tag } from '../../../../packages/native-ui/src';
import { Moment } from '../../../../packages/native-audio/src/music-director';
import { Weather } from '../../../../packages/engine/src/climate';
import { distance, point, project, type Point } from '../../../../packages/engine/src/geometry';
import { odinOf } from '../../../../packages/engine/src/odin-identity';
import { setShare } from '../../../../packages/engine/src/odin-band';
import { playArea } from '../../../../packages/engine/src/play-area';
import { isTreeBorn } from '../../../../packages/engine/src/sprout-rules';
import { makeSprout, treeSpecies } from '../../../../packages/engine/src/sprouts';
import { sendRanks } from '../../../../packages/engine/src/town-monsters';
import { MonsterRank } from '../../../../packages/engine/src/combat-events';
import { TownState } from '../../../../packages/engine/src/town-state';
import type { UnitType } from '../../../../packages/engine/src/unit-types';
import { worldTreeFoot } from '../../../../packages/engine/src/world-tree-bough';
import { keepRun, type RunBeaten } from './best-run';
import type { GameAppState } from './game-app-state';
import { widestZoom } from './game-app-state';
import { felled, heldSeconds, shownRounds } from './run-tally';
import { runEndSheet, runLines } from './saga-banner';

/** The ending's moments, in seconds of the frame clock from the boss's fall: about seventeen in all. */
export const endingRules = {
  /** The world's clock runs at `slow` of its pace, back to whole by `slowUntil`. */
  slow: 0.25,
  slowUntil: 2.2,
  /** The horde left on the field crumbles between these, the nearest to Odin first. */
  crumble: [0.3, 2.4],
  /** The view draws back and leans toward the bay. */
  camera: [1.2, 8],
  /** Odin and the tree children are sent to the shore, and sent again each `resend` until they stand there. */
  gather: 0.6,
  resend: 1,
  /** The sky clears and the night lifts. */
  clear: [2.4, 8],
  /** The sea turns blue from the shore out, in this many flat steps. */
  sea: [3, 9],
  seaSteps: 10,
  /** The browned land comes to life in flat steps, and the land beyond's dim steps lift one by one. */
  land: [6, 11],
  landSteps: 3,
  beyond: [7, 12],
  /** The words, and the sheet after them. */
  words: [11, 12.4],
  sheet: 14.6,
  /** Spacing of the row on the shore, in tiles, and how many stand in a rank. */
  spacing: 0.75,
  rank: 20,
  /** Tree children on the shore staged for review. */
  staged: 40,
};
/** Where the ending is: its start on the interface clock (-1 until its first frame) and what has been done. */
export interface Ending {
  startedAt: number;
  /** Seconds into it; set to the end at once by a skip. */
  at: number;
  skipped: boolean;
  /** Seconds the run held when the boss fell: the world goes on under the ending, the run's time does not. */
  held: number;
  /** What the run beat of the best kept in this browser. */
  beaten: RunBeaten;
  /** Seconds a skip jumped ahead by, and whether the walkers have been set at the shore for it. */
  shift: number;
  teleported: boolean;
  from: { x: number; y: number; zoom: number } | null;
  /** Each walker's place on the shore, by id. */
  places: Map<number, Point>;
  sentAt: number;
  crumbleCount: number;
  sounded: boolean;
}
type EndingApp = GameAppState & { playMoment(moment: Moment, seconds: number): void };
const ease = (v: number): number => {
  const t = Math.max(0, Math.min(1, v));
  return t * t * (3 - 2 * t);
};
const span = (t: number, [from, to]: readonly number[]): number => Math.max(0, Math.min(1, (t - from) / (to - from)));
/** A share taken in `count` flat steps. */
const stepped = (share: number, count: number): number => Math.floor(share * count + 1e-6) / count;

/**
 * Starts the ending from the game: called when the final boss falls. The war is over at once (no group sets out), the
 * run is kept as the best where it is, and the ending plays from the next frame.
 */
export function playEpilogue(app: GameAppState, held = heldSeconds(app.town)): void {
  if (app.ending) return;
  app.town.peace = true;
  // The day reached with the rounds on (`raid-rounds.ts`), as the tally shows it; the review launch may give one.
  // `held` is the time held when the boss fell (the campaign's few seconds of settling after it do not count).
  const round = (app.endingRound ??= shownRounds(app.town)?.round ?? 0),
    beaten = keepRun(held, felled(app.town), round);
  app.ending = { beaten, held, startedAt: -1, at: 0, skipped: false, shift: -1, teleported: false, from: null, places: new Map(), sentAt: -1, crumbleCount: 0, sounded: false };
}
/** The pace of the world's clock under the ending: slowed for a moment as the boss falls. */
export function endingPace(app: GameAppState): number {
  const ending = app.ending;
  if (!ending || ending.skipped) return 1;
  return endingRules.slow + (1 - endingRules.slow) * ease(ending.at / endingRules.slowUntil);
}
/** Goes straight to the sheet: everything the ending does, done. */
export function skipEnding(app: GameAppState): void {
  const ending = app.ending;
  if (!ending || ending.at >= endingRules.sheet) return;
  ending.skipped = true;
}
/** Where the row stands: along the shore nearest the World Tree, Odin in its middle, ranks stepping inland. */
function shoreRow(app: GameAppState, count: number): { odin: Point; places: Point[]; sea: Point } {
  const map = app.town.world,
    odin = odinOf(app.town)!,
    shore = playArea(map).shore ?? odin.position,
    foot = worldTreeFoot(map) ?? point(shore.x + 1, shore.y + 1),
    reach = Math.max(1e-6, distance(foot, shore)),
    u = point((foot.x - shore.x) / reach, (foot.y - shore.y) / reach),
    along = point(-u.y, u.x),
    middle = point(shore.x - u.x * 0.8, shore.y - u.y * 0.8),
    places: Point[] = [];
  for (let i = 0; i < count; i++) {
    const rank = Math.floor(i / endingRules.rank),
      k = i % endingRules.rank,
      side = k % 2 ? 1 : -1,
      out = (Math.floor(k / 2) + 1) * endingRules.spacing,
      inland = rank * endingRules.spacing * 1.1 + (rank % 2) * 0.1;
    places.push(point(middle.x + along.x * side * out - u.x * inland, middle.y + along.y * side * out - u.y * inland));
  }
  return { odin: middle, places, sea: foot };
}
/** Sends whoever is not yet at the shore there, and holds whoever is. */
function gather(app: GameAppState, ending: Ending, at: number, teleport: boolean): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  if (!ending.places.size) {
    // Nobody follows any more: each walks down alone.
    setShare(town, 0);
    const walkers = town.folk.filter((p) => isTreeBorn(p) && p.health > 0 && p.downedAt < 0);
    walkers.sort((a, b) => distance(a.position, odin.position) - distance(b.position, odin.position));
    const row = shoreRow(app, walkers.length),
      // A place of the row that fell in the water (a beach that bends) is taken on the nearest ground.
      ground = (at: Point) => (town.grid.walkable(at) ? at : town.grid.nearestWalkable(at));
    ending.places.set(odin.id, ground(row.odin));
    walkers.forEach((p, i) => ending.places.set(p.id, ground(row.places[i])));
  }
  if (!teleport && at - ending.sentAt < endingRules.resend) return;
  ending.sentAt = at;
  for (const [id, place] of ending.places) {
    const p = town.person(id);
    if (!p || p.health <= 0) continue;
    const spot = town.grid.nearestWalkable(place);
    if (teleport) {
      p.position = point(spot.x, spot.y);
      p.path = [];
    }
    if (distance(p.position, spot) <= 0.6) {
      if (!p.holding) town.orderHold([p.id]);
    } else if (!p.ordered || !p.moving() || p.holding) town.orderMove([p.id], spot);
  }
}
/** The horde left on the field crumbles: the nearest to Odin first, the rest within the moment. */
function crumble(app: GameAppState, ending: Ending, share: number): void {
  const town = app.town,
    odin = odinOf(town),
    // The horde only: the giants in their halls and the beasts of the land beyond stand as they are.
    live = town.beasts.filter((m) => m.raider && m.health > 0);
  if (!live.length) return;
  if (odin) live.sort((a, b) => distance(a.position, odin.position) - distance(b.position, odin.position));
  if (!ending.crumbleCount) ending.crumbleCount = live.length;
  const due = Math.ceil(ending.crumbleCount * share) - (ending.crumbleCount - live.length);
  for (const beast of live.slice(0, Math.max(0, due))) beast.health = 0;
}
/** One frame of the ending, after Odin's own frame: it takes the view, the world's tones and the walkers. */
export function endingFrame(app: EndingApp, now: number): void {
  const ending = app.ending;
  if (!ending) return;
  if (ending.startedAt < 0) {
    ending.startedAt = now;
    ending.from = { x: app.camera.x, y: app.camera.y, zoom: app.camera.zoom };
    if (app.theme.reducedMotion) ending.skipped = true;
  }
  const elapsed = now - ending.startedAt,
    done = ending.skipped,
    town = app.town;
  if (done && ending.shift < 0) ending.shift = Math.max(0, endingRules.sheet - elapsed);
  const at = (ending.at = elapsed + Math.max(0, ending.shift));
  crumble(app, ending, done ? 1 : span(at, endingRules.crumble));
  if (at >= endingRules.gather || done) {
    gather(app, ending, at, done && !ending.teleported);
    ending.teleported ||= done;
  }
  if (!ending.sounded && (at >= endingRules.clear[0] || done)) {
    ending.sounded = true;
    town.weather().force(Weather.Clear, 0);
    app.playMoment(Moment.Dawn, now);
  }
  // The night lifts: the sky clears whatever hour the boss fell at.
  const clear = done ? 1 : ease(span(at, endingRules.clear)),
    // The sky's own night is worked out again each tick; the ending eases it away for the drawing.
    climate = town.climate() as { night: number };
  climate.night *= 1 - clear;
  app.renderer.ending = {
    sea: done ? 1 : stepped(span(at, endingRules.sea), endingRules.seaSteps),
    land: done ? 1 : stepped(span(at, endingRules.land), endingRules.landSteps),
    beyond: done ? 4 : Math.floor(span(at, endingRules.beyond) * 4 + 1e-6),
  };
  view(app, ending, done ? 1 : ease(span(at, endingRules.camera)));
  app.renderer.invalidatePresentation();
}
/** The view draws back to its widest and leans toward the bay, the row in its lower part. */
function view(app: GameAppState, ending: Ending, share: number): void {
  const odin = odinOf(app.town),
    place = (odin && ending.places.get(odin.id)) ?? odin?.position;
  if (!place || !ending.from) return;
  const row = project(place.x, place.y),
    foot = worldTreeFoot(app.town.world),
    sea = foot ? project(foot.x, foot.y) : row,
    zoom = widestZoom(app),
    wide = app.viewWidth > app.viewHeight,
    short = wide && app.viewHeight < 500,
    // The row in the lower part of the view; on a short wide screen at its left, clear of the sheet at its right.
    x = row.x + (sea.x - row.x) * (short ? 0 : wide ? 0.3 : 0.08) + (short ? (app.viewWidth * 0.2) / zoom : 0),
    y = row.y - (app.viewHeight * 0.26) / zoom - 32,
    from = ending.from,
    k = Math.max(1e-6, share);
  app.camera.x = from.x + (x - from.x) * k;
  app.camera.y = from.y + (y - from.y) * k;
  app.camera.zoom = from.zoom * Math.pow(zoom / from.zoom, k);
  app.zoomGoal = -1;
}
/** The interface of the ending: nothing of the game's own, the words, then the run's sheet. */
export function endingHud(app: GameAppState, width: number, height: number): void {
  const ending = app.ending;
  if (!ending) return;
  const c = app.context,
    at = ending.at,
    screen = new Rect(0, 0, width, height);
  if (at < endingRules.sheet) {
    // Esc or a press anywhere goes straight to the sheet.
    c.modal('ending', () => skipEnding(app));
    c.control('ending/skip', screen, (e) => { if (e.type === EventType.Activate) skipEnding(app); }, true, false);
    const shown = ease(span(at, endingRules.words));
    if (shown > 0) {
      // On a strip of the interface's paper, as its notices are, so it reads over sea, sky or branch.
      const size = Math.min(26, Math.max(17, width / 22)),
        w = Math.min(width - 32, c.textWidth('The age of humans has begun', size, true) + 56),
        strip = new Rect(Math.round((width - w) / 2), Math.round(height * 0.14), Math.round(w), Math.round(size * 2.1));
      c.layer(screen, () => {
        tag(c, strip, { cut: 6, lip: 3 });
        c.text(strip, 'The age of humans has begun', app.theme.ink, size, true, Align.Center);
      }, Math.round(255 * shown));
    }
    c.requestAnimationFrame();
    return;
  }
  // The same lines as the run's own sheet: the day with the rounds on, the time held, the enemies felled, the best.
  const lines = runLines(ending.held, felled(app.town), app.endingRound ?? 0, ending.beaten);
  runEndSheet(c, width, height, app.touchMode, app.theme.reducedMotion ? 1e9 : at - endingRules.sheet + 0.6,
    'The age of humans has begun', app.theme.accent, lines, () => { app.runRequest = 'again'; }, () => { app.runRequest = 'title'; },
    width > height && height < 500);
}

/**
 * The ending on its own, for review (`?epilogue=held,felled,round[,children]`): a settled shore round a fresh game's Odin, a crowd
 * of tree children, a group of the horde on the field and a stand-in for the last boss that falls at once.
 */
export function stageEpilogue(app: GameAppState, tally: string): void {
  const town = app.town,
    odin = odinOf(town);
  if (!odin) return;
  const [held, slain, round, crowd] = tally.split(',').map(Number);
  if (Number.isFinite(held)) town.time = TownState.startingTime + Math.max(0, held);
  if (Number.isFinite(slain)) town.chronicle.monstersSlain = Math.max(0, Math.round(slain));
  if (Number.isFinite(round)) app.endingRound = round;
  town.weather().force(Weather.Rain, 0.6);
  const map = town.world,
    kinds: UnitType[] = ['worker', 'warrior', 'archer', 'worker', 'mage', 'breaker'];
  for (let i = 0, count = Number.isFinite(crowd) ? Math.min(160, crowd) : endingRules.staged; i < count; i++) {
    const turn = i * 2.399,
      reach = 1.5 + Math.sqrt(i) * 0.7,
      at = town.grid.nearestWalkable(point(odin.position.x + Math.cos(turn) * reach, odin.position.y + Math.sin(turn) * reach));
    makeSprout(town, treeSpecies(map, Math.floor(at.x), Math.floor(at.y), i), at, kinds[i % kinds.length]);
  }
  const ranks = Array.from({ length: 30 }, (_, i) => (i % 7 ? MonsterRank.Swarmer : MonsterRank.Grunt)),
    horde = [...sendRanks(town as never, 0, ranks), ...sendRanks(town as never, 0, [MonsterRank.Guardian])];
  horde.forEach((beast, i) => {
    const boss = i === horde.length - 1,
      turn = i * 1.7,
      reach = boss ? 3 : 6 + (i % 5);
    beast.position = town.grid.nearestWalkable(point(odin.position.x + Math.cos(turn) * reach, odin.position.y + Math.sin(turn) * reach));
    beast.path = [];
    beast.bornAt = -1;
    if (boss) beast.health = 0;
  });
  playEpilogue(app);
}
