// The world behind the title: a scene of its own, the starting area re-created with atmosphere (the user: "On the
// title, it is simply a separate scene: the starting area re-created with atmosphere. Enemies do not appear."). The user, 2026-11-29: "The title: don't
// simulate any more; show a still scene. It is still, but things like the campfire's animation keep playing.", then,
// seeing it: "The title: more zoomed out / no units." The scene is set once from the world's seed (two tents
// and a campfire on the founding shore) and the world is never advanced: no raid comes and the run never ends. No
// figure is drawn: Odin stays in the town (it is his game) but the title's renderer draws nobody (`titleShowcase` in
// `world-renderer.ts`). What moves by itself (the fire's flame, smoke and embers, the sea, the clouds, the trees and
// the World Tree's leaves) runs on the frame clock (`standing` in `particle-system.ts`). The user, again: "Effects
// like wind, the season, rain, wind, trees swaying, leaves: those must be there." and "And this must be independent
// of the game's save state." So the weather turns by itself on the title's clock (`titleWeather`: a breeze, gusts, a
// shower, a calm, from the seed), in a fixed early autumn at dusk, and the scene is always the title's own world, never
// a save's. The world is laid as a new game's is (Ymir's brow: the meadow under the range, the lake, the south shore,
// the World Tree's branch off the coast), and the view is composed for the title's layout (`stillView`).
import { Town } from '../../../../packages/engine/src/town';
import { add, Camera, point, project, unproject, type Point } from '../../../../packages/engine/src/geometry';
import type { Person } from '../../../../packages/engine/src/person';
import { Structure } from '../../../../packages/engine/src/building-catalog';
import { Weather } from '../../../../packages/engine/src/climate';
import { daylightHalfSpan, twilightLength } from '../../../../packages/engine/src/day-cycle';
import { hash01 } from '../../../../packages/engine/src/numeric';
import { ensureOdin } from '../../../../packages/engine/src/odin-player';
import { walkingObstacles } from '../../../../packages/engine/src/town-models';
import { rebuildGround } from '../../../../packages/engine/src/play-area';
import type { Preview, PreviewWorld } from './application-contracts';

