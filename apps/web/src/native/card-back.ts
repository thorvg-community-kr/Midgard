// The back of a level card: Odin's knot, the valknut, in a roundel on a recessed field, framed by a band of linked
// lozenges with a knot at each corner. Pure outlines in card pixels, so they are built once for a card's size and
// turned with it; flat tones only (`CardBackTone` names the palette's materials the hud gives them).

export type CardBackTone = 'field' | 'well' | 'gilt' | 'giltShade';
/** One filled outline: `d` is moveTo (M x y), lineTo (L x y), cubicTo (C x1 y1 x2 y2 x y) and close (Z). */
export interface CardBackPath {
  tone: CardBackTone;
  d: (string | number)[];
  /** Rings are filled even-odd so their hole stays open. */
  evenOdd?: boolean;
  /** Clipped to another outline (the valknut's third triangle redrawn over the first). */
  clip?: (string | number)[];
}

type Pt = [number, number];
const rectLoop = (x: number, y: number, w: number, h: number, cut: number): (string | number)[] => {
  const c = Math.max(0, Math.min(cut, w / 2, h / 2));
  return ['M', x + c, y, 'L', x + w - c, y, 'L', x + w, y + c, 'L', x + w, y + h - c, 'L', x + w - c, y + h, 'L', x + c, y + h, 'L', x, y + h - c, 'L', x, y + c, 'Z'];
};
const poly = (points: Pt[]): (string | number)[] => [
  ...points.flatMap((p, i) => [i ? 'L' : 'M', p[0], p[1]]),
  'Z',
];
/** A circle of four cubics. */
const circle = (x: number, y: number, r: number): (string | number)[] => {
  const k = 0.5523 * r;
  return ['M', x + r, y, 'C', x + r, y + k, x + k, y + r, x, y + r, 'C', x - k, y + r, x - r, y + k, x - r, y,
    'C', x - r, y - k, x - k, y - r, x, y - r, 'C', x + k, y - r, x + r, y - k, x + r, y, 'Z'];
};
/** A lens pointed at both ends from a to b, `half` wide at its middle. */
const lens = (a: Pt, b: Pt, half: number): (string | number)[] => {
  const dx = b[0] - a[0], dy = b[1] - a[1], l = Math.hypot(dx, dy) || 1, nx = (-dy / l) * half * 1.33, ny = (dx / l) * half * 1.33;
  const q = (t: number, s: number) => [a[0] + dx * t + nx * s, a[1] + dy * t + ny * s];
  return ['M', a[0], a[1], 'C', ...q(0.25, 1), ...q(0.75, 1), b[0], b[1], 'C', ...q(0.75, -1), ...q(0.25, -1), a[0], a[1], 'Z'];
};
/** A triangle pointing up about (x, y), its corners `r` from it. */
const triangle = (x: number, y: number, r: number): Pt[] =>
  [-90, 30, 150].map((a) => [x + r * Math.cos((a * Math.PI) / 180), y + r * Math.sin((a * Math.PI) / 180)]);

