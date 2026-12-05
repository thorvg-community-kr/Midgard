import { lit } from '../../packages/content/src/midgard-palette';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import ThorVG, { type ThorVGNamespace } from '@thorvg/webcanvas';
import { Town } from '../../packages/engine/src/town';
import { Building } from '../../packages/engine/src/town-models';
import { Structure } from '../../packages/engine/src/building-catalog';
import { Calling, Monster, Role, type Hit, type Person } from '../../packages/engine/src/person';
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events';
import { point, type Point } from '../../packages/engine/src/geometry';
import { Traffic } from '../../packages/engine/src/traffic';
import { identity, SceneNode, ShapeNode, TextNode } from '../../packages/native-renderer/src/paint';
import { WorldRendererState } from '../../packages/native-renderer/src/world-renderer-state';
import { moveAgents } from '../../packages/native-renderer/src/world-people';
import { tone, combatLayers } from '../../packages/native-renderer/src/combat-paint';
import {
  combatTextOf,
  TextKind,
  textStyles,
  mergeWindow,
} from '../../packages/native-renderer/src/combat-text';
import { combatEffectsOf, EffectKind, worldShake } from '../../packages/native-renderer/src/combat-effects';
import { barShapesOf, barTracksOf, chipHold } from '../../packages/native-renderer/src/unit-bars';
import { MarkKind, markProgress, telegraphsOf } from '../../packages/native-renderer/src/ground-telegraphs';
import { monsterHeight, rankScale } from '../../packages/native-renderer/src/monster-rank-look';
import { monsterKind } from '../../packages/native-renderer/src/monster-figures';
import { maxEffects } from '../../packages/native-renderer/src/combat-effects';
import { StrikeKind } from '../../packages/engine/src/strike-kind';
import { setLocale } from '../../packages/localization/src/index';
import { Tier } from '../../packages/native-renderer/src/combat-depth';
import { sortWorldObjects } from '../../packages/native-renderer/src/world-depth';
import { Camera, project } from '../../packages/engine/src/geometry';
import type { Effect } from '../../packages/native-renderer/src/combat-effects';
import { updateCombatPresentation } from '../../packages/native-renderer/src/combat-presentation';
import { monsterParts as rigOf } from '../../packages/native-renderer/src/world-sprites';
import { afterContact, hitReaction, recoilSeconds } from '../../packages/native-renderer/src/hit-response';
import { drawParticles, particleCensus, particleLayerNodes, particleNodes, particleRowNode } from '../../packages/native-renderer/src/particles/particle-draw';
import { Curves } from '../../packages/native-renderer/src/outline-curves';
import { liveParticles, particlesOf } from '../../packages/native-renderer/src/particles/particle-system';
import { toneOf } from '../../packages/native-renderer/src/particles/particle-tones';
import { ParticleTier } from '../../packages/native-renderer/src/particles/particle-recipe';
import { odinPast } from '../../packages/engine/src/odin-identity';
import { Race } from '../../packages/engine/src/person';

class Pixels {
  constructor(
    public data: Uint8ClampedArray,
    public width: number,
    public height: number,
  ) {}
}
class MemoryCanvas {
  pixels: Uint8ClampedArray;
  constructor(
    public width: number,
    public height: number,
  ) {
    this.pixels = new Uint8ClampedArray(width * height * 4);
  }
  getContext() {
    return {
      putImageData: (p: Pixels) => {
        this.pixels = p.data.slice();
      },
      clearRect: () => this.pixels.fill(0),
    };
  }
}
let tvg: ThorVGNamespace;
beforeAll(async () => {
  vi.stubGlobal('OffscreenCanvas', MemoryCanvas);
  vi.stubGlobal('ImageData', Pixels);
  const bytes = readFileSync('node_modules/@thorvg/webcanvas/dist/thorvg.wasm');
  tvg = await ThorVG.init({
    renderer: 'sw',
    locateFile: () => `data:application/wasm;base64,${bytes.toString('base64')}`,
  });
  tvg.Font.load(
    'DejaVuSans-Bold',
    new Uint8Array(readFileSync('public/assets/native-fonts/DejaVuSans-Bold.ttf')),
  );
  tvg.Font.load('NotoSansKR-Bold', new Uint8Array(readFileSync('public/assets/native-fonts/NotoSansKR-Bold.ttf')));
});
afterAll(() => {
  tvg.term();
  vi.unstubAllGlobals();
});

function world() {
  const town = new Town(5, 32),
    camp = new Building(0, Structure.Camp, town.map().camp(), 0, 0);
  camp.village = 0;
  town.placed.push(camp);
  town.nextId = 1;
  town.foundSettlement(0);
  const s = new WorldRendererState(tvg);
  s.rows = Array.from({ length: town.map().width() + town.map().height() + 2 }, () => new SceneNode());
  s.currentVisibility.sample = () => 255;
  return { town, s };
}
function resident(town: Town, at: Point, calling = Calling.Warrior): Person {
  const p = town.makePerson(Role.Resident, calling, at);
  p.position = { ...at };
  town.folk.push(p);
  return p;
}
function monster(town: Town, at: Point, rank = MonsterRank.Grunt): Monster {
  const lair = town
      .map()
      .dungeons()
      .findIndex((d) => d.kind !== 4),
    m = new Monster(town.nextMonster++, lair, { ...at });
  m.rank = rank;
  m.health = m.vigor = 20;
  town.beasts.push(m);
  return m;
}
function blow(town: Town, from: Point, to: Point, damage: number, fields: Partial<Hit> = {}): Hit {
  const hit: Hit = {
    serial: town.nextBlow++,
    from: { ...from },
    to: { ...to },
    damage,
    onPerson: false,
    ranged: false,
    at: town.clock(),
    person: -1,
    ...fields,
  };
  town.blows.push(hit);
  return hit;
}
const advance = (town: Town, seconds: number) => {
  town.time += seconds;
};
const frame = (s: WorldRendererState, town: Town, selected: number[] = []) => {
  updateCombatPresentation(s, town, selected);
  drawParticles(s, town);
};
const liveCount = (s: WorldRendererState) => liveParticles(s)?.live ?? 0;
/** Live particles of the named recipes. */
const particles = (s: WorldRendererState, ...names: string[]) =>
  Object.entries(particleCensus(s)).reduce((n, [name, count]) => n + (names.includes(name) ? count : 0), 0);
