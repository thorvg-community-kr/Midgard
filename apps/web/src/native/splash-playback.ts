/** Samples between authored frames while the renderer can keep up with the source animation. */
export class SplashPlayback {
  private readonly frameMs: number;
  private readonly samplesPerFrame: number;
  private readonly finalSample: number;
  private sample: number;
  displayedFrame = 0;
  nextAt: number;

  constructor(info: { totalFrames: number; fps: number }, private readonly reducedMotion: boolean) {
    this.frameMs = 1000 / info.fps;
    this.samplesPerFrame = Math.max(1, Math.floor(60 / info.fps + 1e-5));
    this.finalSample = Math.max(0, Math.ceil(info.totalFrames) - 1) * this.samplesPerFrame;
    this.sample = reducedMotion ? this.finalSample : 0;
    this.nextAt = performance.now();
  }

  get finished(): boolean {
    return this.sample > this.finalSample;
  }

  draw(render: (frame: number) => void): void {
    const sample = this.sample;
    this.displayedFrame = sample / this.samplesPerFrame;
    render(this.displayedFrame);
    const now = performance.now();
    if (sample === this.finalSample) {
      ++this.sample;
      // Give the final authored frame its full interval before handing off.
      this.nextAt = now + (this.reducedMotion ? 0 : this.frameMs);
      return;
    }
    const sampleMs = this.frameMs / this.samplesPerFrame, late = now - this.nextAt;
    // Shed intermediate samples first when busy. Every source frame still plays in order.
    this.sample = late > sampleMs ? (Math.floor(sample / this.samplesPerFrame) + 1) * this.samplesPerFrame : sample + 1;
    if (late > this.frameMs * 2) this.nextAt = now;
    this.nextAt += (this.sample - sample) * sampleMs;
  }
}
