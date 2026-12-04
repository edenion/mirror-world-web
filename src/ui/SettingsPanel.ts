import type { AudioManager } from '@audio/AudioManager';
import { TapCalibration, CALIBRATION_TAPS } from '@core/clock/TapCalibration';
import { SettingsSchema, type Settings, type Reflection } from '@schema/settings.schema';
import type { PlayMode } from '@schema/mode.schema';

const key = 'mirror-world.settings.v1';
const pulseMap = [{ beat: 0, timeSec: 0, bpm: 120 }];
export function readSettings(): Settings {
  try { return SettingsSchema.parse(JSON.parse(localStorage.getItem(key) ?? '{}')); }
  catch { return SettingsSchema.parse({}); }
}

export class SettingsPanel {
  private readonly taps = new TapCalibration();
  private readonly dialog: HTMLDialogElement;
  private readonly tapPad: HTMLButtonElement;
  private readonly startButton: HTMLButtonElement;
  private readonly result: HTMLElement;
  private readonly dots: NodeListOf<HTMLElement>;
  private readonly slider: HTMLInputElement;
  private readonly value: HTMLOutputElement;
  private readonly quality: HTMLSelectElement;
  private readonly actual: HTMLElement;
  private active = false;
  private generation = 0;
  private frame = 0;
  private lit = false;

  constructor(host: HTMLElement, readonly settings: Settings, private readonly audio: AudioManager,
    private readonly applyOffset: (ms: number) => void, applyReflection: (mode: Reflection) => Promise<void>,
    signal: AbortSignal, onModeChange: (mode: PlayMode) => void) {
    this.dialog = host.querySelector('#settings')!;
    this.tapPad = this.dialog.querySelector('#tap-pad')!;
    this.startButton = this.dialog.querySelector('#calibrate')!;
    this.result = this.dialog.querySelector('#cal-result')!;
    this.dots = this.dialog.querySelectorAll('.cal-taps i');
    this.slider = this.dialog.querySelector('#offset')!;
    this.value = this.dialog.querySelector('#offset-value')!;
    this.quality = this.dialog.querySelector('#reflection')!;
    this.actual = this.dialog.querySelector('#actual-reflection')!;
    this.quality.value = settings.reflection;
    this.showValue();
    const opts = { signal };
    const mode = this.dialog.querySelector<HTMLSelectElement>('#play-mode')!;
    const detail = this.dialog.querySelector<HTMLElement>('#mode-detail')!;
    const describeMode = (): void => {
      detail.textContent = (settings.mode === 'hardcore' ? '无起跳金环 · PERFECT ±35 ms / GOOD ±70 ms。'
        : '起跳金环开启 · PERFECT ±45 ms / GOOD ±90 ms。') + '下次开局生效。';
    };
    mode.value = settings.mode;
    describeMode();
    mode.addEventListener('change', () => {
      settings.mode = mode.value as PlayMode;
      describeMode();
      this.save();
      onModeChange(settings.mode);
    }, opts);
    this.dialog.querySelector('#close-settings')!.addEventListener('click', () => this.dialog.close(), opts);
    this.dialog.addEventListener('close', () => this.stop(), opts);
    this.startButton.addEventListener('click', () => void this.start(), opts);
    this.tapPad.addEventListener('pointerdown', e => {
      if (e.isPrimary && e.button === 0) { e.preventDefault(); this.tap(e.timeStamp); }
    }, opts);
    this.tapPad.addEventListener('click', e => { if (e.detail === 0) this.tap(e.timeStamp); }, opts);
    this.dialog.addEventListener('keydown', e => {
      if (this.active && e.code === 'Space' && (e.target === this.tapPad || e.target === this.dialog)) {
        e.preventDefault(); e.stopPropagation(); if (!e.repeat) this.tap(e.timeStamp);
      }
    }, opts);
    this.slider.addEventListener('input', () => {
      this.stop(); this.setOffset(this.slider.valueAsNumber);
      this.result.textContent = '已应用手动补偿。';
      this.save();
    }, opts);
    this.quality.addEventListener('change', async () => {
      this.quality.disabled = true;
      const next = this.quality.value as Reflection;
      try {
        await applyReflection(next);
        if (signal.aborted) return;
        this.settings.reflection = next;
        this.save();
      } catch (error) {
        this.quality.value = this.settings.reflection;
        this.actual.textContent = '切换失败：' + (error as Error).message;
      } finally { this.quality.disabled = false; }
    }, opts);
    signal.addEventListener('abort', () => this.stop(), { once: true });
    document.addEventListener('visibilitychange', () => { if (document.hidden) this.stop(); }, opts);
  }