/** Nodes of the combat layers that are not the particles' own. */
const besideParticles = (s: WorldRendererState, nodes: readonly unknown[]) => nodes.filter((n) => !particleLayerNodes(s).includes(n as never));

describe('combat text', () => {
  it('merges blows on one target within the window and keeps later blows apart', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    blow(town, hero.position, foe.position, 12, { person: hero.id, attacker: hero.id });
    frame(s, town);
    advance(town, mergeWindow * 0.6);
    blow(town, hero.position, foe.position, 8, { person: hero.id, attacker: hero.id });
    frame(s, town);
    expect(combatTextOf(s)).toHaveLength(1);
    expect(combatTextOf(s)[0]).toMatchObject({ value: 20, text: '2', kind: TextKind.Dealt });
    advance(town, mergeWindow + 0.05);
    blow(town, hero.position, foe.position, 5, { person: hero.id, attacker: hero.id });
    frame(s, town);
    const [first, second] = combatTextOf(s);
    expect(second).toMatchObject({ value: 5, kind: TextKind.Dealt });
    // The older number on the target rises clear of the new one instead of stacking.
    advance(town, 0.1);
    frame(s, town);
    expect(first.front.matrix[5]).toBeLessThan(
      second.front.matrix[5] - textStyles[TextKind.Dealt].size * 0.8,
    );
  });
  it('styles every kind from the palette, words with a dark outline and blows\' numbers plain', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    blow(town, hero.position, foe.position, 30, { person: hero.id, attacker: hero.id, crit: true });
    blow(town, foe.position, hero.position, 7, { onPerson: true, person: hero.id });
    town.emit(CombatCue.LevelUp, hero.position, { person: hero.id, amount: 5 });
    frame(s, town);
    advance(town, 0.2);
    blow(town, foe.position, hero.position, 0, { onPerson: true, person: hero.id, blocked: true });
    frame(s, town);
    const byKind = new Map(combatTextOf(s).map((f) => [f.kind, f]));
    const expected: [TextKind, readonly number[], string][] = [
      [TextKind.Crit, lit('lava'), '3'],
      [TextKind.Taken, tone.rust, '-7'],
      [TextKind.Level, textStyles[TextKind.Level].color, 'Level 5'],
      [TextKind.Block, tone.sand, 'Block'],
    ];
    expect(textStyles[TextKind.Dealt].color).toEqual(tone.peach);
    for (const [kind, color, text] of expected) {
      const item = byKind.get(kind)!;
      expect(item, TextKind[kind]).toBeDefined();
      expect(item.text).toBe(text);
      expect(item.front.color.slice(0, 3)).toEqual([...color]);
      // A blow's number is sized by `damageNumberRules`: a crit 1.45 times a plain one.
      expect(item.front.size).toBeCloseTo(kind === TextKind.Crit ? 6.235 : textStyles[kind].size, 5);
      if (kind === TextKind.Crit) {
        expect(item.back).toBeUndefined();
        continue;
      }
      expect(item.back!.stroke?.color).toEqual([...tone.ink]);
      expect(item.back!.stroke!.width).toBeGreaterThan(0.9);
    }
    expect(textStyles[TextKind.Crit].size).toBeGreaterThan(textStyles[TextKind.Dealt].size * 1.3);
    expect(textStyles[TextKind.Block].size).toBeLessThan(textStyles[TextKind.Dealt].size);
  });
  it('pops a critical number past full size, rises and fades, then removes its nodes', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    blow(town, hero.position, foe.position, 30, { person: hero.id, attacker: hero.id, crit: true });
    frame(s, town);
    const item = combatTextOf(s)[0],
      startY = item.front.matrix[5] + item.front.matrix[4] * 0;
    advance(town, 0.07);
    frame(s, town);
    expect(item.front.matrix[0]).toBeGreaterThan(1.05);
    advance(town, 0.5);
    frame(s, town);
    expect(item.front.matrix[0]).toBeCloseTo(1, 2);
    expect(item.front.matrix[5]).toBeLessThan(startY);
    advance(town, 0.3);
    frame(s, town);
    expect(item.front.alpha).toBeLessThan(255);
    advance(town, 0.3);
    frame(s, town);
    expect(combatTextOf(s)).toHaveLength(0);
    expect(combatLayers(s).text.children).toHaveLength(0);
  });
  it('ignores blows outside the visible area', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    s.currentVisibility.sample = () => 0;
    blow(town, hero.position, foe.position, 12, { person: hero.id });
    frame(s, town);
    expect(combatTextOf(s)).toHaveLength(0);
    expect(combatEffectsOf(s)).toHaveLength(0);
  });
});