const f = Math.fround;
export const showcaseRules = {
  /** Tents beside the fire. */
  tents: 2,
  /** Where the campfire is laid, from the shore's starting point, in tiles. */
  fire: point(2.4, 2.2),
  /** The season: early autumn, the trees turning, the time of year the fire at dusk belongs to. */
  year: 0.62,
  /** The hour: this share of the evening twilight has passed. The land still reads in the low warm light while the
   * fire's glow and its light on the ground already show. */
  dusk: 0.55,
  /**
   * How the scene is composed for the title's layout (`title-layout.ts`): where on the screen the camp stands, as
   * shares of its width and height, and the world pixels the view takes in across and down at least (the nearest
   * zoom that shows both, within `zoom`). Wide: the camp left of the middle with the lake at the left edge, the open
   * meadow toward the coast at the right under the wordmark and the entries. Upright: the camp high in the middle, the
   * woods below it and the south shore's beach and sea under the entries. The new land has about three times the trees
   * of the old shore and every tree in view costs the frame, so the view stays near (`studies/title-simple`).
   */
  wide: { at: point(0.34, 0.6), across: 1000, down: 640 },
  upright: { at: point(0.5, 0.44), across: 300, down: 700 },
  /** Held sideways on a short screen: the camp between the wordmark at the left and the entries at the right. */
  low: { at: point(0.5, 0.55), across: 760, down: 400 },
  zoom: [0.8, 1.6] as const,
};
export interface TitlePlay {
  advance(seconds: number): void;
  camera(width: number, height: number, seconds: number, reducedMotion: boolean): Camera;
  /** The one a caption names and a ring marks; the still scene names nobody. */
  subject(): Person | null;
  /** True once a fresh preview should replace this one; a still scene never ends. */
  finished(): boolean;
}
/** Where the scene's eye rests: the middle of the camp (its tents and fire), or the map's founding spot. */
function heart(town: Town): Point {
  const camp = town.buildings().filter((b) => b.kind === Structure.Campfire || b.kind === Structure.Tent);
  if (!camp.length) return town.world.camp();
  return point(camp.reduce((s, b) => s + b.center.x, 0) / camp.length, camp.reduce((s, b) => s + b.center.y, 0) / camp.length);
}
/** The title has two tents and one campfire. Odin is in the town, where the world set him, but not drawn. */
function stageShowcase(town: Town): void {
  const odin = ensureOdin(town);
  if (!odin || town.placed.some((b) => b.kind === Structure.Tent)) return;
  // The title's own composed fire stands in place of a game's given one (`first-fire.ts`).
  town.placed = town.placed.filter((b) => b.kind !== Structure.Campfire);
  const centre = town.world.camp();
  for (let i = 0; i < showcaseRules.tents; ++i) {
    const tent = town.fit(Structure.Tent, add(centre, point(-2.6 + i * 1.6, 2.6)), 0);
    town.place(Structure.Tent, tent.center, tent.angle);
  }
  town.completeConstruction();
  // The fire is laid once the tents stand, as in a game.
  const hearth = town.fit(Structure.Campfire, add(centre, showcaseRules.fire), 0);
  town.place(Structure.Campfire, hearth.center, hearth.angle);
  town.completeConstruction();
  // The ground the buildings now cover, as a tick would read it.
  rebuildGround(town, walkingObstacles(town.placed));
  // A re-creation of the starting area, not the game: nothing of the thought is in it.
  town.beasts.length = 0;
  // The levels the tents and fire gave Odin would stand over him for good, since the title's clock never runs.
  town.events.length = 0;
  ++town.changes;
}
/** The title's weather: spells that follow each other on the ambient clock, from the seed, eased into each other. */
export const titleWeatherRules = {
  /** Seconds a spell lasts, and the seconds over which one turns into the next. */
  spell: 26,
  turn: 8,
  /** Each spell's wind, rain and whether clouds cover the sun. A breeze already sheds leaves (above 0.14). */
  spells: {
    calm: { wind: 0.08, rain: 0, cloudy: 0 },
    breeze: { wind: 0.3, rain: 0, cloudy: 0 },
    gusty: { wind: 0.62, rain: 0, cloudy: 1 },
    shower: { wind: 0.4, rain: 0.55, cloudy: 1 },
  },
  /** The first spells, so the title opens with leaves on the wind and a shower soon after; then from the seed. */
  opening: ['breeze', 'gusty', 'shower', 'calm'] as const,
};
type SpellName = keyof typeof titleWeatherRules.spells;
const spellNames = Object.keys(titleWeatherRules.spells) as SpellName[];
function spellAt(seed: number, index: number): SpellName {
  const opening = titleWeatherRules.opening;
  if (index < opening.length) return opening[index];
  // Never the same spell twice in a row.
  const before = spellAt(seed, index - 1),
    others = spellNames.filter((name) => name !== before);
  return others[Math.floor(hash01(seed, index, 0x77ea) * others.length) % others.length];
}
const smooth = (t: number) => {
  const u = Math.max(0, Math.min(1, t));
  return u * u * (3 - 2 * u);
};
/** The weather shown `seconds` into the title: one spell easing into the next, with gusts in the wind. */
export function titleWeather(seed: number, seconds: number): { weather: Weather; rain: number; wind: number } {
  const { spell, turn, spells } = titleWeatherRules,
    index = Math.floor(seconds / spell),
    into = seconds - index * spell,
    now = spells[spellAt(seed, index)],
    was = index > 0 ? spells[spellAt(seed, index - 1)] : now,
    mix = smooth(into / turn),
    blend = (a: number, b: number) => a + (b - a) * mix,
    rain = blend(was.rain, now.rain),
    cloudy = blend(was.cloudy, now.cloudy),
    // Gusts come and go: two slow swells over the spell's wind.
    gust = 0.82 + 0.12 * Math.sin(seconds * 0.7) + 0.08 * Math.sin(seconds * 1.9 + 1.3),
    wind = blend(was.wind, now.wind) * gust;
  // Rain shows from its first drop, so it thins away as smoothly as it came.
  const raining = rain > 0.001;
  return { weather: raining ? Weather.Rain : cloudy > 0.5 ? Weather.Cloudy : Weather.Clear, rain: raining ? rain : 0, wind };
}
export class TitleSession implements TitlePlay {
  /** Title seconds shown: the ambient clock the weather runs on. */
  elapsed = 0;
  constructor(readonly town: Town) {
    town.titleShowcase = true;
    stageShowcase(town);
    // A fixed season and hour: autumn, at dusk.
    const year = f(showcaseRules.year),
      day = f(0.5 + daylightHalfSpan(year) + twilightLength * showcaseRules.dusk);
    town.titleSky = { year, day };
    town.weather().force(Weather.Clear, 0);
    town.weather().previewTime(year, day);
    this.showWeather();
  }
  /** The world stands: only the time shown passes, and the weather with it. */
  advance(seconds: number): void {
    if (!Number.isFinite(seconds) || seconds <= 0) return;
    this.elapsed += seconds;
    this.showWeather();
  }
  private showWeather(): void {
    const w = titleWeather(this.town.world.seed(), this.elapsed);
    this.town.weather().pose(w.weather, w.rain, w.wind);
  }
  camera(width: number, height: number): Camera {
    return stillView(heart(this.town), width, height);
  }
  subject(): Person | null {
    return null;
  }
  finished(): boolean {
    return false;
  }
}
/** The fixed view of the scene: the camp's heart at its place on the screen for the title's layout. */
export function stillView(heart: Point, width: number, height: number): Camera {
  const rules = height < 500 && width >= height ? showcaseRules.low : width < 680 ? showcaseRules.upright : showcaseRules.wide,
    [least, most] = showcaseRules.zoom,
    zoom = f(Math.max(least, Math.min(most, width / rules.across, height / rules.down))),
    a = project(heart.x, heart.y);
  // The heart at its place on the screen: the view's middle is that far from it the other way.
  return new Camera(f(a.x + (width / 2 - width * rules.at.x) / zoom), f(a.y + (height / 2 - height * rules.at.y) / zoom), zoom);
}
/** World units the built region reaches past the view: sideways and above for sway and drifting leaves, below for
 * what stands south of the view and rises into it (a peak, a tall fir). */
