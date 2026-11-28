// Odin's skills as the player sees them, from Codex's traced sheet: Gungnir's flight (a standing piece sorted
// with the world), the call's front (a ground mark under every figure) and the roots (standing at each held
// enemy's feet). They have their own nodes and are never counted against the crowd's effects.
import { project, tileHalfWidth, type Point } from '../../engine/src/geometry';
import { odinCasts, odinSkillRules, type OdinCast } from '../../engine/src/odin-skills';
import type { Town } from '../../engine/src/town';
import { Rect } from '../../native-ui/src/types';
import { DepthSlot, inFront } from './combat-depth';
import { ease, onView, unit } from './combat-paint';
import { spearMark } from './crowd-blows';
import { fightShape, inkOf } from './fight-shapes';
import { monsterHeight } from './monster-rank-look';
import { SceneNode, type ShapeNode } from './paint';
import type { WorldRendererState } from './world-renderer-state';

export const skillLook = {
  /** Screen pixels to a pixel of the traced sheet, where Odin stands about 95 pixels tall. */
  scale: 0.46,
  /** The spear flies at the height of his hand. */
  hand: 17,
  /** The traced spear from the point of its head to the end of its shaft, in sheet pixels. */
  spearLength: 103,
  /** The traced front from Odin's boots to its far tip. */
  frontLength: 212,
  /** The front thins away in this time once it has crossed the radius. */
  frontClears: 0.2,
  /** The traced enemy the roots were drawn round is this tall. */
  rootEnemy: 25,
  /** Roots drawn at once. */
  holds: 18,
  stub: 0.35,
};
interface SpearFx {
  slot: DepthSlot;
  spear: SceneNode;
  wake: ShapeNode;
  /** Strikes whose mark has been thrown. */
  marked: Set<number>;
}
interface CallFx {
  node: SceneNode;
  angle: number;
}
interface RootFx {
  ground: SceneNode;
  knuckles: SceneNode[];
  stub: SceneNode;
  holds: { creature: number; slot: DepthSlot; node: SceneNode; at: Point; size: number; flip: number; sinksAt: number }[];
}
interface CastFx {
  cast: OdinCast;
  spear?: SpearFx;
  call?: CallFx;
  roots?: RootFx;
}
interface SkillFxState {
  town: Town;
  next: number;
  live: CastFx[];
}
const states = new WeakMap<WorldRendererState, SkillFxState>();
/** Casts being drawn now, for tests. */
export const odinSkillEffectsOf = (s: WorldRendererState): readonly OdinCast[] => states.get(s)?.live.map((fx) => fx.cast) ?? [];