describe('contact effects', () => {
  it('assembles a held particle batch only after its drawing changes', () => {
    const { s, town } = world(), sys = particlesOf(s, town);
    for (const x of [5, 6]) sys.burst('dust-light', { foot: point(x, 5), seed: 51,
      change: { tier: ParticleTier.Ground, fade: 'none', sizeCurve: 'steady', delay: 0, life: 2 } });
    const append = vi.spyOn(Curves.prototype, 'appendTransformed');
    try {
      advance(town, .1);
      drawParticles(s, town);
      expect(append).toHaveBeenCalledTimes(2);
      const shape = particleLayerNodes(s)[0].children.find(node => node.alpha) as ShapeNode;
      const version = shape.pathVersion;
      append.mockClear();
      drawParticles(s, town);
      expect(append).not.toHaveBeenCalled();
      expect(shape.pathVersion).toBe(version);
      advance(town, .1);
      drawParticles(s, town);
      expect(append).toHaveBeenCalledTimes(2);
      expect(shape.pathVersion).toBeGreaterThan(version);
    } finally {
      append.mockRestore();
    }
  });
  it('keeps a subpixel fleck alive as zoom and pixel density reveal its original outline', () => {
    const { s, town } = world(), sys = particlesOf(s, town);
    sys.burst('remains-shard', { foot: point(5, 5), seed: 7,
      change: { shape: 'dot', size: .008, life: 2, delay: 0, fade: 'none' } });
    s.view.zoom = 1;
    s.pixelRatio = 1;
    drawParticles(s, town);
    expect(sys.live).toBe(1);
    expect(particleNodes(s).shapes).toBe(0);
    sys.pool.size[0] = .4;
    s.view.zoom = 4;
    drawParticles(s, town);
    const group = particleLayerNodes(s)[0], shape = group.children.find(node => node.alpha) as ShapeNode;
    expect([...shape.curves!.codes.slice(0, shape.curves!.commands)]).toEqual([0, 1, 1, 1, 3]);
    s.view.zoom = 12;
    s.pixelRatio = 4;
    drawParticles(s, town);
    expect(shape.curves!.codes.slice(0, shape.curves!.commands)).toContain(2);
    sys.pool.tone[0] = toneOf([80, 40, 20], 0);
    drawParticles(s, town);
    expect(particleNodes(s).shapes).toBe(0);
    expect(sys.live).toBe(1);
  });
  it('moves a lone dust shape without sending its cubics again and folds a second into the same painter slot', () => {
    const { s, town } = world(), sys = particlesOf(s, town);
    const emit = (x: number) => sys.burst('dust-light', { foot: point(x, 5), seed: 51,
      change: { tier: ParticleTier.Ground, fade: 'none', sizeCurve: 'steady', delay: 0, life: 2 } });
    emit(5);
    advance(town, .1);
    drawParticles(s, town);
    const group = particleLayerNodes(s)[0], shape = group.children.find(node => node.alpha) as ShapeNode;
    const local = shape.curves, version = shape.pathVersion, matrix = shape.matrix;
    advance(town, .1);
    drawParticles(s, town);
    expect(shape.pathVersion).toBe(version);
    expect(shape.matrix).not.toEqual(matrix);
    emit(6);
    advance(town, .1);
    drawParticles(s, town);
    expect(group.children.filter(node => node.alpha)).toEqual([shape]);
    expect(shape.matrix).toEqual(identity);
    expect(shape.curves!.commands).toBe(local!.commands * 2);
    sys.end(1);
    drawParticles(s, town);
    expect(shape.curves).toBe(local);
    expect(shape.matrix).not.toEqual(identity);
  });
  it('holds a melee contact and briefly inks only the creature struck', () => {
    const { town, s } = world(), hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10)), bystander = monster(town, point(10.2, 10.8));
    const hit = blow(town, hero.position, foe.position, 1, { person: hero.id, creature: foe.id });
    const period = 0.8;
    expect(afterContact(-0.1, period, hit)).toBe(-0.1);
    expect(afterContact(0.04, period, hit)).toBe(0);
    expect(afterContact(0.08, period, { ...hit, crit: true })).toBe(0);
    expect(afterContact(0.08, period, hit)).toBeGreaterThan(0);
    expect(afterContact(0.04, period, { ...hit, ranged: true })).toBe(0.04);
    expect(afterContact(period, period, hit)).toBe(period);
    advance(town, 0.032);
    moveAgents(s, town, new Traffic(), town.clock(), []);
    const body = (id: number) => rigOf(s.beasts.get(id)!.paint)!.body;
    expect(body(foe.id).shade?.strength).toBeGreaterThan(100);
    expect(body(bystander.id).shade).toBeUndefined();
    expect(hitReaction(town.clock(), hit).dx).toBeGreaterThan(0);
    s.reducedMotion = true;
    moveAgents(s, town, new Traffic(), town.clock(), []);
    expect(body(foe.id).shade).toBeUndefined();
    advance(town, recoilSeconds);
    expect(hitReaction(town.clock(), hit)).toMatchObject({ dx: 0, dy: 0, tint: undefined });
    s.dispose();
  });
  it('draws flat shards per kind of contact and leaves no nodes behind', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    blow(town, hero.position, foe.position, 12, { person: hero.id });
    blow(town, hero.position, point(10.6, 10.05), 24, { person: hero.id, crit: true });
    blow(town, point(14, 10), foe.position, 9, { ranged: true, person: hero.id });
    blow(town, foe.position, hero.position, 6, { onPerson: true, person: hero.id });
    blow(town, foe.position, hero.position, 0, { onPerson: true, person: hero.id, blocked: true });
    frame(s, town);
    const kinds = combatEffectsOf(s).map((e) => e.kind);
    expect(kinds).toEqual([
      EffectKind.Slash,
      EffectKind.Slash,
      EffectKind.Streak,
      EffectKind.Block,
    ]);
    const [plain] = combatEffectsOf(s);
    // A crit throws more shards than a plain blow.
    const shardsOf = (crit: boolean) => {
      const other = world(),
        h = resident(other.town, point(10, 10)),
        f = monster(other.town, point(10.6, 10));
      blow(other.town, h.position, f.position, 12, { person: h.id, crit });
      frame(other.s, other.town);
      return particles(other.s, 'shard');
    };
    expect(shardsOf(true)).toBeGreaterThan(shardsOf(false));
    // Flat fills only: no strokes, no gradients.
    for (const effect of combatEffectsOf(s))
      for (const p of effect.pieces) {
        expect(p.node.strokeColor).toBeUndefined();
        expect(p.node.gradient).toBeUndefined();
        expect(p.node.color).toBeDefined();
      }
    advance(town, 0.05);
    frame(s, town);
    expect(plain.pieces[0].node.alpha).toBeGreaterThan(0);
    advance(town, 1.2);
    frame(s, town);
    expect(combatEffectsOf(s)).toHaveLength(0);
    expect(besideParticles(s, combatLayers(s).effects.children)).toHaveLength(0);
    expect(liveCount(s)).toBe(0);
    expect(particleNodes(s).shapes).toBe(0);
  });
  it('breaks a slain monster apart instead of dropping it, then lets it go', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10), MonsterRank.Guardian);
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    const sprite = s.beasts.get(foe.id)!,
      row = s.rows[sprite.row];
    expect(row.children).toContain(sprite.paint);
    town.beasts.splice(town.beasts.indexOf(foe), 1);
    town.emit(CombatCue.Kill, foe.position, { creature: foe.id, person: hero.id });
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    expect(s.beasts.has(foe.id)).toBe(false);
    expect(row.children).toContain(sprite.paint);
    expect(combatEffectsOf(s).some((e) => e.kind === EffectKind.Kill)).toBe(true);
    // A guardian's fall shakes the world, never past six pixels, unless motion is reduced.
    const shake = worldShake(s, town);
    expect(Math.hypot(shake.x, shake.y)).toBeGreaterThan(0);
    expect(Math.max(Math.abs(shake.x), Math.abs(shake.y))).toBeLessThanOrEqual(6);
    s.reducedMotion = true;
    expect(worldShake(s, town)).toEqual({ x: 0, y: 0 });
    advance(town, 0.2);
    frame(s, town);
    expect(sprite.paint.alpha).toBeLessThan(255);
    advance(town, 0.3);
    frame(s, town);
    expect(row.children).not.toContain(sprite.paint);
    advance(town, 1);
    frame(s, town);
    expect(combatEffectsOf(s)).toHaveLength(0);
  });
  it('drops a monster that simply left without any effect', () => {
    const { town, s } = world(),
      foe = monster(town, point(10.6, 10));
    moveAgents(s, town, new Traffic(), 0, []);
    const sprite = s.beasts.get(foe.id)!,
      row = s.rows[sprite.row];
    town.beasts.length = 0;
    moveAgents(s, town, new Traffic(), 0, []);
    expect(row.children).not.toContain(sprite.paint);
  });
});

