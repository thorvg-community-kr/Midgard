// What a unit has done, seen on the unit: a veteran's gilt chevrons over its head (`unit-deeds.ts`, `veteranRules`),
// a hop with gilt leaves when it earns one, and a wave of hops with a rising chevron through the units an upgrade
// strengthens. All of it is two shapes of the overhead tier, rebuilt only when what they hold changes.
import { odinOf } from '../../engine/src/odin-identity';
import { project, type Point } from '../../engine/src/geometry';
import type { Person } from '../../engine/src/person';
import type { Town } from '../../engine/src/town';
import { isSprout } from '../../engine/src/sprouts';
import { sproutTier } from '../../engine/src/sprout-rules';
import { unitTypeOf, type UnitType } from '../../engine/src/unit-types';
import { deedsOf, marksFor } from '../../engine/src/unit-deeds';
import { lit, shade } from '../../content/src/midgard-palette';
import { ShapeNode } from './paint';
import { combatLayers } from './combat-paint';
import { viewRect } from './world-depth';
import { sproutHeight } from './sprout-appearance';
import { burstAt } from './particles/particle-emitters';
import type { WorldRendererState } from './world-renderer-state';
import { pulse } from './unit-pulse';

export const deedLookRules = {
  /** Most units whose marks are drawn, nearest Odin first. */
  most: 40,
  /** Earned-mark hops begun in any second. */
  hopsASecond: 3,
  /** Units an upgrade's wave reaches, nearest Odin first, and the wave's spread in seconds. */
  wave: 24,
  waveSpread: 0.4,
  /** The rising chevron of the wave: seconds and how far it rises (world px). */
  rise: 0.5,
  riseBy: 7,
};
const tierScale = [1, 1, 1.25, 1.5];
const shrink = (zoom: number) => Math.sqrt(2.45 / (zoom || 2.45));

interface LookState {
  town: Town;
  under: ShapeNode;
  gilt: ShapeNode;
  key: string;
  marks: Map<number, number>;
  hops: number[];
  told: number;
  rising: Map<number, number>;
}
const states = new WeakMap<WorldRendererState, LookState>();

/** Which kinds a strengthening row of `town.told` reaches; null when it is none of the units'. */
export function upgradedKinds(entry: string): UnitType[] | 'all' | null {
  const m = /^(?:perk|perk-twice|train):units:(.*)$/.exec(entry);
  if (!m) return null;
  const id = m[1];
  if (/worker|^work/.test(id)) return ['worker'];
  if (/warrior|breaker|leap|shields|sweeps|thrust/.test(id)) return ['warrior'];
  if (/archer|arrows/.test(id)) return ['archer'];
  if (/mage|burst|chain|healing|ward/.test(id)) return ['mage'];
  if (/aim|reach/.test(id)) return ['archer', 'mage'];
  return 'all';
}

function chevron(shape: ShapeNode, x: number, y: number, w: number, h: number, t: number): void {
  shape.moveTo(x - w, y).lineTo(x, y - h).lineTo(x + w, y).lineTo(x + w, y + t).lineTo(x, y - h + t).lineTo(x - w, y + t).close();
}

