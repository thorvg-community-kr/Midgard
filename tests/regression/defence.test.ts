// The defence of the World Tree. The user, 2026-11-30: "The green part now is the starting area: let work happen only
// in this zone.", "this purified part gets polluted by the enemies (where the enemies walk it is polluted)", "Remove
// the dungeons too. It is simply a game of holding off all the numbers that come", and "the game ends when Odin dies."
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { loadSavedTown } from '../../apps/web/src/native/game-application';
import { Product, Structure } from '../../packages/engine/src/building-catalog';
import { MonsterRank } from '../../packages/engine/src/combat-events';
import { Saga, sagaState, sealable } from '../../packages/engine/src/gate-seals';
import { distance, normalized, point, sub, type Point } from '../../packages/engine/src/geometry';
import { rankMonster } from '../../packages/engine/src/monster-ranks';
import { actOn } from '../../packages/engine/src/odin-act';
import { newOdinTown, odinOf, steerOdin, walkOdin } from '../../packages/engine/src/odin-player';
import { Calling, Monster, Race } from '../../packages/engine/src/person';
import { inPlay, playArea } from '../../packages/engine/src/play-area';
import { setShare } from '../../packages/engine/src/odin-band';
import { pollutedAt } from '../../packages/engine/src/pollution';
import { resetInvasionDials, setInvasionDials } from '../../packages/engine/src/raid-progression';
import { sharpAnchor } from '../../packages/engine/src/road-network';
import { encodeTown } from '../../packages/engine/src/save-game';
import { defending } from '../../packages/engine/src/settlement-defence';
import { giveBirthGear } from '../../packages/engine/src/sprout-gear';
import { canGiveLife, isSprout, makeSprout, TreeSpecies } from '../../packages/engine/src/sprouts';
import type { Town } from '../../packages/engine/src/town';
import { Building } from '../../packages/engine/src/town-models';
import { treePosition } from '../../packages/engine/src/world-map';

const run = (town: Town, seconds: number, each?: () => void) => {
  for (let i = 0; i < Math.round(seconds * 10); ++i) {
    town.advance(0.1);
    each?.();
  }
};
/** The south pass of seed 5: its gate just beyond the rim, a spot two steps inside it, and its mouth in the land beyond. */
function southPass(town: Town): { gate: Point; inside: Point; mouth: Point; out: Point } {
  const entry = playArea(town.world).entries[1],
    camp = town.world.camp(),
    home = normalized(sub(camp, entry.gate));
  return {
    gate: entry.gate,
    mouth: entry.mouth,
    inside: town.grid.nearestWalkable(point(entry.gate.x + home.x * 2.5, entry.gate.y + home.y * 2.5)),
    out: point(-home.x, -home.y),
  };
}
/** A raider of the land beyond set down at `at`, on the open land. */
function raider(town: Town, at: Point, health = 50): Monster {
  const m = new Monster(town.nextMonster++, 0, (town.home.open ?? town.grid).nearestWalkable(at));
  m.raider = true;
  m.home = { ...m.position };
  m.health = m.vigor = health;
  town.beasts.push(rankMonster(m, MonsterRank.Grunt));
  return m;
}

describe('the play area', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('keeps Odin in: by keys, by a joystick and by a click he stops at its rim', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      { inside, mouth, out } = southPass(town);
    for (const push of [1, 0.6]) {
      odin.position = { ...inside };
      steerOdin(town, out, true, push);
      let left = false;
      run(town, 12, () => (left ||= !inPlay(town.world, odin.position)));
      steerOdin(town, point());
      // He walked out toward the pass and stands at the rim, still in the play area.
      expect([left, inPlay(town.world, odin.position), distance(odin.position, inside) > 1]).toEqual([false, true, true]);
    }
    odin.position = { ...inside };
    expect(walkOdin(town, mouth)).toBe(false);
    expect(walkOdin(town, town.world.camp())).toBe(true);
  });
  it('refuses a building and a road staked beyond it', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      { inside, gate, mouth } = southPass(town);
    odin.position = { ...inside };
    town.reveal(mouth.x, mouth.y, 12);
    const tent = town.canPlace(Structure.Tent, point(gate.x, gate.y + 2), 0);
    expect([tent.ok, tent.reason]).toEqual([false, 'Beyond the living shore']);
    const road = town.canBuildRoad([sharpAnchor(inside), sharpAnchor(point(gate.x, gate.y + 2))]);
    expect([road.ok, road.reason]).toEqual([false, 'Beyond the living shore']);
  });
  it('lets nothing out there be worked or gone after', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      map = town.world,
      { inside, mouth } = southPass(town);
    odin.position = { ...inside };
    town.reveal(mouth.x, mouth.y, 12);
    // The nearest tree beyond the rim: Act finds nothing in it, and no tree child will fell it.
    let cell = -1,
      gap = Infinity;
    for (let y = 0; y < map.height(); ++y)
      for (let x = 0; x < map.width(); ++x) {
        const trees = map.at(x, y).trees;
        if (!trees) continue;
        const foot = treePosition(map, x, y, trees - 1);
        if (!inPlay(map, foot) && distance(foot, inside) < gap) [cell, gap] = [y * map.width() + x, distance(foot, inside)];
      }
    expect(gap).toBeLessThan(8);
    expect(actOn(town, 'tree', cell)).toBeNull();
    const child = makeSprout(town, TreeSpecies.GreenFir, inside);
    expect(town.harvest(child, cell, Product.Wood)).toBe(false);
    // A warrior at the rim does not go out to a raider that stands in the land beyond, three steps off.
    child.calling = Calling.Warrior;
    giveBirthGear(town, child);
    const foe = raider(town, point(mouth.x, mouth.y)),
      stood = { ...foe.position };
    let left = false;
    run(town, 10, () => {
      foe.position = { ...stood };
      foe.path = [];
      left ||= !inPlay(map, child.position);
    });
    // Untouched: a plain raider of 50 keeps its rank's 65.
    expect([left, foe.health]).toEqual([false, 65]);
  });
});