describe('health bars', () => {
  it('leaves empty bar paths alone between showing a bar and hiding it again', () => {
    const { town, s } = world(), hero = resident(town, point(10, 10));
    frame(s, town);
    const back = barShapesOf(s)!.back, quiet = back.pathVersion;
    frame(s, town);
    expect(back.pathVersion).toBe(quiet);
    expect(back.alpha).toBe(0);
    frame(s, town, [hero.id]);
    expect(back.alpha).toBe(255);
    expect(back.commands).toHaveLength(1);
    const visible = back.pathVersion;
    frame(s, town, [hero.id]);
    expect(back.pathVersion).toBe(visible);
    hero.position.x += 0.25;
    frame(s, town, [hero.id]);
    expect(back.pathVersion).toBeGreaterThan(visible);
    frame(s, town);
    const hidden = back.pathVersion;
    expect(back.commands).toHaveLength(0);
    frame(s, town);
    expect(back.pathVersion).toBe(hidden);
    frame(s, town, [hero.id]);
    expect(back.alpha).toBe(255);
    expect(back.commands).toHaveLength(1);
  });
  it('shows the delayed damage chip only on a wounded settler', () => {
    const { town, s } = world(), hero = resident(town, point(10, 10)),
      boss = monster(town, point(10.6, 10), MonsterRank.Guardian);
    town.sieges[boss.lair] = { health: 12, guardian: -1, summonAt: -1, reviveAt: -1, village: 0 };
    frame(s, town);
    boss.health /= 2;
    blow(town, hero.position, boss.position, 100, { person: hero.id });
    frame(s, town);
    expect(barShapesOf(s)!.back.commands).toHaveLength(0);
    expect(barShapesOf(s)!.chip.commands).toHaveLength(0);
    expect([...barTracksOf(s).keys()]).toEqual([`p${hero.id}`]);
    hero.health = 0.5;
    frame(s, town);
    const track = barTracksOf(s).get(`p${hero.id}`)!;
    expect(track.shown).toBeCloseTo(0.5);
    expect(track.chip).toBeCloseTo(1);
    expect(barShapesOf(s)!.chip.commands).toHaveLength(1);
    advance(town, chipHold * 0.5);
    frame(s, town);
    expect(track.chip).toBeCloseTo(1);
    for (let i = 0; i < 20; i++) {
      advance(town, 0.1);
      frame(s, town);
    }
    expect(track.chip).toBeCloseTo(0.5, 3);
    expect(barShapesOf(s)!.chip.commands).toHaveLength(0);
  });
  it('shows residents when hurt or selected', () => {
    const { town, s } = world(),
      a = resident(town, point(10, 10)),
      b = resident(town, point(11, 10));
    a.health = 1;
    b.health = 1;
    frame(s, town);
    expect(barShapesOf(s)!.friend.commands).toHaveLength(0);
    frame(s, town, [a.id]);
    expect(barShapesOf(s)!.friend.commands).toHaveLength(1);
    b.health = 0.4;
    frame(s, town, [a.id]);
    expect(barShapesOf(s)!.friend.commands).toHaveLength(2);
  });
});

describe('ground telegraphs', () => {
  it('fills a danger stain over its duration, then breaks the ground on the slam', () => {
    const { town, s } = world(),
      foe = monster(town, point(10.6, 10), MonsterRank.Guardian);
    town.emit(CombatCue.Telegraph, foe.position, { creature: foe.id, radius: 2.4, duration: 1.6 });
    frame(s, town);
    const [mark] = telegraphsOf(s).marks;
    expect(mark.kind).toBe(MarkKind.Danger);
    expect(s.combatGround.children).toContain(mark.node);
    expect((mark.node.children[1] as { color: number[] }).color.slice(0, 3)).toEqual([...tone.rust]);
    advance(town, 0.8);
    frame(s, town);
    expect(markProgress(mark, town.clock())).toBeCloseTo(0.5);
    expect(mark.fill.matrix[0]).toBeGreaterThan(0.3);
    expect(mark.fill.matrix[0]).toBeLessThan(0.7);
    advance(town, 0.8);
    town.emit(CombatCue.Slam, foe.position, { creature: foe.id, radius: 2.4 });
    frame(s, town);
    expect(telegraphsOf(s).marks).toHaveLength(0);
    expect(particles(s, 'slam-crack', 'slam-chunk', 'slam-scar')).toBeGreaterThan(10);
    expect(s.combatGround.children).not.toContain(mark.node);
    expect(Math.hypot(worldShake(s, town).x, worldShake(s, town).y)).toBeGreaterThan(0);
    advance(town, 2);
    frame(s, town);
    expect(particles(s, 'slam-crack', 'slam-chunk', 'slam-scar')).toBe(0);
    expect(besideParticles(s, s.combatGround.children)).toHaveLength(0);
  });
});

