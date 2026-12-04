import type { ChartData, ChartEventData, TileData } from '@schema/chart.schema';
import { spikeUp, surfaceY } from '@core/physics/Mechanisms';
import { ELEVATION_STEP } from '@core/physics/Kinematics';
import type { Transport } from './Transport';
import { events, tiles, type Lane } from './labels';

const HEIGHT = 276, WAVE = 123, TERRAIN = 185, EVENTS = 236;
const colors: Record<TileData['type'], string> = { normal: '#91bacb', spike: '#fb9789', gap: '#6f828f', spring: '#a3e1ae', portal: '#bea5f8',
  pulse_spike: '#ff646f', elevator: '#61e3d7', fragile: '#e4b6fd' };
export class Timeline {
  private readonly ctx: CanvasRenderingContext2D;
  private readonly marker: CanvasRenderingContext2D;
  private width = 1;
  private origin = 0;
  private scale = 1;
  private lastX = -10;
  private readonly observer: ResizeObserver;
  private drag?: { x: number; origin: number; pan: boolean; resume: boolean };
  private chart: ChartData;
  private chips = new Float32Array(0);
  private readonly chipWidths: Record<ChartEventData['type'],number>;
  private beatLabels: string[] = [];
  private tempoLabels: string[] = [];
  selection = 0;
  zoom = 1;

  constructor(canvas: HTMLCanvasElement, cursor: HTMLCanvasElement, private readonly pan: HTMLInputElement,
    private readonly audio: Transport, chart: ChartData,
    private readonly select: (sec: number, lane?: Lane, event?: ChartEventData, tempoBeat?: number) => void,
    private readonly resume: () => void) {
    this.chart = chart;
    this.ctx = canvas.getContext('2d')!;
    this.marker = cursor.getContext('2d')!;
    this.ctx.font = '11px "Microsoft YaHei", sans-serif';
    const labelWidth = (type: ChartEventData['type']) => this.ctx.measureText(events[type]).width + 12;
    this.chipWidths = { mirror_flip: labelWidth('mirror_flip'), camera_angle: labelWidth('camera_angle'),
      color_theme: labelWidth('color_theme'), ripple_pulse: labelWidth('ripple_pulse') };
    this.observer = new ResizeObserver(() => {
      const width = canvas.clientWidth;
      if (!width) return;
      const dpr = Math.min(2, devicePixelRatio);
      this.width = width;
      for (const surface of [canvas, cursor]) {
        surface.width = Math.round(width*dpr);
        surface.height = Math.round(HEIGHT*dpr);
        surface.getContext('2d')!.setTransform(dpr,0,0,dpr,0,0);
      }
      this.viewport(this.origin);
    });
    this.observer.observe(canvas);
    pan.addEventListener('input', () => this.viewport(Number(pan.value)));
    canvas.addEventListener('wheel', e => {
      e.preventDefault();
      if (e.ctrlKey || e.metaKey) this.setZoom(this.zoom * (e.deltaY < 0 ? 1.25 : 0.8), this.timeAt(e.offsetX));
      else this.viewport(this.origin + (e.deltaX || e.deltaY) / this.scale);
    }, { passive: false });
    canvas.addEventListener('pointerdown', e => {
      if (e.button !== 0 && e.button !== 1) return;
      e.preventDefault();
      canvas.setPointerCapture(e.pointerId);
      const pan = e.button === 1 || e.shiftKey;
      this.drag = { x: e.offsetX, origin: this.origin, pan, resume: !pan && audio.playing };
      if (!pan) {
        audio.pause();
        this.pick(e.offsetX,e.offsetY);
      }
    });
    canvas.addEventListener('pointermove', e => {
      if (!this.drag) return;
      if (this.drag.pan) this.viewport(this.drag.origin + (this.drag.x-e.offsetX)/this.scale);
      else this.select(this.timeAt(e.offsetX));
    });
    const end = () => {
      const play = this.drag?.resume;
      this.drag = undefined;
      if (play) this.resume();
    };
    canvas.addEventListener('pointerup', end);
    canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('lostpointercapture', end);
  }

