import type { ChartEventData } from '@schema/chart.schema';

interface Transition { beat: number; duration: number; from: number; to: number }

function lastAt<T extends { beat: number }>(keys: readonly T[], beat: number): T | undefined {
  let low = 0;
  let high = keys.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (keys[mid].beat <= beat) low = mid + 1;
    else high = mid;
  }
  return keys[low - 1];
}

class Lane {
  private readonly keys: Transition[] = [];
  constructor(private readonly values: Float64Array, private readonly index: number) {}

  public sample(beat: number): void {
    const key = lastAt(this.keys, beat);
    let value = 0;
    if (key) {
      value = key.to;
      if (beat < key.beat + key.duration) {
        const f = (beat - key.beat) / key.duration;
        value = key.from + (key.to - key.from) * f * f * (3 - 2 * f);
      }
    }
    this.values[this.index] = value;
  }

  public add(event: ChartEventData, target: number, relative = false): void {
    this.sample(event.beat);
    const from = this.values[this.index];
    this.keys.push({ beat: event.beat, duration: event.durationBeats, from, to: relative ? from + target : target });
  }
}

/** All four tracks can be sampled forwards or backwards, including across a pause or restart. */
export class ShowTrack {
  private readonly values = new Float64Array(3);
  private readonly rolls = new Lane(this.values, 0);
  private readonly angles = new Lane(this.values, 1);
  private readonly themes = new Lane(this.values, 2);
  private readonly pulses: ChartEventData[] = [];
  public get roll(): number { return this.values[0]; }
  public get angle(): number { return this.values[1]; }
  public get theme(): number { return this.values[2]; }

  constructor(events: readonly ChartEventData[]) {
    for (const event of events.slice().sort((a, b) => a.beat - b.beat)) {
      const degrees = event.params.angleDeg;
      switch (event.type) {
        case 'mirror_flip':
          this.rolls.add(event, (typeof degrees === 'number' ? degrees : 180) * Math.PI / 180, true);
          break;
        case 'camera_angle':
          this.angles.add(event, Math.min(20, Math.max(-20, typeof degrees === 'number' ? degrees : 12)) * Math.PI / 180);
          break;
        case 'color_theme':
          this.themes.add(event, event.params.theme === 'amethyst' ? 1 : 0);
          break;
        case 'ripple_pulse':
          this.pulses.push(event);
          break;
      }
    }
    this.sample(0);
  }

  public sample(beat: number): void {
    this.rolls.sample(beat);
    this.angles.sample(beat);
    this.themes.sample(beat);
  }

  public pulseAt(beat: number): ChartEventData | undefined {
    return lastAt(this.pulses, beat);
  }
}
