import { MonsterRank } from '../../engine/src/combat-events';
import { beginSproutShadows, endSproutShadows } from './sprout-ground-shadow';
import { foeWindup } from '../../engine/src/foe-strikes';
import { rushing } from '../../engine/src/raider-rush';
import { Family, familyOf, foeLook } from '../../engine/src/campaign-steps';
import { isOdin } from '../../engine/src/odin-identity';
import { isSprout } from '../../engine/src/sprouts';
import { beginSprouts, endSprouts, moveSprout } from './world-sprouts';
import { poseLyingOdin, poseOdin } from './world-odin';
import { cutShown, swingShown, swingTarget, targetPoint } from './swing-shown';
import { odinFacing, wayAlong } from './figure-facing';
import { OdinDoll } from './odin-figure';
import { smallUnitFps, unitAnimationFps, unitAnimationFrame } from './unit-animation';
// World agents: Odin, the tree children (world-sprouts.ts), monsters and animals, combat feedback and footprints.
import { Town } from '../../engine/src/town';
import { Agent, AgentKind, type Traffic } from '../../engine/src/traffic';
import {
  point,
  sub,
  distance,
  project,
  tileHalfHeight,
  tileHalfWidth,
} from '../../engine/src/geometry';
import { f32 as f, clamp, lround } from '../../engine/src/numeric';
import { Activity, type Hit, type Monster, type Person } from '../../engine/src/person';
import { lairBreed, lairKind, type CombatTown } from '../../engine/src/town-monsters';
import { liftOf } from '../../engine/src/kind-skills';
import { animalSpec } from '../../engine/src/wildlife';
import { structureSpec } from '../../engine/src/building-catalog';
import { activeWorkStroke } from '../../engine/src/work-stroke';
import { monsterAim } from '../../engine/src/monster-navigation';
import { monsterSize } from '../../engine/src/monster-size';
import { bossProps } from '../../engine/src/boss-patterns';
import { monsterFacing } from './monster-facing';
import { visibleBossMotion } from './boss-poses';
import { SceneNode, ShapeNode } from './paint';
import { registerPick } from './world-pick-registry';
import type { Sprite, WorldRendererState } from './world-renderer-state';
import { standingRow, registerDepth, cullAround, standsInView, viewRect, reachesView, type Reach } from './world-depth';
import { agentSprite, monsterParts } from './world-sprites';
import { animalBody, animalSprite, poseAnimal } from './wildlife-sprites';
import { dashing } from './dash-wake';
import { fallSeconds, monsterCard, monsterSteps, poseFallenMonster, poseMonster } from './monster-figures';
import { cardDensity, liftMonsterShadow, nextCardFrame } from './monster-cards';
import { footfall } from './footfall-dust';
import { CombatCue } from '../../engine/src/combat-events';
import { updateBuildingDamage } from './building-damage';
import { fallenRank, releaseBeast } from './combat-effects';
import { flingRules, flungAt, killFling, type Fling } from './kill-fling';
import { lunge, monsterHeight, monsterScale, poseRank, windupOf } from './monster-rank-look';
import { gateOrder } from '../../engine/src/gate-progression';
import { flinchHit, hitReaction, recoilSeconds } from './hit-response';
import { cryFlinches } from '../../engine/src/giant-cry';
import { momentSeconds } from './sprout-skeleton';
import { worldPhases } from './world-phases';
/** Pixels a lifted monster rises at its top: a tree child and a half. */
const liftHeight = 17;
const inSight = (s: WorldRendererState, p: { x: number; y: number }) => s.currentVisibility.sample(p) >= 119;
/** How far a monster's or an animal's drawing can reach round its foot: its height, a blow's lunge, a rearing. */
function beastReach(tall: number): Reach {
  return { half: tall * 1.3 + 12, above: tall * 1.4 + 12, below: tall * 0.4 + 8 };
}
function placeBeast(s: WorldRendererState, town: Town, sprite: Sprite, beast: Monster, reach: Reach): void {
  const foot = beast.position;
  registerDepth(sprite.paint, foot, `beast:${beast.id}`);
  cullAround(sprite.paint, foot, reach);
  const row = standingRow(town, foot, s.rows.length);
  if (row === sprite.row) return;
  if (sprite.row >= 0) s.rows[sprite.row].remove(sprite.paint);
  s.rows[row].add(sprite.paint);
  sprite.row = row;
}
/** Odin is his own doll (odin-figure.ts), placed, turned and posed from what the engine says he does. */
function moveOdin(
  s: WorldRendererState,
  town: Town,
  person: Person,
  seconds: number,
  view: ReturnType<typeof viewRect>,
  count: number,
  strike: Hit | undefined,
  wound: Hit | undefined,
): void {
  let figure = s.figures.get(person.id);
  if (!figure) {
    const doll = new OdinDoll();
    figure = { paint: doll.root, doll, row: -1, seen: false, last: point(-1, -1), stride: 0, facing: 1, striding: false };
    s.figures.set(person.id, figure);
  }
  figure.seen = true;
  const foot = person.position,
    crossing = person.crossingDoorway(),
    baseline = crossing ? person.entrance : foot,
    row = standingRow(town, baseline, count);
  if (row !== figure.row) {
    if (figure.row >= 0) s.rows[figure.row].remove(figure.paint);
    s.rows[row].add(figure.paint);
    figure.row = row;
  }
  registerDepth(figure.paint, baseline, `person:${person.id}`);
  cullAround(figure.paint, foot);
  // Out of sight or off the screen: keep the place he stands, pose nothing, draw nothing.
  if (!s.sceneView && (!inSight(s, foot) || !standsInView(s, view, foot))) {
    const at = project(foot.x, foot.y);
    figure.paint.transform([figure.facing, 0, at.x, 0, 1, at.y, 0, 0, 1]);
    figure.paint.opacity(0);
    figure.last = { ...foot };
    figure.striding = false;
    figure.shown = seconds;
    figure.animationFrame = undefined;
    figure.sampledAt = undefined;
    return;
  }
  const screen = project(foot.x, foot.y),
    // A blow or tool stroke keeps his feet and facing until the last key.
    swing = swingShown(person, town.clock()),
    work = !swing ? activeWorkStroke(person, town.clock()) : null,
    followingThrough = !!swing || (!!strike && town.clock() - strike.at < 0.25),
    fighting = !work && (person.activity === Activity.Fighting || followingThrough),
    fire = !work && !fighting && !person.ordered && !person.moving() && !town.odinDirection && !town.giving
      ? town.building(person.campfireRest) : null;
  let ahead = point();
  if (crossing) ahead = person.inside ? sub(person.threshold, person.entrance) : sub(person.entrance, person.threshold);
  else if (person.moving()) ahead = sub(person.path[0], person.position);
  else if (figure.last.x >= 0) ahead = sub(foot, figure.last);
  const outdoors = !s.sceneView && !person.inside && !crossing && person.downedAt < 0;
  // He turns to the one he kneels beside.
  const patient = person.activity === Activity.Tending ? town.person(person.target) : null;
  if (patient && !person.moving()) ahead = sub(patient.position, person.position);
  if (fighting && (!person.moving() || followingThrough)) {
    const foe = person.foe >= 0 ? town.creatureTarget(person.foe) : person.attackPerson >= 0 ? town.person(person.attackPerson) : null,
      at = swing ? targetPoint(swingTarget(town, swing)) : null;
    if (at) ahead = sub(at, person.position);
    else if (followingThrough && strike) ahead = sub(strike.to, person.position);
    else if (foe) ahead = sub(foe.position, person.position);
    else if (strike) ahead = sub(strike.to, person.position);
  }
  if (fire) ahead = sub(fire.center, foot);
  if (work) ahead = sub(work.aim, foot);
  const driving = !work && !swing;
  figure.facing = odinFacing(
    figure,
    driving ? (wayAlong(person.position, person.path) ?? town.odinDirection ?? null) : null,
    (driving && person.moving()) || Math.hypot(ahead.x, ahead.y) < 0.15 ? 0 : f(ahead.x - ahead.y) * tileHalfWidth,
    (fighting && followingThrough) || (!!work && figure.workStarted === work.start),
  );
  figure.workStarted = work?.start;
  const step = figure.last.x >= 0 ? distance(figure.last, foot) : 0;
  figure.stride = f(figure.stride + f(Math.min(1, step) * f(5.5)));
  figure.last = { ...foot };
  const steering = !!town.odinDirection && person.activity === Activity.Moving,
    striding = !s.sceneView && driving && (person.moving() || steering || crossing);
  const { dx, dy, tint } = hitReaction(town.clock(), outdoors && !s.reducedMotion ? wound : undefined);
  figure.doll.figure.shaded(figure.paint.shade ? undefined : tint);
  figure.paint.transform([figure.facing, 0, screen.x + dx, 0, 1, screen.y + dy, 0, 0, 1]);
  const elapsed = figure.shown === undefined ? 0 : clamp(seconds - figure.shown, 0, 0.1);
  figure.shown = seconds;
  figure.striding = striding;
  const steps = Math.floor(figure.stride / Math.PI);
  footfall(s, town, figure, {
    id: person.id, odin: true, foot, steps, walking: striding && !person.inside, running: false, size: 1.7,
    dx: (steps % 2 ? 2.6 : -2.6) * figure.facing, dy: 0.5, now: town.clock(),
  }, s.sprouts.size + s.beasts.size);
  figure.sitting = s.reducedMotion ? Number(!!fire) : clamp((figure.sitting ?? 0) + elapsed * (fire ? 1 / 0.32 : -1 / 0.22), 0, 1);
  figure.paint.opacity(!s.sceneView && !inSight(s, foot) ? 0 : lround(f(255 * person.visibility())));
  registerPick(figure.paint, {
    ref: { kind: 'person', id: person.id },
    body: [figure.doll.figure],
    foot: { ...foot },
    ellipse: { rx: 6, ry: 2.6 },
    // Up to the health bar, or the bleed-out ring over a downed body.
    stand: { above: person.downedAt >= 0 ? 26 : 38, below: 2.6, half: 9 },
  });
  const down = !s.sceneView && (person.downedAt ?? -1) >= 0,
    lying = clamp((figure.lying ?? (down ? 1 : 0)) + (down ? 1 : -1) * elapsed * 2.6, 0, 1);
  figure.lying = lying;
  const frame = unitAnimationFrame(seconds, person.id);
  if (figure.animationFrame === frame) return;
  figure.animationFrame = frame;
  const cut = swing ? null : cutShown(person, town.clock()),
    target = swing || cut ? swingTarget(town, (swing ?? cut)!) : null,
    foe = person.foe >= 0 ? town.creatureTarget(person.foe) : person.attackPerson >= 0 ? town.person(person.attackPerson) : null;
  const turn = poseOdin(town, person, figure, figure.doll, {
    seconds,
    striding,
    fighting: fighting && !s.sceneView,
    strike: s.sceneView ? undefined : strike,
    aim: targetPoint(target) ?? (foe ? foe.position : strike ? strike.to : null),
    lying: lying * lying,
    sitting: figure.sitting,
    work,
    // The ending's cheer: Gungnir goes up, pumped once more a little after (`odinRaise`).
    raise: s.cheer < 0 || s.reducedMotion || !town.peace ? 0 : Math.min(1, s.cheer / 0.35) * (1 - 0.25 * Math.max(0, Math.sin(Math.max(0, s.cheer - 0.6) * 4.2))),
  });
  if (turn && turn !== figure.facing) {
    figure.facing = odinFacing(figure, null, turn * tileHalfWidth, false);
    figure.paint.transform([turn, 0, screen.x + dx, 0, 1, screen.y + dy, 0, 0, 1]);
  }
}
// Keep the legacy traffic argument for reference callers; only real simulated actors are drawn.
/** A monster that comes to rest mid-stride finishes the step it is in: for at most `most` seconds, at no less than
 * `least` tiles a frame of stride (`settling`, per figure: when it last walked, how fast, and its footfalls then). */
