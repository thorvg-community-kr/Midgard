// Read the live app for the same decisions a player makes from the map, the HUD and the telegraphs.
// Nothing in this module orders a unit, edits a town or activates a control.
import { roundOutlook } from '../../packages/engine/src/raid-rounds.ts';
import { isSprout, nextBirths, sproutRoom, sproutRoomLeft } from '../../packages/engine/src/sprouts.ts';
import { birthChoice, unitTypeOf } from '../../packages/engine/src/unit-types.ts';
import { birthShort } from '../../packages/engine/src/fighter-births.ts';
import { odinOf } from '../../packages/engine/src/odin-identity.ts';
import { perkOffer } from '../../packages/engine/src/odin-perks.ts';
import { playArea, inPlay } from '../../packages/engine/src/play-area.ts';
import { Structure, structureSpec } from '../../packages/engine/src/building-catalog.ts';
import { Building } from '../../packages/engine/src/town-models.ts';
import { Tool } from '../../packages/engine/src/game-tools.ts';
import { isPlayerBuilding } from '../../packages/engine/src/faction.ts';
import { buildingUnlock } from '../../packages/engine/src/settlement-progression.ts';
import { freehandRoad } from '../../packages/engine/src/road-network.ts';
import { nextHome, upgradeProblem } from '../../packages/engine/src/home-upgrade.ts';
import { treePosition } from '../../packages/engine/src/world-map.ts';
import { recentMerges } from '../../packages/engine/src/sprout-merge.ts';
import { sproutTier } from '../../packages/engine/src/sprout-merge.ts';
import { bossAfield, bossName } from '../../packages/engine/src/boss-raids.ts';
import { isSurtr, surtrLineRules } from '../../packages/engine/src/campaign-steps.ts';
import { liveMarks, insideShape, waysOut } from '../../packages/engine/src/danger-marks.ts';
import { foeShotsInFlight as foeShots } from '../../packages/engine/src/foe-strikes.ts';
import { CombatCue, MonsterRank } from '../../packages/engine/src/combat-events.ts';
import { foeSkillOf, FoeSkill } from '../../packages/engine/src/foe-skills.ts';
import { sagaState, Saga } from '../../packages/engine/src/gate-seals.ts';
import { distance, unproject } from '../../packages/engine/src/geometry.ts';
import { nearestLifeTree } from '../../apps/web/src/native/placement-mode.ts';
import { shownAct } from '../../apps/web/src/native/odin-controls.ts';
import { trainingCost, trainingRows } from '../../packages/engine/src/training-ground.ts';
import { deposit, position as mineralPosition } from '../../packages/engine/src/mining.ts';