describe('pollution', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('browns the ground creatures walk, forbids building and giving life there, and lives again near Odin', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      map = town.world,
      camp = map.camp(),
      { inside } = southPass(town);
    // A tree well inside the play area, far from where Odin stands.
    let tree: { cell: number; foot: Point } | null = null;
    for (let y = 0; y < map.height() && !tree; ++y)
      for (let x = 0; x < map.width(); ++x) {
        const trees = map.at(x, y).trees;
        if (!trees) continue;
        const foot = treePosition(map, x, y, trees - 1);
        if (inPlay(map, foot) && distance(foot, camp) > 6 && distance(foot, camp) < 10 && distance(foot, inside) > 6) {
          tree = { cell: y * map.width() + x, foot };
          break;
        }
      }
    expect(tree).not.toBeNull();
    const { cell, foot } = tree!;
    odin.position = { ...inside };
    run(town, 1);
    expect([pollutedAt(town, foot), canGiveLife(town, cell)]).toEqual([false, true]);
    // Three creatures stand by the tree a few seconds.
    const foes = [0, 1, 2].map((i) => raider(town, point(foot.x + 0.3 * i, foot.y + 0.2), 500)),
      spots = foes.map((m) => ({ ...m.position }));
    run(town, 4, () => foes.forEach((m, i) => ((m.position = { ...spots[i] }), (m.path = []))));
    expect(pollutedAt(town, foot)).toBe(true);
    expect(canGiveLife(town, cell)).toBe(false);
    expect(actOn(town, 'tree', cell)).toMatchObject({ kind: 'fell', note: 'Polluted ground' });
    // The middle of the browned cell of ground (cells are two tiles wide).
    const ground = town.pollution,
      browned = ground.cellOf(foot),
      middle = point(ground.left + ((browned % ground.columns) + 0.5) * 2, ground.top + (Math.floor(browned / ground.columns) + 0.5) * 2),
      site = town.canPlace(Structure.Tent, middle, 0);
    expect([site.ok, site.reason]).toEqual([false, 'Polluted ground']);
    // The creatures gone, it stays polluted while nobody of Odin's is near.
    town.beasts = [];
    run(town, 30);
    expect(pollutedAt(town, foot)).toBe(true);
    // Odin stands by it: within a few seconds it lives again.
    odin.position = town.grid.nearestWalkable(point(foot.x + 0.8, foot.y + 0.8));
    run(town, 4);
    expect([pollutedAt(town, foot), canGiveLife(town, cell)]).toEqual([false, true]);
  });
  it('is not saved: a load finds the ground living', () => {
    const town = newOdinTown(5),
      at = point(town.world.camp().x + 6, town.world.camp().y + 2),
      foes = [0, 1, 2].map((i) => raider(town, point(at.x + 0.3 * i, at.y), 500)),
      spots = foes.map((m) => ({ ...m.position }));
    odinOf(town)!.position = town.grid.nearestWalkable(point(at.x - 12, at.y));
    run(town, 4, () => foes.forEach((m, i) => ((m.position = { ...spots[i] }), (m.path = []))));
    expect(pollutedAt(town, spots[0])).toBe(true);
    const loaded = loadSavedTown(encodeTown(town));
    expect(pollutedAt(loaded, spots[0])).toBe(false);
    // The raiders are saved, and with them where they stand.
    expect(loaded.beasts.filter((m) => m.raider).length).toBe(3);
  });
});

