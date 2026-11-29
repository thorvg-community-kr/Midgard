// The spines a particle's trail is drawn along, set anew for each trail it draws and never allocated per frame: the
// way a shot flies (a parabola over a straight way), an arc on the ground's slant (a swing, a ring's quarter), a
// straight line (a thrust). They are the `Spine` of `trail-ribbon.ts`.
import type { Spine, SpinePoint } from './trail-ribbon';

/** A stretch of a shot's flight: from (sx, sy) to (ex, ey) lifted by an arc, from flight share u0 to u1. */
export class FlightSpine implements Spine {
  length = 1;
  private sx = 0;
  private sy = 0;
  private ex = 0;
  private ey = 0;
  private arc = 0;
  private u0 = 0;
  private u1 = 1;
  set(sx: number, sy: number, ex: number, ey: number, arc: number, u0: number, u1: number): this {
    this.sx = sx;
    this.sy = sy;
    this.ex = ex;
    this.ey = ey;
    this.arc = arc;
    this.u0 = u0;
    this.u1 = u1;
    const way = Math.hypot(ex - sx, ey - sy) || 1e-6;
    // The bow is short against the way: its chord times a small rise is near enough for widths.
    this.length = Math.max(1e-6, way * (u1 - u0) * (1 + (8 / 3) * (arc / way) ** 2));
    return this;
  }
  at(u: number, out: SpinePoint): SpinePoint {
    const s = this.u0 + (this.u1 - this.u0) * u,
      dx = this.ex - this.sx,
      dy = this.ey - this.sy - 4 * this.arc * (1 - 2 * s),
      d = Math.hypot(dx, dy) || 1;
    out.x = this.sx + (this.ex - this.sx) * s;
    out.y = this.sy + (this.ey - this.sy) * s - 4 * this.arc * s * (1 - s);
    out.tx = dx / d;
    out.ty = dy / d;
    return out;
  }
}
/** An arc of an ellipse about (cx, cy), radii rx and ry, from angle a0 turning `sweep` (clockwise on screen). */
export class ArcSpine implements Spine {
  length = 1;
  private cx = 0;
  private cy = 0;
  private rx = 1;
  private ry = 1;
  private a0 = 0;
  private sweep = 1;
  set(cx: number, cy: number, rx: number, ry: number, a0: number, sweep: number): this {
    this.cx = cx;
    this.cy = cy;
    this.rx = rx;
    this.ry = ry;
    this.a0 = a0;
    this.sweep = sweep;
    this.length = Math.abs(sweep) * (rx + ry) * 0.5 || 1e-6;
    return this;
  }
  at(u: number, out: SpinePoint): SpinePoint {
    const a = this.a0 + this.sweep * u,
      sign = Math.sign(this.sweep) || 1,
      dx = -Math.sin(a) * this.rx * sign,
      dy = Math.cos(a) * this.ry * sign,
      d = Math.hypot(dx, dy) || 1;
    out.x = this.cx + Math.cos(a) * this.rx;
    out.y = this.cy + Math.sin(a) * this.ry;
    out.tx = dx / d;
    out.ty = dy / d;
    return out;
  }
}
/** A straight way from (x0, y0) to (x1, y1). */
export class LineSpine implements Spine {
  length = 1;
  private x0 = 0;
  private y0 = 0;
  private x1 = 1;
  private y1 = 0;
  set(x0: number, y0: number, x1: number, y1: number): this {
    this.x0 = x0;
    this.y0 = y0;
    this.x1 = x1;
    this.y1 = y1;
    this.length = Math.hypot(x1 - x0, y1 - y0) || 1e-6;
    return this;
  }
  at(u: number, out: SpinePoint): SpinePoint {
    out.x = this.x0 + (this.x1 - this.x0) * u;
    out.y = this.y0 + (this.y1 - this.y0) * u;
    out.tx = (this.x1 - this.x0) / this.length;
    out.ty = (this.y1 - this.y0) / this.length;
    return out;
  }
}