const settleRules = { most: 0.25, least: 0.012 };
const settling = new WeakMap<object, { at: number; rate: number; steps: number }>();
/** A rushing raider's speed wisps take its family's tone, so a horde's rush reads as one wave. */
const familyWisp: Record<Family, string> = { [Family.Thought]: 'rime', [Family.Frost]: 'limewash', [Family.Fire]: 'ash' };
export function moveAgents(
  s: WorldRendererState,
  town: Town,
  _traffic: Traffic,
  seconds: number,
  _selected: readonly number[],
): void {
  const count = s.rows.length;
  const strikes = new Map<number, Hit>();
  const wounds = new Map<number, Hit>();
  for (const hit of town.hits()) {
    if (hit.onPerson && hit.person >= 0 && !hit.blocked && town.clock() - hit.at < recoilSeconds) wounds.set(hit.person, hit);
    const attacker = hit.attacker ?? (!hit.onPerson ? hit.person : -1);
    if (attacker >= 0) strikes.set(attacker, hit);
  }
  // Thrown by a giant's cry: a flinch (the struck pose and the kick, no flash), unless a real blow is newer.
  if (!s.reducedMotion) for (const [id, f] of cryFlinches(town)) {
    const age = town.clock() - f.at;
    if (age < 0 || age >= momentSeconds.struck || (wounds.get(id)?.at ?? -1) >= f.at) continue;
    wounds.set(id, flinchHit(id, f.at, f.from, f.to));
  }
  const view = viewRect(s);
  for (const figure of s.figures.values()) figure.seen = false;
  beginSprouts(s);
  beginSproutShadows(s);
  // Besides the tree children only Odin stands in the world.
  for (const person of town.people()) {
    if (isSprout(person))
      moveSprout(s, town, person, seconds, view, count, strikes.get(person.id), s.reducedMotion ? undefined : wounds.get(person.id));
    else if (isOdin(person)) moveOdin(s, town, person, seconds, view, count, strikes.get(person.id), wounds.get(person.id));
  }
  endSprouts(s, town);
  endSproutShadows(s);
  for (const [id, figure] of s.figures) {
    if (figure.seen) continue;
    // Struck down for good, he lies where he fell for a breath and fades from the field.
    const record = town.fallen?.find((fallen) => fallen.id === id),
      age = record ? town.clock() - record.at : -1;
    if (age >= 0 && age < 2.4) {
      figure.lying = Math.max(figure.lying ?? 0, clamp(age / 0.4, 0, 1));
      const frame = unitAnimationFrame(seconds, id);
      if (figure.animationFrame !== frame) {
        figure.animationFrame = frame;
        poseLyingOdin(figure, figure.lying * figure.lying);
      }
      figure.paint.opacity(lround(f(255 * clamp((2.4 - age) / 0.9, 0, 1))));
      continue;
    }
    if (figure.row >= 0) s.rows[figure.row].remove(figure.paint);
    s.figures.delete(id);
  }
  worldPhases.mark?.('people');
  for (const sprite of s.beasts.values()) sprite.seen = false;
  // A horde is posed on fewer frames a second, so its size never sets the frame rate.
  const horde = town.monsters().length,
    smallFps = s.editorView ? unitAnimationFps : smallUnitFps(s.view.zoom),
    crowdHold = horde > 90 ? 3 : horde > 40 ? 2 : 1;
  nextCardFrame();
  for (const group of [town.monsters(), town.wildlife()])
    for (const beast of group) {
      let sprite = s.beasts.get(beast.id);
      if (!sprite) {
        const look = new Agent(beast.id, AgentKind.Monster);
        sprite = {
          paint:
            beast.animal !== null && beast.animal !== undefined
              ? animalSprite(beast.animal)
              : agentSprite(look, lairKind(town.map(), beast), beast.rank,
                  beast.rank === MonsterRank.Guardian && gateOrder(town).at(-1) === beast.lair, foeLook(town, beast)),
          row: -1,
          seen: false,
        };
        s.beasts.set(beast.id, sprite);
      }
      sprite.seen = true;
      const fps = beast.rank === MonsterRank.Guardian ? unitAnimationFps : smallFps,
        frame = unitAnimationFrame(seconds, beast.id, fps),
        sampleDue = sprite.animationFrame !== frame || sprite.animationFps !== fps || sprite.reducedMotion !== s.reducedMotion,
        visible = inSight(s, beast.position);
      if (fps < unitAnimationFps && !sampleDue && sprite.reach) {
        const at = beast.position,
          unseen = !s.sceneView && (!visible || !reachesView(s, view, at, sprite.reach));
        if (unseen && sprite.unseen) continue;
        const foot = sprite.pick?.foot;
        if (!unseen && !sprite.unseen && sprite.row >= 0 && foot) {
          // Carry the held drawing and its contact offset along with the interpolated position.
          if (foot.x !== at.x || foot.y !== at.y) {
            const from = project(foot.x, foot.y), to = project(at.x, at.y),
              matrix = sprite.paint.matrix;
            placeBeast(s, town, sprite, beast, sprite.reach);
            sprite.paint.translate(matrix[2] + (to.x - from.x), matrix[5] + (to.y - from.y));
            foot.x = at.x;
            foot.y = at.y;
          }
          continue;
        }
      }
      const rig = monsterParts(sprite.paint),
        size = monsterSize(town, beast),
        scale = monsterScale(town, beast, size),
        height = beast.animal == null ? monsterHeight(town, beast, s, scale[1]) : animalSpec(beast.animal).height,
        drawnReach = beastReach(height);
      // Out of sight or off the screen: switched off, unposed and unsorted. Its facing and stride go on, so it
      // steps into view placed and posed as if it had been watched all along.
      const unseen = !s.sceneView && (!visible || !reachesView(s, view, beast.position, drawnReach));
      const due = sampleDue || sprite.unseen !== unseen;
      sprite.animationFrame = frame;
      sprite.animationFps = fps;
      sprite.unseen = unseen;
      sprite.reach = drawnReach;
      sprite.reducedMotion = s.reducedMotion;
      if (unseen) {
        if (sprite.paint.alpha) sprite.paint.opacity(0);
      } else placeBeast(s, town, sprite, beast, drawnReach);
      const screen = project(beast.position.x, beast.position.y);
      let facing = rig?.facing ?? (sprite.paint.matrix[0] < 0 ? -1 : 1);
      const moved = rig && rig.last.x >= 0 ? sub(beast.position, rig.last) : point();
      // A monster faces what it strikes or stands against, however the crowd jostles it, and turns only for a clear
      // walk the other way; a shove is no step (monster-facing.ts).
      const action = rig && !s.sceneView && beast.rank === MonsterRank.Guardian ? visibleBossMotion(beast, town.clock()) : undefined;
      const drawn = rig
        ? monsterFacing(rig, beast, town.clock(), s.sceneView || action ? null : monsterAim(town, beast), action?.heading)
        : null;
      const walking = drawn ? drawn.walking : beast.path.length > 0 || Math.hypot(moved.x, moved.y) > 0.0001;
      let blow = -1,
        legs = walking;
      if (rig) {
        if (!unseen) rig.body.transform([1, 0, 0, 0, 1, 0, 0, 0, 1]);
        const period = beast.swingAt >= 0 ? Math.max(0.2, beast.ready - beast.swingAt)
          : lairBreed(town.map(), beast).pause;
        // The engine stamps each blow or spit; the cycle runs from that contact to the next.
        const winding = action || s.sceneView ? undefined : foeWindup(town as never, beast);
        // A melee blow winding up draws back to its contact (`foe-strikes.ts`); the dart is stamped there.
        if (winding) {
          const was = beast.swingAt >= 0 && winding.start - beast.swingAt < 1.4;
          blow = was ? 1 : 0.72 + 0.28 * Math.min(1, (town.clock() - winding.start) / Math.max(1e-3, winding.contact - winding.start));
        } else if (!action && !s.sceneView && beast.swingAt >= 0 && town.clock() - beast.swingAt < period) {
          blow = (town.clock() - beast.swingAt) / period;
        } else if (!action && !walking && !s.sceneView) {
          const hitAt = beast.ready - period;
          // A ready timestamp can also schedule roaming. Require its actual damage event.
          const hit = town
            .hits()
            .find(
              (hit) =>
                hit.onPerson && Math.abs(hit.at - hitAt) < 0.002 && distance(hit.from, beast.position) < 0.03,
            );
          if (hit && town.clock() >= hit.at && town.clock() < beast.ready) {
            const toward = sub(hit.to, beast.position);
            if (Math.abs(toward.x - toward.y) > 2 / tileHalfWidth) rig.facing = toward.x - toward.y < 0 ? -1 : 1;
            blow = (town.clock() - hit.at) / period;
          }
        }
        // A gait's frames a tile were set for the art at the size it was drawn beside residents: shrunk among tree
        // children it takes shorter steps, so more of them a tile, or its feet glide (the user, 2026-12-02: "as if
        // sliding"). Never fewer than before.
        const stride = Math.hypot(moved.x, moved.y) / Math.min(1, Math.max(0.4, size)),
          // Match the support sole to the projected ground. A vertical path still needs a visible gait.
          groundAdvance = Math.max(Math.abs(moved.x - moved.y) * tileHalfWidth,
            Math.abs(moved.x + moved.y) * tileHalfHeight * .55) / (s.sceneView ? 1 : scale[0]),
          windup = s.sceneView ? null : windupOf(town, beast),
          settle = settling.get(rig.body),
          // Come to rest mid-stride, it finishes the step it is in, its foot set down, before it stands.
          settles = !walking && !action && blow < 0 && windup === null && !!settle && town.clock() - settle.at < settleRules.most &&
            monsterSteps(rig.body) === settle.steps;
        legs = walking || settles;
        poseMonster(rig.body, {
          walking: legs,
          running: walking && rushing(beast),
          moved: settles ? Math.max(settle!.rate, settleRules.least) : stride,
          groundAdvance: settles ? undefined : groundAdvance,
          blow,
          windup,
          boss: action,
          carryingTree: beast.rank === MonsterRank.Guardian && bossProps(beast)?.held?.item === 'tree',
          emerged: s.sceneView || beast.bornAt < 0 ? -1 : town.clock() - beast.bornAt,
          clock: town.clock(),
          hold: crowdHold,
          unseen,
          reducedMotion: s.reducedMotion,
        }, seconds, fps);
        if (walking) settling.set(rig.body, { at: town.clock(), rate: stride, steps: monsterSteps(rig.body) });
        else if (!settles) settling.delete(rig.body);
        facing = rig.facing;
      }
      if (unseen) continue;
      // A dash's footfall dust is its wake's (`dash-wake.ts`).
      if (rig && beast.rank !== MonsterRank.Den && !dashing(s, beast.id, town.clock())) {
        const steps = monsterSteps(rig.body),
          size = Math.max(0.8, Math.min(beast.rank === MonsterRank.Guardian ? 5 : 3, height / 14));
        footfall(s, town, rig, {
          id: beast.id + 0x40000, foot: beast.position, steps, walking: legs && blow < 0, running: beast.rank === MonsterRank.Swarmer,
          sprint: rushing(beast), wisp: beast.raider ? familyWisp[familyOf(town, beast)] : undefined,
          size, dx: (steps % 2 ? 2.2 : -2.2) * size * facing, dy: 0.5, now: town.clock(),
        }, s.sprouts.size + s.beasts.size);
      }
      const attackAge = beast.swingAt < 0 ? Infinity : town.clock() - beast.swingAt;
      if (!rig) {
        // An animal (no rig) turns the way it goes, or toward what it just struck.
        const ahead = beast.swingHeading && attackAge < 0.35 ? beast.swingHeading : beast.path.length ? sub(beast.path[0], beast.position) : moved;
        if (Math.abs(ahead.x - ahead.y) > 0.0001) facing = ahead.x - ahead.y < 0 ? -1 : 1;
      }
      // A sleeping animal breathes from the ground up in its lying pose.
      const asleep = town.animalAsleep(beast),
        lying = asleep ? f(1 + 0.03 * Math.sin(town.clock() * 1.6 + beast.id)) : 1;
      if (!rig && due) poseAnimal(sprite.paint, asleep, walking, town.clock(), beast.id, facing, attackAge);
      // Rank size, a blow's recoil and a wind-up's rear, over the pose above.
      const rank = s.sceneView
        ? { sx: 1, sy: 1, dx: 0, dy: 0 }
        : poseRank(town, beast, sprite.paint, rig?.body, s.reducedMotion, scale, !!action);
      // A horde seen from afar is drawn as pictures of its poses: one quad a monster (`monster-cards.ts`).
      if (rig)
        monsterCard(rig.body, !s.sceneView && crowdHold > 1 && beast.rank !== MonsterRank.Guardian &&
          beast.rank !== MonsterRank.Den && !sprite.paint.shade ? cardDensity(s.view.zoom * rank.sy) : 0);
      const reach = s.sceneView || s.reducedMotion || beast.rank === MonsterRank.Den ? 0 : lunge(blow) * 5 * size,
        // Lifted by a merged maul warrior's rising blow (`kind-skills.ts`), it is drawn up in the air until it falls.
        lifted = liftOf(town as unknown as CombatTown, beast) * liftHeight;
      sprite.paint.transform([
        facing * rank.sx,
        0,
        screen.x + rank.dx + facing * reach,
        0,
        lying * rank.sy,
        screen.y + rank.dy - lifted,
        0,
        0,
        1,
      ]);
      sprite.paint.opacity(visible ? 255 : 0);
      // A leaping or lifted body leaves its oval on the ground, smaller and fainter with the height.
      if (rig) liftMonsterShadow(rig.body, (rank.air ?? 0) + lifted, lying * rank.sy, height);
      // Kept and refreshed in place: a horde made a dozen small objects a monster every frame.
      const kind = beast.animal == null ? 'monster' : 'animal',
        pick = (sprite.pick ??= { ref: { kind, id: beast.id }, body: [], foot: { x: 0, y: 0 }, ellipse: { rx: 0, ry: 0 }, stand: { above: 0, below: 0, half: 0 } });
      pick.ref!.kind = kind;
      pick.ref!.id = beast.id;
      pick.body = rig ? (pick.body[0] === rig.body && pick.body.length === 1 ? pick.body : [rig.body]) : animalBody(sprite.paint);
      pick.foot.x = beast.position.x;
      pick.foot.y = beast.position.y;
      pick.ellipse!.rx = 9 * rank.sx;
      pick.ellipse!.ry = 3.5 * rank.sy;
      pick.stand!.above = beast.animal == null ? height + 8 : height;
      pick.stand!.below = 3.5 * size;
      pick.stand!.half = 9 * size;
      registerPick(sprite.paint, pick);
    }
  for (const [id, sprite] of s.beasts) {
    if (sprite.seen) continue;
    // A slain monster crumples where it stood; a guardian breaks apart instead. Either way the body is
    // kept in its row until it is done.
    if (!fellMonster(s, town, id, sprite, seconds, smallFps) && !releaseBeast(s, town, id, sprite) && sprite.row >= 0)
      s.rows[sprite.row].remove(sprite.paint);
    s.beasts.delete(id);
  }
  poseFallen(s, town, crowdHold > 1, seconds, smallFps);
}
interface FallenBeast {
  id: number;
  paint: SceneNode;
  body: SceneNode;
  row: number;
  at: number;
  animationFrame?: number;
  animationFps?: number;
  /** Thrown by a heavy blow (`kill-fling.ts`): the body's matrix as it fell, and its throw. */
  base?: number[];
  fling?: Fling;
}
const fallen = new WeakMap<WorldRendererState, FallenBeast[]>();
/** Keeps a slain monster's sprite to play its fall; false when it simply left or does not fall. */
function fellMonster(
  s: WorldRendererState,
  town: Town,
  id: number,
  sprite: { paint: SceneNode; row: number },
  seconds: number,
  fps: number,
): boolean {
  const rig = monsterParts(sprite.paint);
  if (s.sceneView || !rig || sprite.row < 0 || !sprite.paint.alpha) return false;
  const now = town.clock(),
    kill = town.combatEvents().find((e) => e.cue === CombatCue.Kill && e.creature === id && now - e.at < 1);
  if (!kill || !poseFallenMonster(rig.body, now - kill.at, seconds, fps)) return false;
  let list = fallen.get(s);
  if (!list) fallen.set(s, (list = []));
  const fling = s.reducedMotion ? null : killFling(town, kill, fallenRank(s, id));
  // Its ground shadow would turn with it: a thrown body leaves it behind.
  if (fling) rig.shadow.opacity(0);
  list.push({ id, paint: sprite.paint, body: rig.body, row: sprite.row, at: kill.at, ...(fling ? { fling, base: [...sprite.paint.matrix] } : {}) });
  return true;
}
/** Plays every kept fall, fades the body out as it settles and lets it go. */
function poseFallen(s: WorldRendererState, town: Town, crowd: boolean, seconds: number, fps: number): void {
  const list = fallen.get(s);
  if (!list?.length) return;
  const now = town.clock();
  fallen.set(
    s,
    list.filter((beast) => {
      const age = now - beast.at,
        fling = beast.fling,
        life = fling ? fling.lands - beast.at + flingRules.vanish : fallSeconds;
      if (age >= 0 && age < life) {
        if (fling) throwBody(beast, fling, now);
        // A thrown body crumples over its flight, after the blow's stop.
        const shown = fling ? Math.min(fallSeconds - 1e-3, ((now - fling.from) / (fling.lands - fling.from + flingRules.vanish)) * fallSeconds) : age;
        const frame = unitAnimationFrame(seconds, beast.id, fps);
        if (beast.animationFrame === frame && beast.animationFps === fps) return true;
        beast.animationFrame = frame;
        beast.animationFps = fps;
        poseFallenMonster(beast.body, Math.max(0, shown), seconds, fps);
        monsterCard(beast.body, crowd && !beast.paint.shade ? cardDensity(s.view.zoom * Math.abs(beast.paint.matrix[4])) : 0);
        beast.paint.opacity(lround(f(255 * clamp(fling ? (fling.lands + flingRules.vanish - now) / flingRules.vanish : (fallSeconds - age) / 0.2, 0, 1))));
        return true;
      }
      s.rows[beast.row]?.remove(beast.paint);
      return false;
    }),
  );
}
/** Draws a thrown body along its arc, turned about its middle. */
function throwBody(beast: FallenBeast, fling: Fling, now: number): void {
  const m = beast.base!,
    { x, y, angle } = flungAt(fling, now),
    c = Math.cos(angle),
    sn = Math.sin(angle),
    half = 9 * Math.abs(m[4]);
  beast.paint.transform([c * m[0], -sn * m[4], m[2] + x - sn * half, sn * m[0], c * m[4], m[5] + y - half + c * half, 0, 0, 1]);
}
export function markDamage(s: WorldRendererState, town: Town): void {
  updateBuildingDamage(s, town);
  if (!s.damageBack) {
    s.damageBack = new ShapeNode();
    s.damageLeft = new ShapeNode();
    s.combat.add(s.damageBack).add(s.damageLeft);
  }
  s.damageBack.reset();
  s.damageLeft!.reset();
  const view = viewRect(s);
  for (const item of town.buildings()) {
    if (!item.built() || item.health >= 1 || !inSight(s, item.center)) continue;
    const top = project(item.center.x, item.center.y),
      width = f(22 + f(8 * structureSpec(item.kind).size)),
      y = f(f(top.y - 34) - f(10 * structureSpec(item.kind).size));
    // A bar off the screen is not drawn.
    if (s.viewWidth > 0 && (top.x + width / 2 + 1 < view.x || top.x - width / 2 - 1 > view.x + view.w || y + 4 < view.y || y - 1 > view.y + view.h))
      continue;
    s.damageBack.appendRect(f(f(top.x - f(width / 2)) - 1), f(y - 1), f(width + 2), 5, f(1.5), f(1.5));
    s.damageLeft!.appendRect(f(top.x - f(width / 2)), y, f(width * Math.max(0, item.health)), 3, 1, 1);
  }
  s.damageBack.fill(34, 28, 36, 215);
  s.damageLeft!.fill(191, 91, 50);
}
