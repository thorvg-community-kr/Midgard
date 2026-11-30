// Every live particle, as a struct of arrays over typed arrays of a fixed capacity: nothing is allocated per frame
// or per particle. Live particles are kept dense at the front; one that ends takes the last one's place.
export class ParticlePool {
  count = 0;
  /** Where it starts, in world pixels, and its velocity (pixels a second) or its whole travel (pixels). */
  readonly x: Float32Array;
  readonly y: Float32Array;
  readonly vx: Float32Array;
  readonly vy: Float32Array;
  /** The pixel row of the ground it lands on. */
  readonly ground: Float32Array;
  /** Unrounded depth row at the start of a depth-sorted flight (NaN for an ordinary particle). */
  readonly depthFrom: Float32Array;
  /** Clock time it is born, how long it lives, and how old it was when it came to rest on the ground (-1 not yet known). */
  readonly born: Float64Array;
  readonly life: Float32Array;
  readonly landed: Float32Array;
  readonly size: Float32Array;
  readonly angle: Float32Array;
  readonly spin: Float32Array;
  /** Its own phase for a sway or a flutter. */
  readonly phase: Float32Array;
  /** The wind it was born into, for what drifts with it. */
  readonly wind: Float32Array;
  /** The ground point of the one it follows when it was born, to carry it along as that one moves. */
  readonly followX: Float32Array;
  readonly followY: Float32Array;
  /** How high its flight bows above the straight way, in pixels (a shot's arc). */
  readonly arc: Float32Array;
  readonly recipe: Uint16Array;
  /** Its tone for each layer of its shape, overriding the recipe's (0xffff: the recipe's). */
  readonly tone: Uint16Array;
  readonly toneB: Uint16Array;
  /** The row of ground it is sorted in. */
  readonly row: Int32Array;
  /** Who it follows (a person's id), or -1. */
  readonly follow: Int32Array;
  readonly seed: Uint32Array;
  readonly priority: Uint8Array;
  readonly shape: Uint8Array;
  readonly variant: Uint8Array;
  /** Which of its sub-emitters have gone off, one bit each. */
  readonly fired: Uint8Array;
  private readonly floats: readonly Float32Array[];
  constructor(readonly capacity: number) {
    const f = () => new Float32Array(capacity);
    this.x = f();
    this.y = f();
    this.vx = f();
    this.vy = f();
    this.ground = f();
    this.depthFrom = f();
    this.born = new Float64Array(capacity);
    this.life = f();
    this.landed = f();
    this.size = f();
    this.angle = f();
    this.spin = f();
    this.phase = f();
    this.wind = f();
    this.followX = f();
    this.followY = f();
    this.arc = f();
    this.recipe = new Uint16Array(capacity);
    this.tone = new Uint16Array(capacity);
    this.toneB = new Uint16Array(capacity);
    this.row = new Int32Array(capacity);
    this.follow = new Int32Array(capacity);
    this.seed = new Uint32Array(capacity);
    this.priority = new Uint8Array(capacity);
    this.shape = new Uint8Array(capacity);
    this.variant = new Uint8Array(capacity);
    this.fired = new Uint8Array(capacity);
    this.floats = [
      this.x, this.y, this.vx, this.vy, this.ground, this.depthFrom, this.life, this.landed, this.size, this.angle,
      this.spin, this.phase, this.wind, this.followX, this.followY, this.arc,
    ];
  }
  /** A fresh slot at the end, or -1 when full. */
  take(): number {
    return this.count < this.capacity ? this.count++ : -1;
  }
  /** Ends particle `i`: the last live one moves into its slot. */
  free(i: number): void {
    const last = --this.count;
    if (i === last) return;
    for (const a of this.floats) a[i] = a[last];
    this.born[i] = this.born[last];
    this.recipe[i] = this.recipe[last];
    this.tone[i] = this.tone[last];
    this.toneB[i] = this.toneB[last];
    this.row[i] = this.row[last];
    this.follow[i] = this.follow[last];
    this.seed[i] = this.seed[last];
    this.priority[i] = this.priority[last];
    this.shape[i] = this.shape[last];
    this.variant[i] = this.variant[last];
    this.fired[i] = this.fired[last];
  }
  clear(): void {
    this.count = 0;
  }
}