function retire(s: WorldRendererState, fx: CastFx): void {
  fx.spear?.slot.detach();
  if (fx.call) s.combatGround.remove(fx.call.node);
  if (fx.roots) {
    s.combatGround.remove(fx.roots.ground);
    for (const hold of fx.roots.holds) hold.slot.detach();
  }
}
const group = (...shapes: ShapeNode[]): SceneNode => {
  const node = new SceneNode();
  for (const shape of shapes) node.add(shape);
  return node;
};
/** The way the call's front opens, as an angle on the ground seen from above: toward the fight. */
function callWay(town: Town, cast: OdinCast): number {
  let x = 0,
    y = 0,
    count = 0;
  for (const m of town.monsters()) {
    if (m.health <= 0 || m.insideLair || Math.hypot(m.position.x - cast.from.x, m.position.y - cast.from.y) > 14) continue;
    x += m.position.x;
    y += m.position.y;
    ++count;
  }
  if (!count) return 0;
  const a = project(cast.from.x, cast.from.y),
    b = project(x / count, y / count);
  // Screen heights are half the ground's: undo that to turn the front on the ground itself.
  return Math.atan2((b.y - a.y) * 2, b.x - a.x || 1e-6);
}
function begin(s: WorldRendererState, town: Town, cast: OdinCast): CastFx {
  const k = skillLook.scale,
    fx: CastFx = { cast };
  if (cast.skill === 'gungnir') {
    const wake = fightShape('spearShaft', k, inkOf('glass.shade')),
      spear = group(fightShape('spearShaft', k), fightShape('spearHeadShade', k), fightShape('spearHead', k)),
      slot = new DepthSlot(`gungnir:${cast.serial}`);
    slot.node.add(wake).add(spear);
    fx.spear = { slot, spear, wake, marked: new Set() };
  } else if (cast.skill === 'call') {
    const node = group(fightShape('callFront', 1), fightShape('callFrontShade', 1));
    node.opacity(0);
    s.combatGround.add(node);
    fx.call = { node, angle: callWay(town, cast) };
  } else {
    const ground = new SceneNode(),
      earth = inkOf('wild.shade'),
      knuckles = [0, 1].map(() => group(fightShape('knucklePale', k, earth), fightShape('knuckleLit', k, inkOf('glass.shade')))),
      stub = group(fightShape('stubPale', k), fightShape('stubLit', k));
    for (const node of [...knuckles, stub]) {
      node.opacity(0);
      ground.add(node);
    }
    s.combatGround.add(ground);
    fx.roots = {
      ground,
      knuckles,
      stub,
      holds: cast.held.slice(0, skillLook.holds).map((hold) => {
        const beast = town.creature(hold.creature),
          size = Math.max(0.3, Math.min(1.7, (beast ? monsterHeight(town, beast, s) : 12) / skillLook.rootEnemy)),
          node = group(fightShape('rootDark', size), fightShape('rootLit', size));
        const slot = new DepthSlot(`root:${cast.serial}:${hold.creature}`);
        slot.node.add(node);
        return { creature: hold.creature, slot, node, at: hold.at, size, flip: hold.creature % 2 ? -1 : 1, sinksAt: hold.until };
      }),
    };
  }
  return fx;
}
function poseSpear(s: WorldRendererState, town: Town, fx: SpearFx, cast: OdinCast, now: number): boolean {
  if (now >= cast.ends) return false;
  const a = project(cast.from.x, cast.from.y),
    b = project(cast.to.x, cast.to.y),
    length = Math.hypot(b.x - a.x, b.y - a.y) || 1,
    out = now < cast.turns,
    // Out at one speed; back along the same lane, quicker.
    share = out ? unit((now - cast.at) / Math.max(1e-3, cast.turns - cast.at)) : 1 - ease.in(unit((now - cast.turns) / Math.max(1e-3, cast.ends - cast.turns))),
    angle = Math.atan2(b.y - a.y, b.x - a.x || 1e-6),
    cos = Math.cos(angle),
    sin = Math.sin(angle),
    spear = skillLook.spearLength * skillLook.scale,
    // The point of the head leads on the way out; on the way back the shaft comes to his hand, the point reversed.
    reach = out ? Math.max(spear, share * length) : share * length,
    x = a.x + cos * reach,
    y = a.y + sin * reach - skillLook.hand;
  fx.spear.transform(out ? [cos, -sin, x, sin, cos, y, 0, 0, 1] : [-cos, sin, x - cos * spear, -sin, -cos, y - sin * spear, 0, 0, 1]);
  // One tapered wake from his hand to the spear; it thins away as the spear comes back and ends at the hand.
  const stretch = Math.max(1, reach / spear),
    thin = out ? 1.5 : 1.5 * share;
  fx.wake.transform([cos * stretch, -sin * thin, x, sin * stretch, cos * thin, y, 0, 0, 1]);
  fx.wake.opacity(out || share > 0.05 ? 255 : 0);
  const head = { x: cast.from.x + (cast.to.x - cast.from.x) * (reach / length), y: cast.from.y + (cast.to.y - cast.from.y) * (reach / length) };
  fx.slot.place(
    s,
    inFront(head, 0.2),
    new Rect(Math.min(a.x, b.x) - 60, Math.min(a.y, b.y) - 60 - skillLook.hand, Math.abs(b.x - a.x) + 120, Math.abs(b.y - a.y) + 120),
  );
  cast.struck.forEach((strike, i) => {
    if (!strike.landed || fx.marked.has(i)) return;
    fx.marked.add(i);
    const beast = town.creature(strike.creature);
    spearMark(s, town, strike.to, cast.from, beast ? monsterHeight(town, beast, s) * 0.7 : 9, cast.serial * 31 + i, strike.at);
  });
  return true;
}
function poseCall(fx: CallFx, cast: OdinCast, now: number): boolean {
  const rules = odinSkillRules.call,
    age = now - cast.at,
    clear = (age - rules.front) / skillLook.frontClears;
  if (clear >= 1) return false;
  const at = project(cast.from.x, cast.from.y),
    full = (cast.radius * tileHalfWidth * Math.SQRT2) / skillLook.frontLength,
    k = full * (0.1 + 0.9 * ease.out(unit(age / rules.front))),
    // Past the radius the front stays where it is and thins across until the ground is clear.
    across = clear > 0 ? 1 - ease.in(clear) : 1,
    cos = Math.cos(fx.angle),
    sin = Math.sin(fx.angle);
  // Scaled, stood up to the ground's true width, turned on the ground, then laid flat again.
  fx.node.transform([k * cos, -2 * k * across * sin, at.x, 0.5 * k * sin, k * across * cos, at.y + 3, 0, 0, 1]);
  fx.node.opacity(255);
  return true;
}
function poseRoots(s: WorldRendererState, town: Town, fx: RootFx, cast: OdinCast, now: number): boolean {
  const rules = odinSkillRules.roots,
    age = now - cast.at;
  let live = false;
  // Two low cuts of earth lift where the roots are about to come up.
  fx.knuckles.forEach((node, i) => {
    const hold = fx.holds[i * Math.max(1, fx.holds.length - 1)],
      spot = hold?.at ?? { x: cast.to.x + (i ? 0.5 : -0.5), y: cast.to.y + (i ? -0.3 : 0.3) },
      p = project(spot.x, spot.y),
      up = unit(age / rules.rise);
    if (age >= rules.rise * 1.3) return void node.opacity(0);
    live = true;
    node.transform([i ? -1 : 1, 0, p.x + (i ? 5 : -5), 0, 0.3 + 0.7 * ease.out(up), p.y + 2, 0, 0, 1]);
    node.opacity(255);
  });
  let last = cast.at + rules.rise;
  for (const hold of fx.holds) {
    // A held enemy that falls lets its roots go at once.
    if (hold.sinksAt > now && !town.creature(hold.creature)) hold.sinksAt = now;
    last = Math.max(last, hold.sinksAt + rules.sink);
    const up = unit((age - rules.rise * 0.35) / (rules.rise * 0.65)),
      down = unit((now - hold.sinksAt) / rules.sink),
      // Up with a small overshoot, still while it holds, and the same curves back down.
      tall = down > 0 ? 1 - ease.in(down) : up < 1 ? 1.12 * ease.out(up) : 1,
      p = project(hold.at.x, hold.at.y);
    if (down >= 1 || tall <= 0.02 || !onView(s, hold.at)) {
      hold.node.opacity(0);
      if (down >= 1) hold.slot.detach();
      continue;
    }
    live = true;
    hold.node.transform([hold.flip, 0, p.x, 0, tall, p.y + 1, 0, 0, 1]);
    hold.node.opacity(255);
    const reach = 28 * hold.size;
    hold.slot.place(s, inFront(hold.at, 0.06), new Rect(p.x - reach, p.y - reach, reach * 2, reach + 8));
  }
  // The last of it: one short stub at the ground where the circle was.
  const after = now - last,
    p = project(cast.to.x, cast.to.y);
  if (after >= -rules.sink * 0.5 && after < skillLook.stub) {
    live = true;
    fx.stub.transform([1.4, 0, p.x, 0, 1.4 * (after < skillLook.stub * 0.6 ? 1 : 1 - (after - skillLook.stub * 0.6) / (skillLook.stub * 0.4)), p.y, 0, 0, 1]);
    fx.stub.opacity(255);
  } else {
    fx.stub.opacity(0);
    if (after < 0) live = true;
  }
  return live;
}
/** Starts the picture of every new cast and poses those running. */
export function updateOdinSkillEffects(s: WorldRendererState, town: Town): void {
  let state = states.get(s);
  if (!state || state.town !== town) {
    if (state) for (const fx of state.live) retire(s, fx);
    // A game just opened starts clean: casts from before the view came up are not replayed.
    state = { town, next: odinCasts(town).reduce((n, cast) => Math.max(n, cast.serial + 1), 0), live: [] };
    states.set(s, state);
  }
  const now = town.clock();
  for (const cast of odinCasts(town)) {
    if (cast.serial < state.next) continue;
    state.next = cast.serial + 1;
    if (now - cast.at < 1) state.live.push(begin(s, town, cast));
  }
  if (!state.live.length) return;
  state.live = state.live.filter((fx) => {
    const going = fx.spear
      ? poseSpear(s, town, fx.spear, fx.cast, now)
      : fx.call
        ? poseCall(fx.call, fx.cast, now)
        : poseRoots(s, town, fx.roots!, fx.cast, now);
    if (!going) retire(s, fx);
    return going;
  });
}
