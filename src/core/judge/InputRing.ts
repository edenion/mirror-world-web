/** FIFO of captured audio-context timestamps. On overflow keep the newest inputs. */
export class InputRing {
  private readonly times: Float64Array;
  private readIndex = 0;
  private count = 0;

  constructor(capacity = 64) {
    if (!Number.isSafeInteger(capacity) || capacity < 1) throw new RangeError('capacity');
    this.times = new Float64Array(capacity);
  }

  public push(timeSec: number): void {
    const capacity = this.times.length;
    this.times[(this.readIndex + this.count) % capacity] = timeSec;
    if (this.count === capacity) this.readIndex = (this.readIndex + 1) % capacity;
    else this.count++;
  }

  public peek(): number | undefined {
    return this.count ? this.times[this.readIndex] : undefined;
  }

  public shift(): number | undefined {
    if (this.count === 0) return undefined;
    const timeSec = this.times[this.readIndex];
    this.readIndex = (this.readIndex + 1) % this.times.length;
    this.count--;
    return timeSec;
  }

  public clear(): void {
    this.readIndex = 0;
    this.count = 0;
  }
}
