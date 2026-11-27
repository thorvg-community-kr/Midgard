import type { ShapeNode } from './paint';

export type Contours = readonly (readonly (readonly number[])[])[];

/** A contour starts with a move. Each following segment is a line endpoint or a cubic with its two handles. */
export function appendInk(shape: ShapeNode, contours: Contours, x: number, y: number, w: number, h: number, lean = 0): void {
  const across = (u: number, v: number) => x + u * w + (1 - v) * lean;
  for (const contour of contours) {
    const start = contour[0];
    shape.moveTo(across(start[0], start[1]), y + start[1] * h);
    for (let i = 1; i < contour.length; i++) {
      const p = contour[i];
      if (p.length === 2) shape.lineTo(across(p[0], p[1]), y + p[1] * h);
      else shape.cubicTo(
        across(p[0], p[1]), y + p[1] * h, across(p[2], p[3]), y + p[3] * h,
        across(p[4], p[5]), y + p[5] * h,
      );
    }
    shape.close();
  }
}
