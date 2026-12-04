import { AudioClock } from '@core/clock/AudioClock';
import { ChartSchemaV1, type ChartData, type ChartEventData, type TileData } from '@schema/chart.schema';

type Lane = 'events' | 'timingPoints' | 'tiles';
const byBeat = (a: { beat: number }, b: { beat: number }) => a.beat - b.beat;
const normal = (beat: number): TileData => ({ beat, type: 'normal', elevation: 0 });

function sourceBeat(raw: unknown, lane: Lane, index: number): unknown {
  if (!raw || typeof raw !== 'object') return;
  const rows = (raw as Record<string, unknown>)[lane];
  return Array.isArray(rows) ? rows[index]?.beat : undefined;
}

export function validateChart(raw: unknown): ChartData {
  const result = ChartSchemaV1.safeParse(raw);
  if (!result.success) {
    throw new Error(result.error.issues.map(issue => {
      const [lane, index] = issue.path;
      const beat = typeof index === 'number' ? sourceBeat(raw, lane as Lane, index) : undefined;
      const where = issue.path.reduce<string>((path, key) => typeof key === 'number' ? path + '[' + key + ']' : path ? path + '.' + key : key, '');
      return where + (typeof beat === 'number' ? '（第 ' + beat + ' 拍）' : '') + '：' + issue.message;
    }).join('\n'));
  }
  result.data.tiles.sort(byBeat);
  result.data.timingPoints.sort(byBeat);
  result.data.events.sort(byBeat);
  return result.data;
}

export class ChartDraft {
  constructor(public readonly data: ChartData) {}

  static create(id: string, beats = 32): ChartDraft {
    return new ChartDraft(validateChart({ version: '1.0.0', meta: {
      id, title: '未命名谱面', audioUrl: 'synth:mirror-pulse', bpm: 120, offsetMs: 0, difficulty: 1,
    }, tiles: Array.from({ length: beats }, (_, i) => normal(i)) }));
  }

  static import(text: string): ChartDraft {
    let raw: unknown;
    try { raw = JSON.parse(text); }
    catch (error) { throw new Error('JSON 语法错误：' + (error as Error).message); }
    return new ChartDraft(validateChart(raw));
  }

  export(): string { return JSON.stringify(validateChart(this.data), null, 2); }

  get lastBeat(): number { return this.data.tiles.length - 1; }

  setTile(beat: number, type: TileData['type'], elevation: number, periodBeats?: number, phaseBeats?: number): void {
    const tile: TileData = { beat, type, elevation };
    if (periodBeats !== undefined) tile.periodBeats = periodBeats;
    if (phaseBeats !== undefined) tile.phaseBeats = phaseBeats;
    this.data.tiles[beat] = tile;
  }

  resize(count: number): void {
    if (!Number.isSafeInteger(count) || count < 1) throw new Error('地块数须为正整数。');
    const { tiles } = this.data;
    while (tiles.length < count) tiles.push(normal(tiles.length));
    if (tiles.length <= count) return;
    tiles.length = count;
    this.data.events = this.data.events.filter(e => e.beat < count);
    this.data.timingPoints = this.data.timingPoints.filter(p => p.beat < count);
  }

  spliceBeat(at: number, insert: boolean): void {
    if (!Number.isInteger(at) || at < 0 || at > this.lastBeat) throw new RangeError('选中拍超出谱面。');
    if (this.lastBeat === 0 && !insert) throw new Error('谱面至少需要一个地块。');
    const { tiles } = this.data;
    if (insert) tiles.splice(at, 0, normal(at));
    else tiles.splice(at, 1);
    for (let i = at; i < tiles.length; i++) tiles[i].beat = i;
    const shift = <T extends { beat: number }>(rows: T[]): T[] => {
      const keep = rows.filter(row => insert || row.beat < at || row.beat >= at + 1);
      for (const row of keep) if (row.beat >= at) row.beat += insert ? 1 : -1;
      return keep;
    };
    this.data.events = shift(this.data.events);
    this.data.timingPoints = shift(this.data.timingPoints);
  }

  putEvent(event: ChartEventData, previous?: ChartEventData): void {
    if (previous) this.removeEvent(previous);
    this.data.events.push(event);
    this.data.events.sort(byBeat);
  }

  removeEvent(event: ChartEventData): void {
    const index = this.data.events.indexOf(event);
    if (index >= 0) this.data.events.splice(index, 1);
  }

  setTempo(beat: number, bpm: number, previousBeat = beat): void {
    this.removeTempo(previousBeat);
    this.removeTempo(beat);
    this.data.timingPoints.push({ beat, bpm });
    this.data.timingPoints.sort(byBeat);
  }

  removeTempo(beat: number): void {
    this.data.timingPoints = this.data.timingPoints.filter(p => p.beat !== beat);
  }
}

/** File time includes the intro. Compare distances in seconds on either side of a tempo change. */
export function snapBeat(clock: AudioClock, fileSec: number, offsetSec: number, lastBeat: number): number {
  const sec = fileSec - offsetSec;
  const left = Math.floor(clock.secondsToBeat(sec));
  const nearest = sec - clock.beatToSeconds(left) <= clock.beatToSeconds(left + 1) - sec ? left : left + 1;
  return Math.min(lastBeat, Math.max(0, nearest));
}