/** The back's outlines for a card `w` by `h`, its top left at the origin, in the order they are laid. */
export function cardBackPaths(w: number, h: number): CardBackPath[] {
  const out: CardBackPath[] = [],
    small = Math.min(w, h),
    k = Math.max(0.55, Math.min(1, small / 220)),
    edge = Math.round(8 * k),
    band = Math.max(6, Math.round(12 * k)),
    rim = Math.max(1.5, 2.5 * k),
    cut = 6 * k;
  // The band: a dark recess between two gilt rules, linked lozenges along it, a knot at each corner.
  const ox = edge, oy = edge, ow = w - edge * 2, oh = h - edge * 2,
    ix = ox + band, iy = oy + band, iw = ow - band * 2, ih = oh - band * 2;
  out.push({ tone: 'well', d: [...rectLoop(ox, oy, ow, oh, cut), ...rectLoop(ix, iy, iw, ih, cut * 0.5)], evenOdd: true });
  out.push({ tone: 'giltShade', d: [...rectLoop(ox, oy, ow, oh, cut), ...rectLoop(ox + rim, oy + rim, ow - rim * 2, oh - rim * 2, cut * 0.8)], evenOdd: true });
  out.push({ tone: 'giltShade', d: [...rectLoop(ix - rim, iy - rim, iw + rim * 2, ih + rim * 2, cut * 0.6), ...rectLoop(ix, iy, iw, ih, cut * 0.5)], evenOdd: true });
  out.push({ tone: 'field', d: rectLoop(ix, iy, iw, ih, cut * 0.5) });
  const mid = band / 2,
    lozenges: (string | number)[] = [],
    links: (string | number)[] = [];
  // Along each side between the corner knots: lozenges evenly spaced, each linked to the next by a small bead.
  const side = (ax: number, ay: number, bx: number, by: number) => {
    const length = Math.hypot(bx - ax, by - ay),
      ux = (bx - ax) / length, uy = (by - ay) / length,
      px = -uy, py = ux,
      long = band * 1.5,
      count = Math.max(1, Math.round(length / (long * 1.35))),
      step = length / count,
      half = band * 0.36;
    for (let i = 0; i < count; ++i) {
      const t = (i + 0.5) * step, cx = ax + ux * t, cy = ay + uy * t, l = Math.min(long, step * 0.78) / 2;
      lozenges.push(...poly([[cx - ux * l, cy - uy * l], [cx + px * half, cy + py * half], [cx + ux * l, cy + uy * l], [cx - px * half, cy - py * half]]));
      if (i < count - 1) links.push(...circle(cx + ux * step * 0.5, cy + uy * step * 0.5, band * 0.13));
    }
  };
  const knot = band * 1.35,
    left = ox + mid, right = ox + ow - mid, top = oy + mid, bottom = oy + oh - mid;
  side(left + knot / 2 + band * 0.3, top, right - knot / 2 - band * 0.3, top);
  side(left + knot / 2 + band * 0.3, bottom, right - knot / 2 - band * 0.3, bottom);
  side(left, top + knot / 2 + band * 0.3, left, bottom - knot / 2 - band * 0.3);
  side(right, top + knot / 2 + band * 0.3, right, bottom - knot / 2 - band * 0.3);
  out.push({ tone: 'gilt', d: lozenges });
  out.push({ tone: 'giltShade', d: links });
  // A corner knot: a square stood on its point with a dark eye, and a leaf pointing in toward the emblem.
  const knots: (string | number)[] = [],
    eyes: (string | number)[] = [],
    leaves: (string | number)[] = [];
  for (const [x, y, sx, sy] of [[left, top, 1, 1], [right, top, -1, 1], [left, bottom, 1, -1], [right, bottom, -1, -1]] as const) {
    const r = knot * 0.62;
    knots.push(...poly([[x, y - r], [x + r, y], [x, y + r], [x - r, y]]));
    eyes.push(...poly([[x, y - r * 0.38], [x + r * 0.38, y], [x, y + r * 0.38], [x - r * 0.38, y]]));
    const from: Pt = [x + sx * (mid + rim * 0.5), y + sy * (mid + rim * 0.5)],
      reach = Math.min(iw, ih) * 0.14;
    leaves.push(...lens(from, [from[0] + sx * reach, from[1] + sy * reach], reach * 0.2));
  }
  out.push({ tone: 'gilt', d: knots });
  out.push({ tone: 'well', d: eyes });
  out.push({ tone: 'giltShade', d: leaves });
  // The emblem: a gilt roundel round Odin's knot, three triangles each over the next.
  const cx = w / 2, cy = h / 2,
    room = Math.min(iw, ih),
    roundel = room * 0.38,
    ring = Math.max(2, roundel * 0.07);
  out.push({ tone: 'well', d: circle(cx, cy, roundel) });
  out.push({ tone: 'giltShade', d: [...circle(cx, cy, roundel), ...circle(cx, cy, roundel - ring)], evenOdd: true });
  // Four short rays off the roundel along the card's axes.
  const rays: (string | number)[] = [],
    reachX = Math.min(iw / 2 - roundel - band * 0.4, roundel * 0.55),
    reachY = Math.min(ih / 2 - roundel - band * 0.4, roundel * 0.6);
  if (reachY > 4) rays.push(...lens([cx, cy - roundel], [cx, cy - roundel - reachY], ring * 1.1), ...lens([cx, cy + roundel], [cx, cy + roundel + reachY], ring * 1.1));
  if (reachX > 4) rays.push(...lens([cx - roundel, cy], [cx - roundel - reachX, cy], ring * 1.1), ...lens([cx + roundel, cy], [cx + roundel + reachX, cy], ring * 1.1));
  if (rays.length) out.push({ tone: 'giltShade', d: rays });
  // Beads round the inside of the roundel, where it is large enough to hold them.
  if (roundel > 28) {
    const beads: (string | number)[] = [];
    for (let i = 0; i < 24; ++i) {
      const a = ((i + 0.5) * Math.PI) / 12;
      beads.push(...circle(cx + Math.cos(a) * (roundel - ring * 2.4), cy + Math.sin(a) * (roundel - ring * 2.4), ring * 0.42));
    }
    out.push({ tone: 'giltShade', d: beads });
  }
  const r = roundel * 0.54,
    thick = r * 0.14,
    gap = Math.max(1.2, thick * 0.45),
    offset = r * 0.38,
    centres: Pt[] = [-90, 30, 150].map((a) => [cx + offset * Math.cos((a * Math.PI) / 180), cy + r * 0.1 + offset * Math.sin((a * Math.PI) / 180)]),
    // A triangle ring, `grow` wider each way for its dark cut.
    ringOf = (c: Pt, grow: number) => {
      const inner = r - thick * 2;
      // The hole is wound against the outline, so it stays open under either fill rule (a clipper keeps only nonzero).
      return [...poly(triangle(c[0], c[1], r + grow * 2)), ...poly(triangle(c[0], c[1], Math.max(0, inner - grow * 2)).slice().reverse() as Pt[])];
    };
  const tri = (i: number, clip?: (string | number)[]) => {
    out.push({ tone: 'well', d: ringOf(centres[i], gap), evenOdd: true, clip });
    out.push({ tone: 'gilt', d: ringOf(centres[i], 0), evenOdd: true, clip });
  };
  tri(0);
  tri(1);
  tri(2);
  // The first again where it crosses the third, so each lies over the next and under the one before.
  tri(0, ringOf(centres[2], gap));
  return out;
}

/** The outlines as an SVG document, for looking at the back outside the game. */
export function cardBackSvg(w: number, h: number, tones: Record<CardBackTone, string>, board: string): string {
  const d = (cmds: (string | number)[]) => cmds.map((v) => (typeof v === 'number' ? v.toFixed(2) : v)).join(' ');
  let defs = '', body = '', id = 0;
  for (const p of cardBackPaths(w, h)) {
    let clip = '';
    if (p.clip) {
      defs += `<clipPath id="c${id}"><path d="${d(p.clip)}" clip-rule="evenodd"/></clipPath>`;
      clip = ` clip-path="url(#c${id++})"`;
    }
    body += `<path d="${d(p.d)}" fill="${tones[p.tone]}"${p.evenOdd ? ' fill-rule="evenodd"' : ''}${clip}/>`;
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}"><defs>${defs}</defs><rect width="${w}" height="${h}" rx="6" fill="${board}"/>${body}</svg>`;
}