  private timeAt(x: number): number { return this.origin + x/this.scale; }
  private x(beat: number): number { return (this.audio.beatTime(beat)-this.origin)*this.scale; }
  private pick(x: number, y: number): void {
    const sec = this.timeAt(x);
    if (y < WAVE) { this.select(sec); return; }
    if (y < TERRAIN) {
      const beat = Math.max(0, Math.min(this.chart.tiles.length-1, Math.floor(this.audio.clock.secondsToBeat(sec-this.audio.offset))));
      this.select(this.audio.beatTime(beat),'tiles');
      return;
    }
    if (y < EVENTS) {
      for (let i = this.chart.events.length-1; i >= 0; i--) {
        const k = i*3;
        if (x >= this.chips[k] && x <= this.chips[k+1] && y >= this.chips[k+2] && y <= this.chips[k+2]+17) {
          const e = this.chart.events[i];
          this.select(this.audio.beatTime(e.beat),'events',e);
          return;
        }
      }
      this.select(sec,'events');
    } else {
      for (let i = this.chart.timingPoints.length-1; i >= 0; i--) {
        const beat = this.chart.timingPoints[i].beat, left = this.x(beat);
        if (x >= left && x < left+55) { this.select(this.audio.beatTime(beat),'timingPoints',undefined,beat); return; }
      }
      this.select(sec,'timingPoints');
    }
  }
  setZoom(value: number, anchor = this.audio.position): void {
    const x = Math.max(0, Math.min(this.width, (anchor - this.origin)*this.scale));
    this.zoom = Math.max(0.25, Math.min(8, value));
    this.viewport(anchor - x/(105*this.zoom));
  }
  configure(chart: ChartData): void {
    this.chart = chart;
    this.beatLabels = chart.tiles.map(tile => String(tile.beat));
    this.tempoLabels = chart.timingPoints.map(point => point.bpm + ' BPM');
    this.viewport(this.audio.start);
  }
  reveal(sec: number): void {
    if (sec < this.origin || (sec > this.timeAt(this.width-8) && this.timeAt(this.width) < this.audio.end-0.001)) {
      this.viewport(sec - 0.15*this.width/this.scale);
    }
  }
  private viewport(left: number): void {
    this.scale = 105 * this.zoom;
    const max = Math.max(this.audio.start, this.audio.end-this.width/this.scale);
    this.origin = Math.max(this.audio.start, Math.min(max, left));
    if (Number(this.pan.min) !== this.audio.start || !this.pan.min) this.pan.min = String(this.audio.start);
    if (Number(this.pan.max) !== max || !this.pan.max) this.pan.max = String(max);
    this.pan.valueAsNumber = this.origin;
    this.pan.disabled = max === this.audio.start;
    this.draw();
  }