describe('the base under the horde', () => {
  beforeAll(() => setInvasionDials({ stream: false }));
  afterAll(resetInvasionDials);

  it('is defended by each fighting kind round its own home: a place struck across the shore is not theirs to answer', () => {
    // The user: "Units should act based on their own home." The horde never stops, so a base whose every child
    // answered every blow anywhere on the shore would fight all the time and build nothing. Only the fighting kinds
    // defend: workers work until they are struck themselves (`worker-strikes.ts`).
    const town = newOdinTown(5),
      camp = town.grid.nearestWalkable(town.world.camp());
    const stand = (kind: Structure, at: Point) => {
      const b = new Building(town.nextId++, kind, town.grid.nearestWalkable(at), 0, 0);
      b.village = 0;
      b.progress = 1;
      town.placed.push(b);
      return b;
    };
    // Their cottage, and a tent nobody lives in thirteen tiles across the shore: within the reach a struck place calls from.
    const home = stand(Structure.Cottage, point(camp.x - 5, camp.y + 3)),
      far = stand(Structure.Tent, point(camp.x + 7, camp.y - 3)),
      kids = [0, 1, 2, 3].map((i) => makeSprout(town, TreeSpecies.GreenFir, town.grid.nearestWalkable(point(home.center.x + 1.5 + i * 0.4, home.center.y + 1.5)), 'warrior'));
    setShare(town, 0);
    odinOf(town)!.position = town.grid.nearestWalkable(point(camp.x - 12, camp.y - 2));
    expect(Math.round(distance(home.center, far.center))).toBe(13);
    const strike = (b: Building) => {
      const m = raider(town, point(b.center.x, b.center.y - b.footprint().half - 0.3), 500);
      m.prey = b.id;
      const spot = { ...m.position };
      let answered = false;
      run(town, 6, () => {
        m.position = { ...spot };
        m.path = [];
        answered ||= kids.some((kid) => defending(town, kid));
      });
      m.health = 0;
      return answered;
    };
    expect(strike(far)).toBe(false);
    expect(strike(home)).toBe(true);
  });
});

describe('the end of a run', () => {
  it('comes when Odin falls: he lies where he fell, the world stands and nothing raises him', () => {
    const town = newOdinTown(5),
      odin = odinOf(town)!,
      child = makeSprout(town, TreeSpecies.GreenFir, point(odin.position.x + 1, odin.position.y));
    run(town, 2);
    expect(sagaState(town)).toBe(Saga.Playing);
    const at = { ...odin.position },
      clock = town.time,
      notices = town.notices.length;
    odin.health = 0;
    town.strikeDown(odin, 'Killed by monsters');
    expect(sagaState(town)).toBe(Saga.Fallen);
    run(town, 30);
    expect([odin.downedAt >= 0, odin.health, odin.position, town.time]).toEqual([true, 0, at, clock]);
    // Nothing is said of it: the sheet that ends the run tells it.
    expect(town.notices.length).toBe(notices);
    expect(child.health).toBeGreaterThan(0);
    // A save of a run that is over is still over.
    expect(sagaState(loadSavedTown(encodeTown(town)))).toBe(Saga.Fallen);
  });
});

describe('an older save', () => {
  it('loads into the defence: its places are gone, its people stand in the play area and the stream comes from beyond', () => {
    // Written when two dungeons stood damaged, one with its guardian and horde out.
    const text = gunzipSync(readFileSync(new URL('./fixtures/outdoor-siege-v25.goldfantasy.gz', import.meta.url))).toString(),
      town = loadSavedTown(text),
      map = town.world;
    expect(map.dungeons().some(sealable)).toBe(false);
    expect(town.sieges).toEqual([]);
    // What kept to the places is gone with them: no guardian, no horde of a place.
    expect(town.beasts.filter((m) => !m.raider && !m.giant())).toEqual([]);
    expect(sagaState(town)).toBe(Saga.Playing);
    const ours = town.folk.filter((p) => p.race === Race.God || isSprout(p));
    expect(ours.length).toBeGreaterThan(1);
    expect(ours.every((p) => inPlay(map, p.position))).toBe(true);
    expect(town.placed.every((b) => inPlay(map, b.center))).toBe(true);
    // It plays on: the stream sets out at once, coming out in the land beyond.
    const before = new Set(town.beasts.map((m) => m.id));
    run(town, 6);
    const fresh = town.beasts.filter((m) => m.raider && !before.has(m.id));
    expect(fresh.length).toBeGreaterThan(0);
    expect(fresh.every((m) => !inPlay(map, m.home))).toBe(true);
    expect(sagaState(town)).toBe(Saga.Playing);
  });
});