  get open(): boolean { return this.dialog.open; }
  show(): void { this.dialog.showModal(); }
  describeQuality(text: string): void { this.actual.textContent = text; }

  private showValue(): void {
    const ms = this.settings.offsetMs;
    this.slider.value = String(ms);
    this.value.value = (ms > 0 ? '+' : '') + ms + ' ms';
  }
  private setOffset(ms: number): void {
    this.settings.offsetMs = ms;
    this.showValue();
    this.applyOffset(ms);
  }
  private save(): void {
    try { localStorage.setItem(key, JSON.stringify(this.settings)); }
    catch { this.result.textContent += ' 浏览器未允许保存，当前页面已应用。'; }
  }

  private async start(): Promise<void> {
    this.stop();
    const generation = this.generation;
    this.startButton.disabled = true;
    try {
      await this.audio.unlock();
      if (generation !== this.generation || !this.open || document.hidden) return;
      const first = this.audio.getCurrentTimeSec() + 0.35;
      this.taps.start(first);
      for (const dot of this.dots) { dot.classList.remove('rejected'); dot.removeAttribute('title'); }
      this.audio.startMetronome(first, pulseMap);
      this.active = true;
      this.tapPad.disabled = false;
      this.tapPad.focus();
      this.result.textContent = '跟随听到的节拍，连续点按 8 次。';
      this.progress();
      this.pulse();
    } catch (error) {
      this.stop();
      this.result.textContent = '节拍器启动失败：' + (error as Error).message;
    }
  }
  private readonly pulse = (): void => {
    const phase = this.taps.phase(this.audio.getOutputTimeSec());
    const lit = phase >= 0 && phase % 1 < 0.24;
    if (this.lit !== lit) { this.lit = lit; this.tapPad.classList.toggle('on-beat', lit); }
    this.frame = requestAnimationFrame(this.pulse);
  };
  private tap(ms: number): void {
    if (!this.active) return;
    const stamp = ms > 1e12 ? ms - performance.timeOrigin : ms;
    if (!this.taps.tap(this.audio.getOutputTimeSec(stamp))) return;
    this.progress();
    if (this.taps.count < CALIBRATION_TAPS) return;
    this.stop();
    for (let i = 0; i < this.dots.length; i++) {
      const inlier = this.taps.isInlier(i);
      this.dots[i].classList.toggle('rejected', !inlier);
      this.dots[i].title = this.taps.sampleMs(i).toFixed(1) + (inlier ? ' ms' : ' ms（剔除）');
    }
    if (this.taps.kept < 5) { this.result.textContent = '这组点击较分散，请重新跟拍 8 次。'; return; }
    this.setOffset(this.taps.offsetMs);
    this.result.textContent = '已采样 8 次，采用 ' + this.taps.kept + ' 次，平均补偿 ' + this.value.value + '。';
    this.save();
  }
  private progress(): void {
    this.tapPad.textContent = this.taps.count + ' / 8';
    for (let i = 0; i < this.dots.length; i++) this.dots[i].classList.toggle('sampled', i < this.taps.count);
  }
  private stop(): void {
    this.generation++;
    cancelAnimationFrame(this.frame);
    this.audio.stopMetronome();
    this.active = this.lit = false;
    this.tapPad.classList.remove('on-beat');
    this.tapPad.disabled = true;
    this.startButton.disabled = false;
  }
}
