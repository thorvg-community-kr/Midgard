// Closed outlines of smooth cubic curves for one shape, packed so the whole path goes to ThorVG in a single call:
// what particles, trails and marks are drawn with, many outlines to a shape. Nothing is allocated per curve.
export enum CurveCode {
  Move,
  Line,
  Cubic,
  Close,
}
export class Curves {
  /** One code a command, and the x and y of every point the commands take (one a move or line, three a cubic). */
  codes = new Uint8Array(512);
  points = new Float32Array(2048);
  commands = 0;
  used = 0;
  clear(): this {
    this.commands = this.used = 0;
    return this;
  }
  private code(code: CurveCode, points: number): void {
    if (this.commands + 1 > this.codes.length) {
      const grown = new Uint8Array(this.codes.length * 2);
      grown.set(this.codes);
      this.codes = grown;
    }
    if (this.used + points * 2 > this.points.length) {
      const grown = new Float32Array(Math.max(this.points.length * 2, this.used + points * 2));
      grown.set(this.points.subarray(0, this.used));
      this.points = grown;
    }
    this.codes[this.commands++] = code;
  }
  moveTo(x: number, y: number): this {
    this.code(CurveCode.Move, 1);
    this.points[this.used++] = x;
    this.points[this.used++] = y;
    return this;
  }
  lineTo(x: number, y: number): this {
    this.code(CurveCode.Line, 1);
    this.points[this.used++] = x;
    this.points[this.used++] = y;
    return this;
  }
  cubicTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): this {
    this.code(CurveCode.Cubic, 3);
    const p = this.points;
    p[this.used++] = x1;
    p[this.used++] = y1;
    p[this.used++] = x2;
    p[this.used++] = y2;
    p[this.used++] = x;
    p[this.used++] = y;
    return this;
  }
  close(): this {
    this.code(CurveCode.Close, 0);
    return this;
  }
  /** Appends commands and their points as `codes` and `points` hold them (another `Curves`' own, copied). */
  append(codes: Uint8Array, points: Float32Array): this {
    this.reserve(codes.length, points.length);
    this.codes.set(codes, this.commands);
    this.points.set(points, this.used);
    this.commands += codes.length;
    this.used += points.length;
    return this;
  }
  private reserve(commands: number, coordinates: number): void {
    if (this.commands + commands > this.codes.length) {
      const grown = new Uint8Array(Math.max(this.codes.length * 2, this.commands + commands));
      grown.set(this.codes);
      this.codes = grown;
    }
    if (this.used + coordinates > this.points.length) {
      const grown = new Float32Array(Math.max(this.points.length * 2, this.used + coordinates));
      grown.set(this.points.subarray(0, this.used));
      this.points = grown;
    }
  }
  /** Appends an immutable outline whose arrays hold just its commands and coordinates. */
  appendTransformed(codes: Uint8Array, src: Float32Array, frame: { x: number; y: number; a: number; b: number; c: number; d: number }): void {
    this.reserve(codes.length, src.length);
    this.codes.set(codes, this.commands);
    this.commands += codes.length;
    const dst = this.points, { a, b, c, d, x, y } = frame;
    let at = this.used;
    for (let i = 0; i < src.length; i += 2) {
      dst[at++] = x + a * src[i] + c * src[i + 1];
      dst[at++] = y + b * src[i] + d * src[i + 1];
    }
    this.used = at;
  }
  /** How many points the commands hold. */
  get pointCount(): number {
    return this.used / 2;
  }
}