export function updateUnitDeeds(s: WorldRendererState, town: Town): void {
  let st = states.get(s);
  if (!st || st.town !== town) {
    if (st) {
      combatLayers(s).bars.remove(st.under);
      combatLayers(s).bars.remove(st.gilt);
    }
    const [r, g, b] = lit('gilt'), [ur, ug, ub] = shade('void');
    st = { town, under: new ShapeNode().fill(ur, ug, ub, 230), gilt: new ShapeNode().fill(r, g, b), key: '', marks: new Map(), hops: [], told: town.told.length, rising: new Map() };
    states.set(s, st);
  }
  const layer = combatLayers(s).bars;
  if (!layer.children.includes(st.under)) layer.add(st.under);
  if (!layer.children.includes(st.gilt)) layer.add(st.gilt);
  const now = town.clock(),
    odin = odinOf(town),
    view = viewRect(s),
    k = shrink(s.view.zoom),
    near = (p: Person) => (odin ? Math.hypot(p.position.x - odin.position.x, p.position.y - odin.position.y) : 0),
    onScreen = (foot: Point) => s.viewWidth <= 0 || (foot.x + 12 >= view.x && foot.x - 12 <= view.x + view.w && foot.y + 4 >= view.y && foot.y - 30 <= view.y + view.h);

  // An upgrade taken: a wave of hops through the units it strengthens, nearest Odin first.
  if (town.told.length < st.told) st.told = town.told.length;
  for (; st.told < town.told.length; st.told++) {
    const kinds = upgradedKinds(town.told[st.told]);
    if (!kinds || s.reducedMotion) continue;
    const reached = town.people().filter((p) => isSprout(p) && p.health > 0 && !p.inside && (kinds === 'all' || kinds.includes(unitTypeOf(p))))
      .map((p) => ({ p, gap: near(p), foot: project(p.position.x, p.position.y) }))
      .filter((u) => onScreen(u.foot))
      .sort((a, b) => a.gap - b.gap)
      .slice(0, deedLookRules.wave);
    const far = Math.max(1, ...reached.map((u) => u.gap));
    for (const u of reached) {
      const at = now + (deedLookRules.waveSpread * u.gap) / far;
      pulse(s, u.p.id, at);
      st.rising.set(u.p.id, at);
    }
  }

  const shown: { p: Person; gap: number; foot: Point; marks: number }[] = [];
  const living = new Set<number>();
  for (const p of town.people()) {
    if (!isSprout(p) || p.health <= 0) continue;
    living.add(p.id);
    const deeds = deedsOf(town, p.id), marks = deeds ? marksFor(deeds.all.felled) : 0, before = st.marks.get(p.id) ?? 0;
    if (marks !== before) st.marks.set(p.id, marks);
    const foot = project(p.position.x, p.position.y);
    if (marks > before && !s.reducedMotion && !p.inside && onScreen(foot)) {
      st.hops = st.hops.filter((t) => now - t < 1);
      if (st.hops.length < deedLookRules.hopsASecond) {
        st.hops.push(now);
        pulse(s, p.id, now);
        burstAt(s, town, 'birth-leaf', { foot: p.position, lift: 3, seed: (p.id * 2654435761 + marks) >>> 0, at: now });
      }
    }
    if (p.inside || p.downedAt >= 0 || !onScreen(foot)) continue;
    if (marks > 0 || st.rising.has(p.id)) shown.push({ p, gap: near(p), foot, marks });
  }
  for (const id of st.marks.keys()) if (!living.has(id)) st.marks.delete(id);
  if (shown.length > deedLookRules.most) shown.sort((a, b) => a.gap - b.gap).length = deedLookRules.most;

  const parts: number[] = [];
  const w = 1.9 * k, h = 1.25 * k, t = 0.9 * k, step = 1.5 * k;
  for (const u of shown) {
    const top = u.foot.y - sproutHeight * (tierScale[sproutTier(u.p)] ?? 1) - 6.6 * k;
    for (let i = 0; i < u.marks; i++) parts.push(u.foot.x, top - i * step, 1);
    const risen = st.rising.get(u.p.id);
    if (risen !== undefined) {
      const age = (now - risen) / deedLookRules.rise;
      if (age >= 1) st.rising.delete(u.p.id);
      else if (age >= 0) {
        // Rises in flat steps and shrinks away.
        const stepAge = Math.floor(age * 4) / 4;
        parts.push(u.foot.x, top - u.marks * step - 2 * k - stepAge * deedLookRules.riseBy * k, 1.3 * (1 - stepAge * 0.6));
      }
    }
  }
  const key = parts.map((n) => Math.round(n * 8)).join(',');
  if (key === st.key) return;
  st.key = key;
  st.under.reset();
  st.gilt.reset();
  for (let i = 0; i < parts.length; i += 3) {
    const [x, y, size] = [parts[i], parts[i + 1], parts[i + 2]];
    chevron(st.under, x, y + 0.55 * k, (w + 0.45 * k) * size, h * size, t * size + 0.35 * k);
    chevron(st.gilt, x, y, w * size, h * size, t * size);
  }
  st.under.opacity(parts.length ? 255 : 0);
  st.gilt.opacity(parts.length ? 255 : 0);
}