describe('monster rank', () => {
  it('scales by rank, recoils from blows and rears in a wind-up', () => {
    const { town, s } = world(),
      hero = resident(town, point(9.5, 10)),
      grunt = monster(town, point(10, 10)),
      brute = monster(town, point(12, 10), MonsterRank.Brute),
      stalker = monster(town, point(14, 10), MonsterRank.Stalker),
      guardian = monster(town, point(16, 10), MonsterRank.Guardian);
    s.view.zoom = 6;
    const traffic = new Traffic(5), draw = () => moveAgents(s, town, traffic, town.clock(), []);
    draw();
    const width = (m: Monster) => Math.abs(s.beasts.get(m.id)!.paint.matrix[0]);
    // A cave's kind stands at 0.72 of its drawing beside tree children; a brute 1.24 times that.
    expect(width(grunt)).toBeCloseTo(0.72);
    expect(width(brute)).toBeCloseTo(0.8928);
    expect(width(stalker)).toBeLessThan(0.72);
    expect(width(guardian)).toBeGreaterThan(1.4);
    const guardianPaint = s.beasts.get(guardian.id)!.paint,
      gruntPaint = s.beasts.get(grunt.id)!.paint;
    // Rank is in the figure's own silhouette: nothing is set on top of it.
    expect(guardianPaint.children.length).toBe(gruntPaint.children.length);
    // Recoil: pushed away from the attacker for a moment.
    const before = gruntPaint.matrix[2];
    const bystander = monster(town, point(grunt.position.x + 0.09, grunt.position.y));
    draw();
    const still = s.beasts.get(bystander.id)!.paint.matrix[2];
    blow(town, hero.position, grunt.position, 10, { person: hero.id, creature: grunt.id });
    advance(town, 0.04);
    draw();
    expect(Math.abs(gruntPaint.matrix[2] - before)).toBeGreaterThan(1);
    expect(s.beasts.get(bystander.id)!.paint.matrix[2]).toBe(still);
    advance(town, 0.3);
    draw();
    expect(gruntPaint.matrix[2]).toBeCloseTo(before, 3);
    // Wind-up: the body leans back.
    guardian.windupUntil = town.clock() + 0.8;
    town.emit(CombatCue.Telegraph, guardian.position, { creature: guardian.id, radius: 2.4, duration: 1.6 });
    draw();
    const body = rigOf(guardianPaint)!.body;
    expect(body.matrix[1]).toBeGreaterThan(0.1);
    expect(body.matrix[4]).toBeGreaterThan(1.05);
  });
  it('syncs the whole combat layer through ThorVG without errors', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10), MonsterRank.Guardian);
    blow(town, hero.position, foe.position, 12, { person: hero.id, crit: true });
    town.emit(CombatCue.Telegraph, foe.position, { creature: foe.id, radius: 2.4, duration: 1.6 });
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    expect(() => s.adapter.sync(s.root)).not.toThrow();
    expect(combatLayers(s).text.children.every((n) => n instanceof TextNode || n instanceof ShapeNode)).toBe(true);
    s.adapter.dispose();
  });
});

/** A blow carrying the strike fields the engine adds; read defensively by the renderer until then. */
function swingBlow(town: Town, from: Point, to: Point, damage: number, attacker: number, strike: StrikeKind, primary: boolean, fields: Partial<Hit> = {}) {
  const hit = blow(town, from, to, damage, { person: attacker, attacker, ...fields });
  Object.assign(hit, { strike, primary });
  return hit;
}
const kinds = (s: WorldRendererState) => combatEffectsOf(s).map((e) => e.kind);

describe('blows by weapon', () => {
  it('draws one effect per swing in the shape of its weapon', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      a = monster(town, point(10.7, 10)),
      b = monster(town, point(10.5, 10.6)),
      c = monster(town, point(10.2, 10.8));
    // A sword caught three; the hits share the attacker and the moment.
    swingBlow(town, hero.position, a.position, 10, hero.id, StrikeKind.Cleave, true);
    swingBlow(town, hero.position, b.position, 6, hero.id, StrikeKind.Cleave, false);
    swingBlow(town, hero.position, c.position, 6, hero.id, StrikeKind.Cleave, false);
    frame(s, town);
    expect(kinds(s)).toEqual([EffectKind.Cleave]);
    advance(town, 0.05);
    const mace = resident(town, point(9, 10)),
      bow = resident(town, point(7, 10), Calling.Ranger),
      staff = resident(town, point(8, 12), Calling.Mage),
      behind = monster(town, point(12, 10));
    swingBlow(town, mace.position, a.position, 12, mace.id, StrikeKind.Crush, true);
    swingBlow(town, bow.position, a.position, 8, bow.id, StrikeKind.Pierce, true, { ranged: true });
    swingBlow(town, bow.position, behind.position, 5, bow.id, StrikeKind.Pierce, false, { ranged: true });
    swingBlow(town, staff.position, b.position, 7, staff.id, StrikeKind.Splash, true, { ranged: true });
    swingBlow(town, staff.position, c.position, 3, staff.id, StrikeKind.Splash, false, { ranged: true });
    frame(s, town);
    expect(kinds(s)).toEqual([EffectKind.Cleave, EffectKind.Crush, EffectKind.Pierce, EffectKind.Splash]);
    // The pierce hangs from the farther enemy and its streak reaches back past the first.
    const shot = combatEffectsOf(s)[2];
    expect(shot.anchor).toEqual(behind.position);
    // Flat fills only, and every piece shows at its peak.
    advance(town, 0.08);
    frame(s, town);
    for (const effect of combatEffectsOf(s))
      for (const p of effect.pieces) {
        expect(p.node.strokeColor).toBeUndefined();
        expect(p.node.gradient).toBeUndefined();
      }
    expect(combatEffectsOf(s)[0].pieces.some((p) => p.node.alpha === 255)).toBe(true);
    advance(town, 1.5);
    frame(s, town);
    expect(combatEffectsOf(s)).toHaveLength(0);
  });
  it('reads a blow without strike fields as a single blow', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    blow(town, hero.position, foe.position, 9, { person: hero.id, attacker: hero.id });
    frame(s, town);
    expect(kinds(s)).toEqual([EffectKind.Slash]);
  });
});

