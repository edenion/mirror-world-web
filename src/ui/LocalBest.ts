import { z } from 'zod';

const Best = z.object({
  progress: z.number().int().min(0).max(100),
  combo: z.number().int().nonnegative(),
});

/** Storage is touched at menu/round boundaries, never from the render loop. */
export class LocalBest {
  private readonly key: string;
  progress = 0;
  combo = 0;

  constructor(chartId: string) {
    this.key = 'mirror-world.best.' + chartId;
    this.refresh();
  }

  private refresh(): void {
    try {
      const raw = localStorage.getItem(this.key);
      if (!raw) return;
      const stored = Best.parse(JSON.parse(raw));
      this.progress = Math.max(this.progress, stored.progress);
      this.combo = Math.max(this.combo, stored.combo);
    } catch { /* Private browsing and stale records still allow a session best. */ }
  }

  record(progress: number, combo: number): void {
    this.refresh();
    if (progress <= this.progress && combo <= this.combo) return;
    this.progress = Math.max(this.progress, progress);
    this.combo = Math.max(this.combo, combo);
    try {
      localStorage.setItem(this.key, JSON.stringify({progress:this.progress, combo:this.combo}));
    } catch { /* Retain the in-memory result when storage is unavailable. */ }
  }
}
