// The world behind the title is a still landscape: the camp, its tents and a campfire, nobody in view, the weather
// turning by itself on the title's own clock.
import { expect, it } from 'vitest';
import { stillView, TitleSession, titleWeather } from '../../apps/web/src/native/title-session';
import { project } from '../../packages/engine/src/geometry';
import { newOdinTown, odinOf } from '../../packages/engine/src/odin-player';
import { Weather } from '../../packages/engine/src/climate';
import { Structure } from '../../packages/engine/src/building-catalog';

it('sets the camp, two tents and a campfire with no tree children, and never moves the world', () => {
  const town = newOdinTown(5),
    clock = town.clock(),
    show = new TitleSession(town);
  expect(town.buildings().filter((b) => b.kind === Structure.Campfire && b.built()).length).toBe(1);
  expect(town.buildings().filter(b => b.built()).map(b => b.kind).sort()).toEqual([Structure.Tent, Structure.Tent, Structure.Campfire].sort());
  // Odin is in the town, whose game it is, and no one else; the title's renderer draws nobody.
  expect(town.folk.map((p) => p.name)).toEqual(['Odin']);
  expect(odinOf(town)).not.toBeNull();
  const before = JSON.stringify([town.folk.map((p) => [p.position, p.activity]), town.beasts.map((m) => m.position)]);
  for (let i = 0; i < 600; ++i) show.advance(1 / 60);
  expect(town.clock()).toBe(clock);
  expect(JSON.stringify([town.folk.map((p) => [p.position, p.activity]), town.beasts.map((m) => m.position)])).toBe(before);
  expect(show.subject()).toBeNull();
  expect(show.finished()).toBe(false);
});

it('shows nothing of the thought: no monster in the scene and no hostile mouth in view', () => {
  const town = newOdinTown(5);
  new TitleSession(town);
  expect(town.beasts.length).toBe(0);
  const fire = town.buildings().find((b) => b.kind === Structure.Campfire)!.center;
  for (const [w, h] of [[1200, 760], [390, 844], [1920, 1080]]) {
    const view = stillView(fire, w, h);
    // A retired place is not drawn (`settlePlaces`): only one that stands could show.
    for (const place of town.world.dungeons().filter((site) => !site.retired)) {
      const p = project(place.origin.x + 0.5, place.origin.y + 0.5),
        x = (p.x - view.x) * view.zoom + w / 2,
        y = (p.y - view.y) * view.zoom + h / 2;
      expect(x < -150 || x > w + 150 || y < -150 || y > h + 150).toBe(true);
    }
  }
});

it("turns its weather by itself on the title's clock: a breeze, gusts, a shower, never a jump", () => {
  const town = newOdinTown(5),
    show = new TitleSession(town);
  const seen: { weather: Weather; rain: number; wind: number }[] = [];
  for (let i = 0; i < 120 * 60; ++i) {
    show.advance(1 / 60);
    seen.push({ weather: town.climate().weather, rain: town.climate().intensity, wind: town.climate().wind });
  }
  // A breeze to begin with, gusts under cloud from 26 s, a shower from 52 s, a calm from 78 s (then spells from the seed).
  expect(seen[20 * 60].weather).toBe(Weather.Clear);
  expect(seen[20 * 60].wind).toBeGreaterThan(0.2);
  expect(seen[45 * 60].weather).toBe(Weather.Cloudy);
  expect(seen[45 * 60].wind).toBeGreaterThan(0.45);
  expect(seen[70 * 60].weather).toBe(Weather.Rain);
  expect(seen[70 * 60].rain).toBeCloseTo(0.55, 2);
  expect(seen[95 * 60].weather).toBe(Weather.Clear);
  expect(seen[95 * 60].wind).toBeLessThan(0.12);
  for (let i = 1; i < seen.length; ++i) {
    expect(Math.abs(seen[i].rain - seen[i - 1].rain)).toBeLessThan(0.01);
    expect(Math.abs(seen[i].wind - seen[i - 1].wind)).toBeLessThan(0.01);
  }
  // The same seed and the same clock give the same weather.
  expect(titleWeather(5, 70)).toEqual(titleWeather(5, 70));
});
