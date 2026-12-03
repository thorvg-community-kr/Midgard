// The back of a level card: a dusk field, one inset gilt rule, and Odin's knot, the valknut, alone in the middle.
// Pure outlines in card pixels, so they are built once for a card's size and turned with it; flat tones only
// (`CardBackTone` names the palette's materials the hud gives them).

export type CardBackTone = 'field' | 'gilt' | 'giltShade';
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
/** A triangle pointing up about (x, y), its corners `r` from it. */
const triangle = (x: number, y: number, r: number): Pt[] =>
  [-90, 30, 150].map((a) => [x + r * Math.cos((a * Math.PI) / 180), y + r * Math.sin((a * Math.PI) / 180)]);

/** The back's outlines for a card `w` by `h`, its top left at the origin, in the order they are laid. */
export function cardBackPaths(w: number, h: number): CardBackPath[] {
  const out: CardBackPath[] = [],
    small = Math.min(w, h),
    k = Math.max(0.55, Math.min(1, small / 220)),
    inset = Math.round(12 * k),
    rule = Math.max(1.5, 2 * k),
    cut = 5 * k;
  // One gilt rule set in from the edge.
  const x = inset, y = inset, rw = w - inset * 2, rh = h - inset * 2;
  out.push({ tone: 'giltShade', d: [...rectLoop(x, y, rw, rh, cut), ...rectLoop(x + rule, y + rule, rw - rule * 2, rh - rule * 2, Math.max(0, cut - rule * 0.6))], evenOdd: true });
  // Odin's knot: three triangles, each over the next, cut apart by the field.
  const cx = w / 2, cy = h / 2,
    r = Math.min(rw, rh) * 0.2,
    thick = r * 0.15,
    gap = Math.max(1.2, thick * 0.45),
    offset = r * 0.38,
    centres: Pt[] = [-90, 30, 150].map((a) => [cx + offset * Math.cos((a * Math.PI) / 180), cy + r * 0.1 + offset * Math.sin((a * Math.PI) / 180)]),
    // A triangle ring, `grow` wider each way for its cut.
    ringOf = (c: Pt, grow: number) => {
      const inner = r - thick * 2;
      // The hole is wound against the outline, so it stays open under either fill rule (a clipper keeps only nonzero).
      return [...poly(triangle(c[0], c[1], r + grow * 2)), ...poly(triangle(c[0], c[1], Math.max(0, inner - grow * 2)).slice().reverse() as Pt[])];
    };
  const tri = (i: number, clip?: (string | number)[]) => {
    out.push({ tone: 'field', d: ringOf(centres[i], gap), evenOdd: true, clip });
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