describe('swarms', () => {
  it('gives a swarmer a small fall and collapses a den', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      swarmer = monster(town, point(10.6, 10), MonsterRank.Swarmer),
      den = monster(town, point(12, 12), MonsterRank.Den);
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    town.beasts.splice(town.beasts.indexOf(swarmer), 1);
    town.emit(CombatCue.Kill, swarmer.position, { creature: swarmer.id, person: hero.id });
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    // The rig animates the swarmer's body; the effect never borrows its sprite.
    expect(kinds(s)).toEqual([EffectKind.Fall]);
    expect(combatEffectsOf(s)[0].remains).toBeUndefined();
    town.emit(CombatCue.DenDestroyed, den.position, { creature: den.id, person: hero.id });
    frame(s, town);
    expect(Math.hypot(worldShake(s, town).x, worldShake(s, town).y)).toBeGreaterThan(0);
    const collapse = combatEffectsOf(s).find((e) => e.kind === EffectKind.DenCollapse)!,
      fall = combatEffectsOf(s).find((e) => e.kind === EffectKind.Fall)!;
    expect(collapse.pieces.length).toBeGreaterThan(fall.pieces.length * 3);
    expect(collapse.life).toBeGreaterThan(fall.life * 1.5);
    s.reducedMotion = true;
    expect(worldShake(s, town)).toEqual({ x: 0, y: 0 });
  });
  it('keeps a crowd of 150 cheap: capped bars and effects, numbers only where they tell', () => {
    const { town, s } = world(),
      party = [0, 1, 2, 3, 4].map((i) => resident(town, point(20 + i * 0.5, 20), i % 2 ? Calling.Ranger : Calling.Warrior)),
      horde: Monster[] = [];
    for (let i = 0; i < 150; i++)
      horde.push(
        monster(
          town,
          point(17 + (i % 15) * 0.5, 17 + Math.floor(i / 15) * 0.6),
          i === 0 ? MonsterRank.Den : i < 4 ? MonsterRank.Brute : MonsterRank.Swarmer,
        ),
      );
    let updateMs = 0,
      frames = 0,
      peakEffects = 0,
      peakText = 0;
    const fps = 60;
    for (let f = 0; f < fps * 2; f++) {
      advance(town, 1 / fps);
      // 60 swings a second, a third of them cleaves over three swarmers, some of them crits.
      const hero = party[f % party.length],
        foe = horde[1 + ((f * 7) % 149)];
      foe.health = Math.max(1, foe.health - 4);
      if (f % 3 === 0)
        for (let k = 0; k < 3; k++)
          swingBlow(town, hero.position, horde[1 + ((f * 7 + k) % 149)].position, 4, hero.id, StrikeKind.Cleave, k === 0);
      else blow(town, hero.position, foe.position, 4, { person: hero.id, attacker: hero.id, crit: f % 10 === 0 });
      if (f % 20 === 0) blow(town, foe.position, hero.position, 3, { onPerson: true, person: hero.id });
      const start = performance.now();
      frame(s, town);
      updateMs += performance.now() - start;
      frames++;
      peakEffects = Math.max(peakEffects, combatEffectsOf(s).length);
      peakText = Math.max(peakText, combatTextOf(s).length);
      town.blows = town.blows.filter((h) => town.clock() - h.at <= 2);
    }
    const perFrame = updateMs / frames;
    process.stderr.write(`combat layer, 150 monsters and 60 blows a second: ${perFrame.toFixed(3)} ms a frame (JS update)\n`);
    expect(perFrame).toBeLessThan(4);
    expect(peakEffects).toBeLessThanOrEqual(maxEffects);
    // Plain hits on swarmers write nothing; crits and blows on residents do.
    const swarmers = new Set(horde.filter((m) => m.rank === MonsterRank.Swarmer).map((m) => `m${m.id}`));
    expect(combatTextOf(s).filter((f) => f.kind === TextKind.Dealt && swarmers.has(f.key))).toHaveLength(0);
    expect(combatTextOf(s).some((f) => f.kind === TextKind.Crit || f.kind === TextKind.Taken)).toBe(true);
    expect(peakText).toBeLessThan(28);
    expect(barShapesOf(s)!.back.commands).toHaveLength(0);
    expect([...barTracksOf(s).keys()].sort()).toEqual(party.map(p => `p${p.id}`).sort());
  });
});

describe('words in Korean', () => {
  it('translates floating words and draws Hangul in the Korean face, numbers stay in the combat face', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      foe = monster(town, point(10.6, 10));
    setLocale('KR');
    try {
      town.emit(CombatCue.LevelUp, hero.position, { person: hero.id, amount: 5 });
      blow(town, hero.position, foe.position, 12, { person: hero.id, attacker: hero.id });
      frame(s, town);
      const level = combatTextOf(s).find((f) => f.kind === TextKind.Level)!,
        dealt = combatTextOf(s).find((f) => f.kind === TextKind.Dealt)!;
      expect(level.text).toBe('레벨 5');
      expect(level.front.font).toBe('NotoSansKR-Bold');
      expect(level.front.size).toBeLessThan(textStyles[TextKind.Level].size);
      expect(dealt.text).toBe('1.2');
      expect(dealt.front.font).not.toBe('NotoSansKR-Bold');
      // Switching back redraws the live word in English.
      setLocale('ENG');
      frame(s, town);
      expect(level.text).toBe('Level 5');
      expect(level.front.font).not.toBe('NotoSansKR-Bold');
      expect(() => s.adapter.sync(s.root)).not.toThrow();
      s.adapter.dispose();
    } finally {
      setLocale('ENG');
    }
  });
});

describe('rank heights', () => {
  it('reads heights from the rig, shrinks only swarmers and leaves a den alone', () => {
    const { town, s } = world(),
      hero = resident(town, point(9.5, 10)),
      grunt = monster(town, point(10, 10)),
      swarmer = monster(town, point(12, 10), MonsterRank.Swarmer),
      den = monster(town, point(14, 10), MonsterRank.Den);
    const lair = town.map().dungeons()[grunt.lair].kind;
    // Beside tree children a cave's kind stands at 0.72 of its drawing.
    expect(monsterHeight(town, grunt)).toBeCloseTo(monsterKind(lair).top * 0.72);
    expect(rankScale(MonsterRank.Swarmer)).toEqual([0.7, 0.7]);
    expect(rankScale(MonsterRank.Den)).toEqual([1, 1]);
    moveAgents(s, town, new Traffic(), 0, []);
    const paint = (m: Monster) => s.beasts.get(m.id)!.paint;
    expect(Math.abs(paint(swarmer).matrix[4])).toBeCloseTo(0.504);
    expect(monsterHeight(town, swarmer, s)).toBeCloseTo(monsterHeight(town, grunt, s) * 0.7);
    // A den is never scaled, crowned or shoved by a blow.
    const before = paint(den).matrix[2],
      children = paint(den).children.length;
    blow(town, hero.position, den.position, 10, { person: hero.id });
    advance(town, 0.04);
    moveAgents(s, town, new Traffic(), 0, []);
    expect(paint(den).matrix[2]).toBeCloseTo(before, 4);
    expect(Math.abs(paint(den).matrix[4])).toBeCloseTo(1);
    expect(paint(den).children.length).toBe(children);
  });
});