  draw(): void {
    const c = this.ctx, w = this.width, audio = this.audio;
    c.fillStyle = '#192936'; c.fillRect(0,0,w,HEIGHT);
    c.fillStyle = '#213644'; c.fillRect(0,30,w,WAVE-30);
    c.fillStyle = '#1d303d'; c.fillRect(0,TERRAIN,w,EVENTS-TERRAIN);
    const first = Math.max(0, Math.floor(audio.clock.secondsToBeat(this.origin-audio.offset))-1);
    const last = Math.min(this.chart.tiles.length-1, Math.ceil(audio.clock.secondsToBeat(this.timeAt(w)-audio.offset))+1);
    c.font = '11px "Consolas", monospace'; c.textAlign = 'left';
    for (let i = first; i <= last; i++) {
      const x = Math.round(this.x(i)) + 0.5;
      c.fillStyle = i%4 === 0 ? '#47606d' : '#334b58'; c.fillRect(x,0,1,HEIGHT);
      if (i%4 === 0 || this.x(i+1)-x >= 38) {
        c.fillStyle = i%4 === 0 ? '#eef8fa' : '#9db1b9'; c.fillText(this.beatLabels[i],x+5,20);
      }
    }
    const mid = (30+WAVE)/2, peaks = audio.peaks;
    c.fillStyle = '#436575'; c.fillRect(0,mid,w,1);
    if (peaks) {
      c.fillStyle = '#85dbd5';
      for (let x = 0; x < w; x++) {
          const next = this.timeAt(x+1)-audio.bufferOrigin;
          const lo = Math.max(0,Math.floor((this.timeAt(x)-audio.bufferOrigin)*peaks.perSecond));
          const hi = Math.min(peaks.low.length, Math.max(lo+1, Math.ceil(next*peaks.perSecond)));
          if (next <= 0 || lo >= hi) continue;
        let low = 0, high = 0;
        for (let k = lo; k < hi; k++) { low = Math.min(low,peaks.low[k]); high = Math.max(high,peaks.high[k]); }
        c.fillRect(x, mid-43*Math.min(1,high*1.75), 1, Math.max(1,43*(Math.min(1,high*1.75)-Math.max(-1,low*1.75))));
      }
    }
    const selectedX = this.x(this.selection);
    c.fillStyle = '#ffffff0d';
    c.fillRect(selectedX, WAVE, this.x(this.selection+1)-selectedX, HEIGHT-WAVE);
    for (let i = first; i <= last; i++) {
      const t = this.chart.tiles[i], x = this.x(i)+3, width = Math.max(2,this.x(i+1)-x-3);
      const y = TERRAIN-17-Math.min(6,t.elevation)*3;
      c.fillStyle = colors[t.type];
      if (t.type === 'gap') { for (let dx=0; dx<width; dx+=7) c.fillRect(x+dx,y,3,2); }
      else if (t.type === 'spike') {
        c.beginPath(); c.moveTo(x,y+3); c.lineTo(x+width/2,y-14); c.lineTo(x+width,y+3); c.fill();
      } else if (t.type === 'elevator' || t.type === 'pulse_spike') {
        for (let dx = 0; dx < width; dx += 2) {
          const time = i + dx / width;
          const lift = t.type === 'elevator' ? surfaceY(t,time)/ELEVATION_STEP - t.elevation : Number(spikeUp(t,time));
          c.fillRect(x+dx,y-10*lift,2,3);
        }
        if (width > 36) c.fillText(tiles[t.type],x,y-15);
      } else if (t.type === 'fragile') {
        c.fillRect(x,y,width*0.48,5); c.fillRect(x+width*0.52,y+1,width*0.48,5);
        if (width > 28) c.fillText(tiles[t.type],x,y-4);
      } else {
        c.fillRect(x,y,width,5);
        if (t.type !== 'normal' && width>24) c.fillText(tiles[t.type],x,y-4);
      }
    }
    c.font = '11px "Microsoft YaHei", sans-serif';
    let lastEnd = -1;
    if (this.chips.length !== this.chart.events.length*3) this.chips = new Float32Array(this.chart.events.length*3);
    for (let i = 0; i < this.chart.events.length; i++) {
      const e = this.chart.events[i], k = i*3;
      const x = this.x(e.beat);
      this.chips[k] = Infinity;
      if (x < -110 || x > w) continue;
      const y = x < lastEnd ? TERRAIN+27 : TERRAIN+7;
      const width = this.chipWidths[e.type];
      this.chips[k] = x; this.chips[k+1] = x+width; this.chips[k+2] = y;
      c.fillStyle = '#493f65'; c.fillRect(x+2,y,width,17);
      c.fillStyle = '#d9c7fd'; c.fillRect(x,y,2,17); c.fillText(events[e.type],x+6,y+12);
      lastEnd = x+width;
    }
    for (let i = 0; i < this.chart.timingPoints.length; i++) {
      const t = this.chart.timingPoints[i];
      const x = this.x(t.beat);
      if (x < -60 || x > w) continue;
      c.fillStyle = '#efc283'; c.fillRect(x,EVENTS+9,2,21); c.fillText(this.tempoLabels[i],x+6,EVENTS+23);
    }
    c.fillStyle = '#435662';
    c.fillRect(0,29,w,1); c.fillRect(0,WAVE,w,1); c.fillRect(0,TERRAIN,w,1); c.fillRect(0,EVENTS,w,1);
    this.lastX = -10;
    this.cursor(this.audio.position,true);
  }

  cursor(sec: number, clear = false): void {
    const x = Math.round((sec-this.origin)*this.scale);
    if (!clear && x === this.lastX) return;
    const c = this.marker;
    if (clear) c.clearRect(0,0,this.width,HEIGHT);
    else c.clearRect(this.lastX-6,0,13,HEIGHT);
    c.fillStyle = '#ffd09b'; c.fillRect(x,0,1.5,HEIGHT);
    c.beginPath(); c.moveTo(x-5,0); c.lineTo(x+6,0); c.lineTo(x+1,8); c.fill();
    this.lastX = x;
  }
}
