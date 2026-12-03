export const MAX_OFFSET_MS = 200;
export const CALIBRATION_TAPS = 8;
const PERIOD = 0.5;

export class TapCalibration {
  private readonly samples = new Float64Array(CALIBRATION_TAPS);
  private readonly scratch = new Float64Array(CALIBRATION_TAPS);
  private first = 0;
  private previous = -1;
  private center = 0;
  private tolerance = 0;
  count = 0;
  kept = 0;
  offsetMs = 0;

  start(firstPulseSec: number): void {
    this.first = firstPulseSec;
    this.previous = -1;
    this.count = this.kept = this.offsetMs = 0;
  }

  phase(contextSec: number): number { return (contextSec - this.first) / PERIOD; }
  sampleMs(i: number): number { return this.samples[i]; }
  isInlier(i: number): boolean { return Math.abs(this.samples[i] - this.center) <= this.tolerance; }

  /** Each physical pulse contributes at most one tap. A skipped pulse starts a fresh series. */
  tap(contextSec: number): boolean {
    const phase = this.phase(contextSec);
    const beat = Math.round(phase);
    if (!Number.isFinite(beat) || beat < 0 || beat <= this.previous || this.count === CALIBRATION_TAPS) return false;
    if (this.previous >= 0 && beat !== this.previous + 1) this.count = 0;
    this.previous = beat;
    this.samples[this.count++] = (phase - beat) * PERIOD * 1000;
    if (this.count === CALIBRATION_TAPS) this.finish();
    return true;
  }

  private median(): number {
    this.scratch.sort();
    return (this.scratch[3] + this.scratch[4]) / 2;
  }

  private finish(): void {
    this.scratch.set(this.samples);
    this.center = this.median();
    for (let i = 0; i < this.count; i++) this.scratch[i] = Math.abs(this.samples[i] - this.center);
    this.tolerance = Math.max(18, Math.min(60, 3 * 1.4826 * this.median()));
    let sum = 0;
    for (let i = 0; i < this.count; i++) {
      if (this.isInlier(i)) {
        sum += this.samples[i];
        this.kept++;
      }
    }
    if (this.kept >= 5) this.offsetMs = Math.max(-MAX_OFFSET_MS, Math.min(MAX_OFFSET_MS, Math.round(sum / this.kept)));
  }
}