describe('draw order', () => {
  const tiersOf = (e: Effect) => new Set(e.parts.map((p) => p.tier));
  /** Where each part's node really is: flat ground, a world row, or the overhead layer. */
  function placedRight(s: WorldRendererState, e: Effect) {
    for (const part of e.parts) {
      if (part.tier === Tier.Ground) expect(s.combatGround.children).toContain(part.node);
      else if (part.tier === Tier.Overhead) expect(combatLayers(s).effects.children).toContain(part.node);
      else {
        expect(part.slot?.attached && s.rows.includes(part.slot.attached)).toBe(true);
        expect(part.slot!.attached!.children).toContain(part.node);
      }
    }
  }
  const look = (s: WorldRendererState, at: Point) => {
    const p = project(at.x, at.y);
    s.view = new Camera(p.x, p.y, 1);
    s.viewWidth = s.viewHeight = 3000;
  };
  const order = (s: WorldRendererState) => {
    sortWorldObjects(s);
    return s.objects.children;
  };
  it('puts every shape of every effect kind in its tier', () => {
    const { town, s } = world(),
      hero = resident(town, point(10, 10)),
      ranger = resident(town, point(9, 11), Calling.Ranger),
      foe = monster(town, point(10.6, 10)),
      far = monster(town, point(12, 10)),
      guardian = monster(town, point(14, 14), MonsterRank.Guardian),
      swarmer = monster(town, point(13, 9), MonsterRank.Swarmer);
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    blow(town, hero.position, foe.position, 5, { person: hero.id });
    blow(town, ranger.position, foe.position, 5, { person: ranger.id, ranged: true });
    blow(town, foe.position, hero.position, 5, { onPerson: true, person: hero.id });
    blow(town, foe.position, hero.position, 0, { onPerson: true, person: hero.id, blocked: true });
    const w = resident(town, point(8, 8)), m = resident(town, point(8, 9)), b = resident(town, point(8, 10)), r = resident(town, point(8, 11));
    swingBlow(town, w.position, foe.position, 5, w.id, StrikeKind.Cleave, true);
    swingBlow(town, w.position, far.position, 3, w.id, StrikeKind.Cleave, false);
    swingBlow(town, m.position, foe.position, 5, m.id, StrikeKind.Crush, true);
    swingBlow(town, b.position, foe.position, 5, b.id, StrikeKind.Pierce, true, { ranged: true });
    swingBlow(town, b.position, far.position, 3, b.id, StrikeKind.Pierce, false, { ranged: true });
    swingBlow(town, r.position, foe.position, 5, r.id, StrikeKind.Splash, true, { ranged: true });
    frame(s, town);
    const seen = new Map<EffectKind, Effect>();
    const check = (expected: Partial<Record<EffectKind, Tier[]>>) => {
      for (const e of combatEffectsOf(s)) seen.set(e.kind, e);
      for (const [kind, tiers] of Object.entries(expected)) {
        const e = seen.get(Number(kind));
        expect(e, EffectKind[Number(kind)]).toBeDefined();
        expect(tiersOf(e!), EffectKind[Number(kind)]).toEqual(new Set(tiers));
        placedRight(s, e!);
      }
    };
    check({
      [EffectKind.Slash]: [Tier.Body],
      [EffectKind.Streak]: [Tier.Body],
      [EffectKind.Block]: [Tier.Body],
      [EffectKind.Cleave]: [Tier.Body],
      [EffectKind.Crush]: [Tier.Body, Tier.Ground],
      [EffectKind.Pierce]: [Tier.Body],
      [EffectKind.Splash]: [Tier.Body],
    });
    // The splash's ring of shards and the crush's puffs are particles on the ground.
    expect(particles(s, 'shard-ring', 'shard-ring-under')).toBeGreaterThan(0);
    advance(town, 1);
    frame(s, town);
    town.emit(CombatCue.DenDestroyed, point(15, 12), { creature: 998 });
    town.beasts.splice(town.beasts.indexOf(swarmer), 1);
    town.emit(CombatCue.Kill, swarmer.position, { creature: swarmer.id, person: hero.id });
    frame(s, town);
    check({
      // Shaped pieces only: the dust, shards and motes of these are particles.
      [EffectKind.DenCollapse]: [Tier.Ground],
      [EffectKind.Fall]: [],
    });
    expect(particles(s, 'dust', 'dust-light', 'rock', 'shard')).toBeGreaterThan(10);
    // An eruption's rocks stand each in the row of ground under it.
    town.emit(CombatCue.Slam, guardian.position, { creature: guardian.id, radius: 2.4 });
    frame(s, town);
    advance(town, 0.1);
    frame(s, town);
    const rows = new Set<number>();
    for (let row = 0; row < s.rows.length; row++) if (particleRowNode(s, row)) rows.add(row);
    expect(rows.size).toBeGreaterThan(3);
    // Bars and words stay overhead.
    expect(s.combat.children).toContain(combatLayers(s).text);
    // The selection ring is drawn over the ground marks.
    const layers = s.world.children;
    expect(layers.indexOf(s.combatGround)).toBeLessThan(layers.indexOf(s.selection));
    expect(layers.indexOf(s.selection)).toBeLessThan(layers.indexOf(s.objects));
    expect(() => s.adapter.sync(s.root)).not.toThrow();
    s.adapter.dispose();
  });
  it('sorts a standing piece and a body blow between the units in front of and behind them', () => {
    const { town, s } = world(),
      behind = resident(town, point(10.4, 10.4)),
      front = resident(town, point(11.6, 11.6)),
      foe = monster(town, point(11, 11)),
      hero = resident(town, point(9.6, 11.6));
    // Odin strikes, and only his own blow is drawn large; the two units are tree children.
    hero.past = odinPast;
    behind.race = front.race = Race.TreeBorn;
    look(s, foe.position);
    moveAgents(s, town, new Traffic(), 0, []);
    town.emit(CombatCue.DenDestroyed, point(11.1, 11.1), { creature: 999 });
    blow(town, hero.position, foe.position, 5, { person: hero.id });
    frame(s, town);
    advance(town, 0.03);
    moveAgents(s, town, new Traffic(), 0, []);
    frame(s, town);
    const list = order(s),
      at = (node: unknown) => list.indexOf(node as never),
      fig = (id: number) => at((s.figures.get(id) ?? s.sprouts.get(id))!.paint),
      // The dirt of the den's fall: particles of the row of ground it was thrown up in.
      spawn = particleRowNode(s, 22)!,
      slash = combatEffectsOf(s).find((e) => e.kind === EffectKind.Slash)!.parts[0].node,
      beast = at(s.beasts.get(foe.id)!.paint);
    for (const i of [fig(behind.id), fig(front.id), at(spawn), at(slash), beast]) expect(i).toBeGreaterThanOrEqual(0);
    expect(fig(behind.id)).toBeLessThan(at(spawn));
    expect(at(spawn)).toBeLessThan(fig(front.id));
    // The slash shows over its target, but a nearer resident still covers it.
    expect(beast).toBeLessThan(at(slash));
    expect(at(slash)).toBeLessThan(fig(front.id));
    // Fog hides them as it hides units: a part out of sight leaves the order.
    s.currentVisibility.sample = () => 0;
    frame(s, town);
    expect(order(s)).not.toContain(combatEffectsOf(s).find((e) => e.kind === EffectKind.Slash)?.parts[0].node);
  });
  it('moves its world nodes into the new rows when the rows are rebuilt', () => {
    const { town, s } = world();
    resident(town, point(10, 10));
    town.emit(CombatCue.DenDestroyed, point(11, 11), { creature: 999 });
    frame(s, town);
    advance(town, 0.1);
    frame(s, town);
    const node = particleRowNode(s, 22)!,
      old = s.rows.find((row) => row.children.includes(node))!;
    expect(old).toBeDefined();
    s.rows = Array.from({ length: town.map().width() + town.map().height() + 2 }, () => new SceneNode());
    advance(town, 0.02);
    frame(s, town);
    expect(old.children).not.toContain(node);
    expect(s.rows.some((row) => row.children.includes(node))).toBe(true);
    advance(town, 3);
    frame(s, town);
    expect(s.rows.every((row) => row.children.length === 0)).toBe(true);
  });
});

