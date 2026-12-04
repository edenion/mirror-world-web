import { ReplaySchema, type ReplayPayload, type ReplayInputEvent } from '@schema/replay.schema';
import type { Track } from '../chart/Track';
import type { PlayMode } from '@schema/mode.schema';
export type { ReplayPayload, ReplayInputEvent } from '@schema/replay.schema';

export function startBeatOf(replay: ReplayPayload): number {
  const first = replay.inputs[0];
  return first?.action === 'START' ? first.beatTime : 0;
}

export function parseReplay(json: string, track: Track): ReplayPayload {
  let value: unknown;
  try { value = JSON.parse(json); } catch { throw new Error('录像 JSON 语法错误。'); }
  const result = ReplaySchema.safeParse(value);
  if (!result.success) {
    const issue = result.error.issues[0];
    throw new Error(issue.path.join('.') + '：' + issue.message);
  }
  if (result.data.chartId !== track.data.meta.id) throw new Error('录像需要谱面 ' + result.data.chartId + '。');
  const invalid = result.data.inputs.findIndex(input => (input.appliedBeat ?? input.beatTime) > track.lastBeat);
  if (invalid !== -1) throw new Error('inputs.' + invalid + '.beatTime 超出谱面终点。');
  return result.data;
}

const PAGE = 2048;
const immediate = (work: () => void) => work();

/** Scalar writes only in the simulation. The browser replenishes pages between input and render tasks. */
export class ReplayRecorder {
  private readonly pages = [new Float64Array(PAGE*2)];
  private used = 0;
  private pending = false;
  constructor(private readonly defer: (work: () => void) => void = immediate) {}

  reset(): void { this.used = 0; }

  prepareBatch(): void {
    // More than two full input-ring drains remain while the replenishment microtask is pending.
    if (!this.pending && this.used + 192 >= this.pages.length * PAGE) {
      this.pending = true;
      this.defer(this.addPage);
    }
  }
  private readonly addPage = (): void => {
    this.pages.push(new Float64Array(PAGE*2));
    this.pending = false;
  };

  record(beat: number, applied = beat): void {
    const page = this.pages[Math.floor(this.used/PAGE)], at = (this.used%PAGE)*2;
    page[at] = beat;
    page[at+1] = applied;
    this.used++;
  }

  snapshot(chartId: string, seed: number, offsetMs: number, start: number, mode: PlayMode = 'standard'): ReplayPayload {
    const prefix = start === 0 ? 0 : 1;
    const inputs = new Array<ReplayInputEvent>(this.used + prefix);
    if (prefix) inputs[0] = { beatTime: start, action: 'START' };
    for (let i = 0; i < this.used; i++) {
      const page = this.pages[Math.floor(i/PAGE)], at = (i%PAGE)*2;
      const input: ReplayInputEvent = { beatTime:page[at], action:'JUMP' };
      if (page[at+1] !== input.beatTime) input.appliedBeat = page[at+1];
      inputs[i+prefix] = input;
    }
    return { chartId, seed, offsetMs, mode, inputs };
  }
}
