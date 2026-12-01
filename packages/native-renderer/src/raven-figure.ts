// Huginn and Muninn as figures, from Codex's approved raven kit (`studies/odin-ravens/bake.py` writes
// `assets/odin-ravens.json`; the user, 2026-12-02: "the raven design is good"): one set of parts (body, head, tail, the
// near and far inner arm and outer hand, the folded wings, the feet), each placed by a matrix a key. The wingbeat runs
// through the four flap keys (up, mid-down, down, mid-up) with the parts' matrices eased between neighbouring keys, so
// the inner arm and the outer hand turn at shoulder and wrist; a part whose face turns over between two keys (an
// edge-on wing) is never eased through the edge, which would pinch it into a paddle, but changes face at the middle.
// Glide, bank, landing, ground, hop and perch are held keys. Huginn has the woad sheen and the gilt eye; Muninn the
// colder blue sheen, a dark eye and a shorter tail. On Odin's shoulder the sheen and the eye are lifted a step, so they
// do not sink into his cloak at night. Flat fills of palette tones.
import { mixTone, palette, type MaterialName } from '../../content/src/midgard-palette';
import { SceneNode, ShapeNode, type Rgb } from './paint';
import baked from './assets/odin-ravens.json';

interface Fill {
  ink: string;
  paths: number[][];
}
type M = number[];
interface Kit {
  span: number;
  order: string[];
  parts: Record<string, Fill[]>;
  keys: Record<string, { order: string[]; m: Record<string, M> }>;
}
const kit = baked as unknown as Kit;
export type RavenKey = 'wings-up' | 'mid-downstroke' | 'wings-down' | 'mid-upstroke' | 'glide' | 'bank' | 'landing' | 'ground' | 'hop' | 'perch';
export type RavenName = 'huginn' | 'muninn';
/** The flap cycle: its keys and where each falls in a beat (Codex's timing). */
const flap: readonly [RavenKey, number][] = [['wings-up', 0], ['mid-downstroke', 0.18], ['wings-down', 0.4], ['mid-upstroke', 0.7]];
/** Muninn's tail against Huginn's, along its length, about its root (plate pixels). */
const tailRoot = [1430, 184], muninnTail = 0.86;

function tone(ink: string, name: RavenName, lifted: boolean): Rgb {
  let [material, side] = ink.split('.') as [MaterialName, 'lit' | 'shade'];
  if (name === 'muninn' && material === 'woad') material = 'bannerBlue';
  if (name === 'muninn' && material === 'gilt') [material, side] = ['void', 'shade'];
  const rgb = palette[material][side];
  return lifted && (material === 'woad' || material === 'bannerBlue' || material === 'gilt') ? (mixTone(rgb, palette.limewash.lit, 0.3) as Rgb) : rgb;
}
function shapeOf(fill: Fill, rgb: Rgb): ShapeNode {
  const shape = new ShapeNode().fill(rgb[0], rgb[1], rgb[2], 255);
  for (const p of fill.paths)
    for (let i = 0; i < p.length; ) {
      const op = p[i];
      if (op === 0) (shape.moveTo(p[i + 1], p[i + 2]), (i += 3));
      else if (op === 1) (shape.lineTo(p[i + 1], p[i + 2]), (i += 3));
      else if (op === 2) (shape.cubicTo(p[i + 1], p[i + 2], p[i + 3], p[i + 4], p[i + 5], p[i + 6]), (i += 7));
      else (shape.close(), (i += 1));
    }
  return shape;
}
const mul = (m: M, n: M): M => [m[0] * n[0] + m[2] * n[1], m[1] * n[0] + m[3] * n[1], m[0] * n[2] + m[2] * n[3], m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4], m[1] * n[4] + m[3] * n[5] + m[5]];
const det = (m: M): number => m[0] * m[3] - m[1] * m[2];
/** Between two keys' matrices of a part: eased, unless its face turns over between them. */
function between(a: M | undefined, b: M | undefined, t: number): M | undefined {
  if (!a || !b) return t < 0.5 ? a : b;
  if (Math.sign(det(a)) !== Math.sign(det(b))) return t < 0.5 ? a : b;
  return a.map((v, i) => v + (b[i] - v) * t);
}

/** One raven: a node of its parts in the kit's order, posed by key. */
export class RavenFigure {
  readonly node = new SceneNode();
  private readonly parts = new Map<string, SceneNode>();
  private shown = '';
  constructor(readonly name: RavenName, lifted = false) {
    for (const part of kit.order) {
      const group = new SceneNode();
      for (const fill of kit.parts[part] ?? []) group.add(shapeOf(fill, tone(fill.ink, name, lifted)));
      this.parts.set(part, group);
      this.node.add(group);
    }
  }
  private set(matrices: Record<string, M | undefined>): void {
    for (const [part, group] of this.parts) {
      let m = matrices[part];
      if (m && part === 'tail' && this.name === 'muninn') {
        const [x] = tailRoot;
        m = mul(m, [muninnTail, 0, 0, 1, x * (1 - muninnTail), 0]);
      }
      if (!m) {
        if (group.alpha) group.opacity(0);
        continue;
      }
      group.transform([m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1]);
      if (group.alpha !== 255) group.opacity(255);
    }
  }
  /** A held key. */
  hold(key: RavenKey): void {
    if (this.shown === key) return;
    this.shown = key;
    this.set(kit.keys[key].m);
  }
  /** The wingbeat at `phase` (0..1) of a beat. */
  beat(phase: number): void {
    const p = ((phase % 1) + 1) % 1;
    let i = flap.length - 1;
    while (i > 0 && flap[i][1] > p) --i;
    const [a, at] = flap[i], [b, bt] = flap[(i + 1) % flap.length], end = i + 1 < flap.length ? bt : 1,
      t = (p - at) / (end - at), ka = kit.keys[a].m, kb = kit.keys[b].m, out: Record<string, M | undefined> = {};
    for (const part of kit.order) out[part] = between(ka[part], kb[part], t);
    this.shown = '';
    this.set(out);
  }
}
/** How far across a raven is drawn at its glide, in pixels. */
export const ravenSpan = kit.span;