const closeTo = (a, b) => distance(a, b);
export function observe() {
  const game = goldfantasy.app.gameSession.game,
    town = game.town,
    world = town.world;
  const area = playArea(world),
    camp = world.camp(),
    gate = area.entries[area.way].gate;
  const odin = odinOf(town),
    screen = (p) => game.toScreen(p);
  const visible = (p, margin = 35) =>
    p.x >= margin && p.y >= 90 && p.x < game.viewWidth - margin && p.y < game.viewHeight - 100;
  const delta = { x: gate.x - camp.x, y: gate.y - camp.y },
    gap = Math.hypot(delta.x, delta.y);
  const dir = { x: delta.x / gap, y: delta.y / gap };
  // Intercept the march before the giant can swing through the tents.
  const forward = Math.max(4.5, Math.min(7, gap * 0.68));
  const field = (forward, across) => ({
    x: camp.x + dir.x * forward - dir.y * across,
    y: camp.y + dir.y * forward + dir.x * across,
  });
  const clean = (p) => ({ x: p.x, y: p.y });
  const owned = () => town.placed.filter(isPlayerBuilding);
  const childKinds = new Map(),
    ranks = new Map(),
    merges = new Set();
  let serial = -1n,
    blow = -1n,
    lastLine = -100;
  const control = (id) => {
    const c = game.context.controls.find((c) => c.id === id && c.enabled);
    return c && { x: c.bounds.x + c.bounds.w / 2, y: c.bounds.y + c.bounds.h / 2 };
  };
  let events = [],
    damage = {};
  function snapshot(collect) {
    const round = roundOutlook(town),
      boss = bossAfield(town);
    const kids = town.folk.filter((p) => isSprout(p) && p.health > 0);
    const kinds = { worker: 0, warrior: 0, mage: 0, archer: 0 };
    for (const p of kids) {
      const k = unitTypeOf(p);
      childKinds.set(p.id, k);
      kinds[k]++;
    }
    const foes = town.beasts.filter((m) => m.raider && m.health > 0);
    for (const m of foes)
      if (!ranks.has(m.id))
        ranks.set(m.id, MonsterRank[m.rank] + '/' + (FoeSkill[foeSkillOf(town, m)] ?? 'basic'));
    for (const e of town.events) {
      if (e.serial <= serial) continue;
      serial = e.serial;
      if (e.cue === CombatCue.SproutLost)
        events.push({ type: 'loss', kind: childKinds.get(e.person), cause: e.text, at: e.at });
      if (
        e.cue === CombatCue.Telegraph &&
        e.creature === -1 &&
        boss &&
        isSurtr(boss) &&
        Math.abs(e.radius - surtrLineRules.radius) < 0.001 &&
        Math.abs(e.duration - surtrLineRules.windup) < 0.001 &&
        e.at > lastLine + 0.05 &&
        town.events.filter(
          (other) =>
            other.cue === e.cue &&
            other.creature === -1 &&
            other.at === e.at &&
            Math.abs(other.radius - e.radius) < 0.001,
        ).length >= surtrLineRules.marks
      ) {
        lastLine = e.at;
        events.push({ type: 'line', at: e.at, visible: visible(screen(e.position)) });
      }
    }
    for (const h of town.blows) {
      if (h.serial <= blow) continue;
      blow = h.serial;
      if (h.onPerson && h.damage > 0) {
        const who = h.person === odin.id ? 'Odin' : (childKinds.get(h.person) ?? 'ally');
        const nearest = foes.reduce(
          (m, f) => (!m || distance(h.from, f.position) < distance(h.from, m.position) ? f : m),
          null,
        );
        const hint =
          nearest && distance(nearest.position, h.from) < 1.4
            ? ranks.get(nearest.id) + ' (nearest origin)'
            : h.ranged
              ? 'ranged or pattern'
              : 'contact or pattern';
        const source = ranks.get(h.attacker) ?? ranks.get(h.creature) ?? hint;
        const key = who + ' ← ' + source;
        damage[key] = (damage[key] ?? 0) + h.damage;
      }
    }
    for (const m of recentMerges(town)) {
      const id = m.keeper + '/' + m.at;
      if (!m.absorbed.length || merges.has(id)) continue;
      merges.add(id);
      const p = town.person(m.keeper);
      events.push({ type: 'merge', tier: m.tier, kind: m.kind, visible: !!p && visible(screen(p.position)) });
    }
    const buildings = owned().map((b) => ({
      id: b.id,
      name: Structure[b.kind],
      built: b.built(),
      health: b.health,
      progress: b.progress,
      supplied: b.materials.limit(),
      door: clean(b.door()),
      at: clean(b.center),
      canUpgrade: b.built() && nextHome(b.kind) != null && !upgradeProblem(town, b),
    }));
    const controls = game.context.controls.filter((c) => c.enabled).map((c) => c.id);
    const offer = controls.some((id) => id.startsWith('perk-cards/')) ? perkOffer(town) : null;
    const threat = foes
      .map((m) => ({ at: m.position, distance: closeTo(m.position, odin.position) }))
      .sort((a, b) => a.distance - b.distance)[0];
    const marks = liveMarks(town, town.time);
    const danger = marks.find((m) => insideShape(m.shape, odin.position, 0.12));
    const escape =
      danger &&
      waysOut(danger.shape, odin.position, 0.85, odin.id)
        .map((p) => town.grid.nearestWalkable(p))
        .find((p) => inPlay(world, p) && !marks.some((m) => insideShape(m.shape, p, 0.15)));
    const shots = foeShots(town),
      incoming = shots.some((shot) => distance(odin.position, shot.to) < 1.25);
    const fighters = kids.filter((k) => unitTypeOf(k) !== 'worker');
    const front = fighters.length
      ? {
          x: fighters.reduce((v, p) => v + p.position.x, 0) / fighters.length,
          y: fighters.reduce((v, p) => v + p.position.y, 0) / fighters.length,
        }
      : field(forward, 0);
    const bossSupport = boss ? fighters.filter((p) => distance(p.position, boss.position) < 5).length : 0;
    let sidestep,
      bestStep = -Infinity;
    if (threat && threat.distance < 9)
      for (let i = 0; i < 16; i++) {
        const a = (i * Math.PI) / 8,
          p = { x: odin.position.x + Math.cos(a) * 2.8, y: odin.position.y + Math.sin(a) * 2.8 };
        if (!town.grid.walkable(p) || !inPlay(world, p) || marks.some((m) => insideShape(m.shape, p, 0.18)))
          continue;
        const gap = foes.reduce((v, m) => Math.min(v, distance(m.position, p)), 12);
        const cover = fighters.filter((k) => distance(k.position, p) < 3.8).length;
        const next = {
          x: odin.position.x + (p.x - odin.position.x) * 0.4,
          y: odin.position.y + (p.y - odin.position.y) * 0.4,
        };
        if (!town.grid.walkable(next) || marks.some((m) => insideShape(m.shape, next, 0.12))) continue;
        const shotGap = shots.reduce((v, h) => Math.min(v, distance(next, h.to)), 2);
        const score =
          1.7 * Math.min(5, gap) + Math.min(3, cover) * 0.55 - 0.38 * distance(p, front) + shotGap * 2.4;
        if (score > bestStep) {
          bestStep = score;
          sidestep = p;
        }
      }
    const tree = game.tool === Tool.Select && sproutRoomLeft(town) > 0 ? nearestLifeTree(town) : null;
    const stock = town.stock();
    const reportEvents = collect ? events : [],
      reportDamage = collect ? damage : {};
    if (collect) {
      events = [];
      damage = {};
    }
    const feet = screen(odin.position);
    return {
      time: town.time,
      round,
      end: Saga[sagaState(town)],
      ending: game.ending?.at ?? -1,
      paused: game.paused,
      speed: game.speed,
      zoom: game.camera.zoom,
      hp: odin.health,
      level: odin.level,
      odin: clean(odin.position),
      onScreen: feet.x >= 0 && feet.x < game.viewWidth && feet.y >= 0 && feet.y < game.viewHeight,
      kids: kids.length,
      kinds,
      tiers: kids.filter((p) => sproutTier(p) > 1).length,
      room: sproutRoom(town),
      left: sproutRoomLeft(town),
      wood: stock.wood,
      stone: stock.stone,
      kills: town.chronicle.monstersSlain,
      choice: birthChoice(town),
      short: birthShort(town, nextBirths(town), 'fighter'),
      giving: !!town.giving,
      tree: tree && clean(tree.at),
      boss: boss && {
        id: boss.id,
        name: bossName(town, boss),
        at: clean(boss.position),
        screen: screen(boss.position),
        hp: boss.health,
        visible: visible(screen(boss.position)),
      },
      near: threat?.distance ?? 999,
      evade: escape,
      incoming,
      sidestep,
      front,
      bossSupport,
      visibleFoes: foes.filter((m) => visible(screen(m.position))).length,
      buildings,
      roads: town.network.list.length,
      menu: game.globalCard,
      selected: game.selected,
      tool: Tool[game.tool],
      controls,
      offer: offer && { kind: offer.kind, ids: offer.cards.map((c) => c.id) },
      sets: ['roads', 'yards', 'stores', 'training', 'defence'].filter((s) =>
        town.told.includes('perk:set:' + s),
      ),
      trained: town.told.filter((s) => s.startsWith('train:')),
      gods: town.told.filter((s) => s.startsWith('aesir:') || s.startsWith('aesir-up:')),
      events: reportEvents,
      damage: reportDamage,
      camp,
      field: field(forward, 0),
      back: field(forward - 4, 1.4),
      guard: field(forward - 1.1, 0),
      treesBehind: field(forward - 1.7, 0),
    };
  }
  function plot(name) {
    const kind = Structure[name];
    if (!buildingUnlock(town, kind).available) return null;
    let anchor = name === 'Watchtower' ? field(forward - 1.5, 2.3) : camp;
    if (name === 'Quarry') {
      let nearest = Infinity;
      for (let y = Math.floor(camp.y) - 16; y <= camp.y + 16; y++)
        for (let x = Math.floor(camp.x) - 16; x <= camp.x + 16; x++) {
          if (!world.inside(x, y) || !deposit(world, x, y) || world.at(x, y).quarried) continue;
          const p = mineralPosition(x, y),
            d = distance(camp, p);
          if (d < nearest && inPlay(world, p) && visible(screen(p))) {
            nearest = d;
            anchor = p;
          }
        }
    }
    let best,
      score = Infinity;
    // Assess visible locations with the same site and walkability checks used by the placement preview.
    for (let r = 1.8; r <= 19; r += 0.75)
      for (let i = 0; i < 24; i++) {
        const angle = (i * Math.PI) / 12 + 0.21;
        const p = { x: anchor.x + r * Math.cos(angle), y: anchor.y + r * Math.sin(angle) };
        if (!visible(screen(p), 90)) continue;
        const { spot, check } = town.buildingSite(kind, p, 0);
        if (!check.ok) continue;
        const b = new Building(0, kind, spot.center, spot.angle, 0),
          foot = b.footprint();
        if (
          foot.contains(odin.position, 0.8) ||
          !town.grid.sharesLand(odin.position, town.grid.nearestWalkable(b.door()))
        )
          continue;
        const trees = town.world.at(Math.floor(p.x), Math.floor(p.y)).trees;
        const along = (p.x - camp.x) * dir.x + (p.y - camp.y) * dir.y;
        const weight = r + trees * 1.7 + (name === 'Watchtower' ? 0 : Math.max(0, along) * 1.4);
        if (weight < score) {
          score = weight;
          best = clean(spot.center);
        }
      }
    return best ?? null;
  }
  function road() {
    const home = owned().find((b) => b.kind === Structure.Tent || b.kind === Structure.Cottage);
    if (!home) return null;
    for (const length of [4, 3, 2.5])
      for (let i = 0; i < 24; i++) {
        const a = home.door(),
          theta = (i * Math.PI) / 12,
          b = { x: a.x + Math.cos(theta) * length, y: a.y + Math.sin(theta) * length };
        if (visible(screen(a)) && visible(screen(b)) && town.canBuildRoad(freehandRoad([a, b], 0.2)).ok)
          return [a, b];
      }
    return null;
  }
  function buildingPoint(id) {
    const b = town.building(id);
    if (!b) return null;
    const p = screen(b.center),
      z = game.camera.zoom;
    for (const up of [12, 20, 7, 29, 3, 36, -3])
      for (const side of [0, 7, -7, 13, -13]) {
        const at = { x: p.x + side * z, y: p.y - up * z };
        if (!visible(at) || game.context.controlAt(at.x, at.y)) continue;
        const hit = game.renderer.pick(at);
        if (hit?.kind === 'building' && hit.id === id) return at;
      }
    return null;
  }
  function foePoint(bossOnly) {
    const boss = bossAfield(town);
    const targets = bossOnly
      ? [boss]
      : town.beasts
          .filter((m) => m.raider && m.health > 0 && m.rank === MonsterRank.Spitter)
          .sort((a, b) => distance(a.position, odin.position) - distance(b.position, odin.position))
          .slice(0, 5);
    for (const m of targets) {
      if (!m || !visible(screen(m.position)) || distance(m.position, odin.position) > (bossOnly ? 15 : 7.5))
        continue;
      const p = screen(m.position),
        z = game.camera.zoom;
      for (const up of bossOnly ? [10, 18, 5, 28, 36, 45, 0] : [4, 7, 2, 11, 0])
        for (const side of [0, -3, 3, -7, 7]) {
          const at = { x: p.x + side * z, y: p.y - up * z };
          if (!visible(at) || game.context.controlAt(at.x, at.y)) continue;
          const hit = game.renderer.pick(at);
          if (hit?.kind === 'monster' && hit.id === m.id) return { point: at, id: m.id };
        }
    }
    return null;
  }
  function seekTree() {
    let best = null,
      gap = Infinity;
    for (let y = area.box.top; y <= area.box.bottom; y++)
      for (let x = area.box.left; x <= area.box.right; x++) {
        const n = world.at(x, y).trees;
        if (!n) continue;
        const p = treePosition(world, x, y, n - 1),
          d = distance(odin.position, p) + 0.28 * distance(camp, p);
        if (
          d >= gap ||
          !inPlay(world, p) ||
          !town.grid.sharesLand(odin.position, town.grid.nearestWalkable(p))
        )
          continue;
        best = p;
        gap = d;
      }
    return best;
  }
  function retreatGrove() {
    const foes = town.beasts.filter((m) => m.raider && m.health > 0);
    let place = null,
      best = Infinity;
    for (let y = area.box.top; y <= area.box.bottom; y++)
      for (let x = area.box.left; x <= area.box.right; x++) {
        const n = world.at(x, y).trees;
        if (!n) continue;
        const p = treePosition(world, x, y, n - 1),
          walk = distance(odin.position, p);
        if (walk < 2 || walk > 20 || !inPlay(world, p)) continue;
        const danger = foes.reduce((nearest, m) => Math.min(nearest, distance(m.position, p)), 10);
        const score = walk * 0.65 + distance(p, camp) * 0.17 + Math.max(0, 6.8 - danger) * 4;
        if (score < best && town.grid.sharesLand(odin.position, town.grid.nearestWalkable(p))) {
          best = score;
          place = p;
        }
      }
    return place;
  }
  function directKeys(p) {
    const dx = p.x - odin.position.x,
      dy = p.y - odin.position.y;
    let high = -Infinity,
      keys = [];
    for (const [x, y, k] of [
      [0, -1, ['w']],
      [1, -1, ['w', 'd']],
      [1, 0, ['d']],
      [1, 1, ['s', 'd']],
      [0, 1, ['s']],
      [-1, 1, ['s', 'a']],
      [-1, 0, ['a']],
      [-1, -1, ['a', 'w']],
    ]) {
      const v = unproject(x, y),
        dot = (v.x * dx + v.y * dy) / Math.hypot(v.x, v.y);
      if (dot > high) {
        high = dot;
        keys = k;
      }
    }
    return keys;
  }
  function keysTo(goal) {
    const path = town.grid.path(odin.position, town.grid.nearestWalkable(goal));
    return directKeys(path.find((at) => distance(odin.position, at) > 0.35) ?? goal);
  }
  function stroke(kind) {
    const rear = kind === 'warrior' ? 0 : 1.2,
      side = kind === 'mage' ? 1 : kind === 'archer' ? -1 : 0,
      span = kind === 'warrior' ? 2.5 : 1.9;
    return [field(forward - rear, side - span), field(forward - rear, side + span)];
  }
  const normalBeforeDawn = (dt) => {
    if (game.speed <= 1 || game.paused) return false;
    const r = roundOutlook(town);
    return r?.phase === 'night' && r.wait < Math.max(0.4, dt * 4);
  };
  const workAct = () => {
    const act = shownAct(game);
    return act && { kind: act.kind, id: act.id };
  };
  const training = () =>
    trainingRows(town)
      .filter((row) => row.id === 'units:blow' || row.id === 'units:health')
      .map((row) => ({ id: row.id, ...trainingCost(town, row) }));
  return {
    normalBeforeDawn,
    snapshot,
    control,
    screen,
    plot,
    road,
    stroke,
    keysTo,
    directKeys,
    seekTree,
    retreatGrove,
    buildingPoint,
    foePoint,
    workAct,
    training,
  };
}