export const titleRegionRules = { side: 96, above: 64, below: 360 };
/** The tiles a fixed view can show anything of: the box round the view's corners, with the margins above. */
export function titleRegion(view: Camera, width: number, height: number): { x0: number; y0: number; x1: number; y1: number } {
  const { side, above, below } = titleRegionRules,
    left = view.x - width / 2 / view.zoom - side,
    right = view.x + width / 2 / view.zoom + side,
    top = view.y - height / 2 / view.zoom - above,
    bottom = view.y + height / 2 / view.zoom + below,
    corners = [unproject(left, top), unproject(right, top), unproject(left, bottom), unproject(right, bottom)];
  return {
    x0: Math.floor(Math.min(...corners.map((c) => c.x))) - 1,
    y0: Math.floor(Math.min(...corners.map((c) => c.y))) - 1,
    x1: Math.ceil(Math.max(...corners.map((c) => c.x))) + 1,
    y1: Math.ceil(Math.max(...corners.map((c) => c.y))) + 1,
  };
}
/** A preview world that is not a town (a test's stand-in) is only looked at. */
class StillTitlePlay implements TitlePlay {
  constructor(private world: PreviewWorld) {}
  advance(): void {}
  camera(width: number, height: number): Camera {
    return stillView(this.world.map().camp(), width, height);
  }
  subject(): Person | null {
    return null;
  }
  finished(): boolean {
    return false;
  }
}
/** Starts the title's still scene on a fresh preview of the title's own world. */
export function startTitlePlay(preview: Preview): TitlePlay {
  const world = preview.state();
  return world instanceof Town ? new TitleSession(world) : new StillTitlePlay(world);
}
