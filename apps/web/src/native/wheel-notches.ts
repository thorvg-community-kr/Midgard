/** Browsers report one notch of a mouse wheel as different amounts; these rules turn any report into notches. */
export const wheelRules = {
  /** A pixel delta this large or larger may be one notch of a notched wheel; smaller ones come from a touchpad. */
  notchLeast: 20,
  /** Pixels taken for one notch until the device has shown its own (Chrome on Windows). */
  notchGuess: 100,
  /** Lines in one notch, where the browser reports lines (Firefox). */
  notchLines: 3,
};

/**
 * Counts wheel notches toward the screen (positive) for one device. A notched wheel sends the same pixel amount for
 * every notch (53 in Chrome on Linux, 100 on Windows), so the smallest amount seen twice in a row is taken as one
 * notch; a touchpad's varying amounts are divided by the same notch and stay fractional.
 */
export class WheelNotches {
  private notchPixels = 0;
  private last = -1;
  notches(deltaY: number, deltaMode: number): number {
    if (deltaMode === 1) return -deltaY / wheelRules.notchLines;
    if (deltaMode === 2) return -deltaY;
    const size = Math.abs(deltaY);
    if (size >= wheelRules.notchLeast && size === this.last && (!this.notchPixels || size < this.notchPixels))
      this.notchPixels = size;
    this.last = size;
    return -deltaY / (this.notchPixels || wheelRules.notchGuess);
  }
}
