// Full-screen ThorVG passes and canvas compositing both scale with backing pixels.
// Bound supersampling on high-density displays while keeping every CSS pixel.
const scenePixelBudget = 700_000;
const frameMs = 1000 / 60;

export function scenePixelRatio(width: number, height: number, density: number, pixels = scenePixelBudget): number {
  return Math.max(1, Math.min(density, Math.sqrt(pixels / (width * height))));
}

/** Keeps world rendering within its pixel budget. HUD lettering uses the display density. */
export function renderPixelRatio(width: number, height: number, deviceRatio: number, touch: boolean, pixels = scenePixelBudget): number {
  const display = deviceRatio || 1;
  const density = Math.min(display, 1 + (display - 1) * 0.75);
  return scenePixelRatio(width, height, touch ? Math.min(density, 1.75) : density, pixels);
}

const worldPixelBudgets = [scenePixelBudget, 490_000, 390_000, 280_000] as const;

/** Reduces world raster work after sustained missed refreshes. Holding the chosen budget avoids rebaking terrain on jitters. */
export class WorldFrameBudget {
  private tier = 0;
  private sampled = 0;
  private late = 0;

  get pixels(): number {
    return worldPixelBudgets[this.tier];
  }

  record(elapsed: number, cadence: number, drawMs: number): void {
    if (cadence > frameMs || elapsed > 100) {
      this.sampled = this.late = 0;
      return;
    }
    if (elapsed > 18 && drawMs < frameMs) this.late++;
    if (++this.sampled < 12) return;
    if (this.late >= 3 && this.tier < worldPixelBudgets.length - 1) this.tier++;
    this.sampled = this.late = 0;
  }
}

/**
 * The time a frame is drawn for. Frame stamps can be coarse (Firefox rounds them to whole milliseconds, so a 75 Hz
 * display reads 13, 13, 14, 13, 14 ms) while the display presents evenly: drawn at the raw stamps, the world steps 7%
 * short and long frame by frame. Each frame is taken as the last drawn time plus the mean recent interval, pulled
 * toward its stamp: gently (0.08, over eight intervals) while the refresh holds steady within the stamps' rounding,
 * firmly (0.3, over four) while it changes, so a variable refresh is followed within a few frames. A stamp further
 * off than `slack` (a dropped frame, a hitch) is taken as it is. Nothing here sets or limits the frame rate.
 */
export class FrameClock {
  private shown = NaN;
  private raw = NaN;
  private readonly intervals: number[] = [];
  static readonly slack = 2;
  reset(): void {
    this.shown = this.raw = NaN;
    this.intervals.length = 0;
  }
  next(now: number): number {
    const dt = now - this.raw;
    this.raw = now;
    if (!(dt > 0 && dt < 100)) {
      this.intervals.length = 0;
      return this.shown = now;
    }
    const all = this.intervals;
    all.push(dt);
    if (all.length > 8) all.shift();
    const mean = (from: number, to: number) => {
      let sum = 0;
      for (let i = from; i < to; i++) sum += all[i];
      return sum / (to - from);
    };
    const steady = all.length === 8 && Math.max(...all) - Math.min(...all) <= 1.5 && Math.abs(mean(0, 4) - mean(4, 8)) < 0.3,
      predicted = this.shown + (steady ? mean(0, 8) : mean(Math.max(0, all.length - 4), all.length)),
      error = now - predicted;
    this.shown = Math.abs(error) < FrameClock.slack ? predicted + error * (steady ? 0.08 : 0.3) : now;
    return this.shown;
  }
}

/** Presents on a display refresh. Long idle intervals sleep, and input can bring a frame forward. */
export class BrowserFrameLoop {
  private frame = 0;
  private timer = 0;
  private last = -Infinity;
  private due = 0;
  private cadence = 0;
  private drawMs = 0;
  private readonly clock = new FrameClock();
  private readonly started = performance.now();
  private hiddenAt = document.hidden ? this.started : undefined;
  private hiddenTime = 0;
  running = false;

  constructor(
    private readonly draw: (seconds: number) => void,
    private readonly delay: () => number,
    private readonly minimumMs: number,
    private readonly onPresentation?: (elapsed: number, cadence: number, drawMs: number) => void,
  ) {}

  seconds(at = performance.now()): number {
    return ((this.hiddenAt ?? at) - this.started - this.hiddenTime) / 1000;
  }
  start(): void {
    if (this.running) return;
    this.running = true;
    this.wake();
  }
  stop(): void {
    this.running = false;
    this.cancel();
  }
  visibilityChanged(): void {
    if (document.hidden) {
      this.hiddenAt ??= performance.now();
      this.cancel();
    } else {
      if (this.hiddenAt !== undefined) this.hiddenTime += performance.now() - this.hiddenAt;
      this.hiddenAt = undefined;
      this.wake();
    }
  }
  wake(): void {
    if (!this.running || this.hiddenAt !== undefined) return;
    if (this.due > 0) this.due = Math.min(this.due, this.last + this.minimumMs);
    if (this.timer) clearTimeout(this.timer);
    this.timer = 0;
    this.schedule();
  }
  private cancel(): void {
    if (this.frame) cancelAnimationFrame(this.frame);
    if (this.timer) clearTimeout(this.timer);
    this.frame = this.timer = this.due = 0;
    this.last = -Infinity;
    this.clock.reset();
  }
  private schedule(): void {
    if (!this.running || this.hiddenAt !== undefined || this.frame || this.timer) return;
    const remaining = this.due - performance.now();
    if (remaining > 50) {
      this.timer = window.setTimeout(() => {
        this.timer = 0;
        this.schedule();
      }, remaining - 12);
    } else this.frame = requestAnimationFrame(this.onFrame);
  }
  private readonly onFrame = (now: number) => {
    this.frame = 0;
    if (!this.running || this.hiddenAt !== undefined) return;
    if (now + 1 >= this.due) {
      const due = this.due;
      this.onPresentation?.(now - this.last, this.cadence, this.drawMs);
      this.last = now;
      const start = this.onPresentation ? performance.now() : 0;
      try {
        // The frame's own time, not the moment this callback runs: frames are shown evenly, and a clock read a
        // few milliseconds late here and there moved the world unevenly from frame to frame.
        this.draw(this.seconds(this.clock.next(now)));
      } finally {
        if (this.onPresentation) this.drawMs = performance.now() - start;
        // A frame that throws still asks for the next: else the game stands still until the player's next input.
        if (this.running && this.hiddenAt === undefined) {
          const interval = Math.max(this.minimumMs, this.delay() * 1000);
          this.cadence = interval;
          // Keep the phase on 60/90/120 Hz screens. A late frame never causes catch-up draws.
          this.due = (due > 0 && now - due < interval ? due : now) + interval;
          this.schedule();
        }
      }
      return;
    }
    this.schedule();
  };
}