describe('a fight between crowds', () => {
  /** Odin and tree children, no human resident: the town is a tree-born game. */
  function crowd() {
    const { town, s } = world(),
      odin = town.makePerson(Role.Resident, Calling.Settler, point(10, 10), Race.God),
      child = town.makePerson(Role.Resident, Calling.Settler, point(10.4, 10.4), Race.TreeBorn);
    odin.past = odinPast;
    town.folk.push(odin, child);
    return { town, s, odin, child, foe: monster(town, point(11, 10)) };
  }
  it("shows damage dealt by a tree child and only chips for damage it takes", () => {
    const { town, s, child, foe } = crowd();
    blow(town, child.position, foe.position, 12, { person: child.id, attacker: child.id, creature: foe.id, land: 'clean' });
    frame(s, town);
    expect(combatTextOf(s).map((item) => item.text)).toEqual(['1.2']);
    expect(combatEffectsOf(s)).toHaveLength(0);
    expect(particles(s, 'crowd-chip', 'crowd-rime')).toBe(4);
    // The hit itself reads at any zoom: a flash, a burst and wedges.
    expect(particles(s, 'hit-flash', 'hit-burst')).toBe(2);
    blow(town, foe.position, child.position, 3, { person: child.id, onPerson: true });
    frame(s, town);
    expect(combatTextOf(s).map((item) => item.text)).toEqual(['1.2']);
    expect(combatEffectsOf(s)).toHaveLength(0);
    expect(particles(s, 'crowd-chip', 'crowd-rime')).toBe(6);
    advance(town, 0.3);
    frame(s, town);
    expect(liveCount(s)).toBe(0);
  });
  it("draws a tree child's swing as a smear by its weapon, and every shot flies, the first one too", () => {
    const { town, s, child, foe } = crowd();
    s.view = new Camera(0, 0, 6);
    const arm = (item: string) => {
      child.inventory[0] = { item, quantity: 1 };
      child.equipment.weapon = 1;
    };
    arm('sword');
    blow(town, child.position, foe.position, 12, { person: child.id, attacker: child.id, creature: foe.id, primary: true });
    frame(s, town);
    expect(particles(s, 'smear-sword')).toBe(1);
    // Drawn in the row behind the striker, so its own figure stands over it.
    expect(particleRowNode(s, Math.floor(child.position.x + child.position.y) - 1)).toBeDefined();
    arm('short-bow');
    blow(town, child.position, foe.position, 6, { person: child.id, attacker: child.id, creature: foe.id, ranged: true });
    frame(s, town);
    // A first shot, whose loose could not be read ahead, is loosed at the hit; its impact waits for it.
    expect(particles(s, 'arrow')).toBe(1);
    const pool = liveParticles(s)!.pool;
    const waiting = Array.from({ length: pool.count }, (_, i) => pool.born[i]).filter((born) => born > town.clock() + 0.1);
    expect(waiting.length).toBeGreaterThan(0);
    advance(town, 0.3);
    frame(s, town);
    expect(particles(s, 'arrow')).toBe(0);
    expect(particles(s, 'shot-break') + particles(s, 'hit-burst')).toBeGreaterThan(0);
  });
  it("adds Odin's blow to the target's damage number and keeps its effect when the crowd hits", () => {
    const { town, s, odin, child, foe } = crowd();
    for (let i = 0; i < 200; i++) blow(town, child.position, foe.position, 12, { person: child.id, attacker: child.id, creature: foe.id, land: 'clean' });
    blow(town, odin.position, foe.position, 40, { person: odin.id, attacker: odin.id, creature: foe.id });
    frame(s, town);
    // The crowd's chips stop at their recipe's cap. The total still includes all 200 hits and Odin's blow.
    expect(particles(s, 'crowd-chip')).toBe(240);
    expect(combatEffectsOf(s)).toHaveLength(1);
    expect(combatTextOf(s).map((item) => item.text)).toEqual(['244']);
  });
});
