import { GameState } from '@core/fsm/GameState';
import type { RunSnapshot } from '@core/fsm/GameRun';
import type { Track } from '@core/chart/Track';

const percentText = Array.from({ length: 101 }, (_, i) => i + '%');
const countText = ['GO', '1', '2', '3', '4'];
const opacity = Array.from({ length: 33 }, (_, i) => String(i / 32));
const ringScale = Array.from({ length: 33 }, (_, i) => 'scale(' + (1 + 0.22 * i / 32) + ')');
const causes = { spike: '碰到了尖刺', gap: '落进了断层', wall: '撞上了高台' } as const;

export class HudController {
  public readonly action = document.querySelector<HTMLButtonElement>('#action')!;
  private readonly actionText = this.action.firstChild as Text;
  public readonly pause = document.querySelector<HTMLButtonElement>('#pause')!;
  private readonly header = document.querySelector<HTMLElement>('#hud')!;
  private readonly overlay = document.querySelector<HTMLElement>('#overlay')!;
  private readonly tools = this.overlay.querySelector<HTMLElement>('#game-tools')!;
  private readonly replays = this.overlay.querySelector<HTMLElement>('#replay-tools')!;
  private readonly watch = this.overlay.querySelector<HTMLButtonElement>('#watch-replay')!;
  private readonly download = this.overlay.querySelector<HTMLButtonElement>('#export-replay')!;
  private readonly summary = this.overlay.querySelector<HTMLElement>('#result-summary')!;
  private readonly bar = this.header.querySelector('progress')!;
  private readonly percent = this.header.querySelector('#percent')!.firstChild as Text;
  private readonly combo = this.header.querySelector('#combo')!.firstChild as Text;
  private readonly gradeElement = this.header.querySelector<HTMLOutputElement>('#grade')!;
  private readonly grade = this.gradeElement.firstChild as Text;
  private readonly bonus = this.header.querySelector<HTMLElement>('#spring-bonus')!;
  private readonly crossing = this.header.querySelector<HTMLOutputElement>('#world-crossing')!;
  private readonly crossingText = this.crossing.firstChild as Text;
  private readonly title = this.overlay.querySelector('#title')!.firstChild as Text;
  private readonly hint = this.overlay.querySelector('#hint')!.firstChild as Text;
  private comboText: string[] = [];
  private lastBeat = 1;
  private state = GameState.Boot;
  private shownProgress = -1;
  private shownCombo = -1;
  private shownGrade = ' ';
  private lastFeedbackUntil = -1;
  private visibleUntil = 0;
  private shownCount = -1;
  private ringFrame = -1;
  private warningFrame = 0;
  private readonly warning = document.querySelector<HTMLElement>('#flip-warning')!;
  private readonly count = this.header.querySelector<HTMLElement>('#count-in')!;

  private readonly countNumber = this.count.querySelector('strong')!.firstChild as Text;
  private readonly countCaption = this.count.querySelector('small')!.firstChild as Text;
  private readonly ring = this.count.querySelector('i')!;

  public countIn(remaining: number, go = false): void {
    const digit = this.state !== GameState.Playing ? -1 : remaining > 0 ? Math.ceil(remaining) : go ? 0 : -1;
    if (digit !== this.shownCount) {
      this.shownCount = digit;
      this.count.hidden = digit < 0;
      if (digit >= 0) {
        this.countNumber.data = countText[digit];
        this.countCaption.data = digit === 0 ? '开跑' : '预备';
        this.count.classList.toggle('go', digit === 0);
      }
    }
    if (digit < 0) return;
    const frame = Math.round((digit - remaining) * 32);
    if (frame === this.ringFrame) return;
    this.ringFrame = frame;
    this.ring.style.transform = ringScale[frame];
    this.ring.style.opacity = opacity[32 - frame];
  }

  public flipWarning(strength: number): void {
    const frame = this.state === GameState.Playing && this.shownCount < 0 ? Math.round(strength * 32) : 0;
    if (frame === this.warningFrame) return;
    this.warningFrame = frame;
    this.warning.hidden = frame === 0;
    this.warning.style.opacity = opacity[frame];
  }
  private openingHint = '';
  private restartHint = '轻触任意位置或按空格，从第 0 拍重新开始。';

  public load(track: Track, startBeat = 0): void {
    this.lastBeat = track.lastBeat;
    const opening = track.tiles.slice(startBeat,startBeat+5);
    const safeIntro = opening.length === 5 && opening.every(t => t.type === 'normal' && t.elevation === opening[0].elevation);
    this.openingHint = (safeIntro ? '先听四拍，小墨点会自己跳。' : '小墨点随鼓点前进。') +
      '金环收拢到内圈时，轻触、按空格或 ↑ 大跳。';
    this.restartHint = '轻触任意位置或按空格，从第 ' + startBeat + ' 拍重新开始。';
    this.comboText = Array.from({ length: 2 * track.tiles.length + 1 }, (_, i) => String(i));
    this.overlay.querySelector('#track-name')!.textContent = track.data.meta.title + ' · ' + track.lastBeat + ' 拍';
  }

  public message(text: string): void { this.hint.data = text; }

  public result(beat: number, totals: { PERFECT: number; GOOD: number; MISS: number }, replay: boolean): void {
    this.summary.textContent = (replay ? '录像回放　' : '') + '第 ' + Number(beat.toFixed(4)) + ' 拍　　PERFECT ' +
      totals.PERFECT + '　GOOD ' + totals.GOOD + '　MISS ' + totals.MISS;
  }

  public update(s: Readonly<RunSnapshot>): void {
    const atGate = s.state === GameState.Playing && s.portalBeat >= 0 && s.beat-s.portalBeat < 1.5;
    if (this.crossing.hidden === atGate) this.crossing.hidden = !atGate;
    if (atGate) {
      const label = s.innerWorld ? '进入里世界' : '返回表世界';
      if (this.crossingText.data !== label) this.crossingText.data = label;
    }
    const progress = this.lastBeat ? Math.floor(100 * s.beat / this.lastBeat) : 100;
    if (this.shownProgress !== progress) {
      this.shownProgress = progress;
      this.bar.value = progress;
      this.percent.data = percentText[progress];
    }
    if (this.shownCombo !== s.combo) {
      this.shownCombo = s.combo;
      this.combo.data = this.comboText[s.combo];
    }
    // Give a newly presented verdict reading time even if the renderer skipped its input frame.
    if (this.lastFeedbackUntil !== s.feedbackUntil) {
      this.lastFeedbackUntil = s.feedbackUntil;
      this.visibleUntil = s.judgment && s.state === GameState.Playing
        ? Math.max(s.feedbackUntil,s.beat+0.85) : s.feedbackUntil;
    }
    const active = s.beat < this.visibleUntil;
    const bonus = active && s.springBonus;
    if (this.bonus.hidden === bonus) this.bonus.hidden = !bonus;
    let grade: string = active && s.judgment ? s.judgment : '';
    if (grade === 'GOOD') grade = s.timingSide === 'EARLY' ? 'GOOD · EARLY' : 'GOOD · LATE';
    if (grade === 'MISS' && s.timingSide) grade = s.timingSide === 'EARLY' ? 'EARLY · MISS' : 'LATE · MISS';
    if (this.shownGrade !== grade) {
      this.shownGrade = grade;
      this.grade.data = grade;
      this.gradeElement.dataset.grade = s.judgment ?? '';
    }
    if (this.state === s.state) return;
    this.state = s.state;
    const playing = s.state === GameState.Playing;
    this.overlay.hidden = playing;
    this.header.hidden = s.state === GameState.Menu;
    this.pause.hidden = !playing;
    if (playing) return;
    this.countIn(0);
    this.flipWarning(0);
    const terminal = s.state === GameState.Dead || s.state === GameState.Clear;
    this.tools.hidden = terminal;
    this.replays.hidden = false;
    this.watch.hidden = this.download.hidden = this.summary.hidden = !terminal;
    this.action.hidden = false;
    switch (s.state) {
      case GameState.Menu:
        this.title.data = '镜世界';
        this.hint.data = this.openingHint;
        this.actionText.data = '开始挑战';
        break;
      case GameState.Paused:
        this.title.data = '已暂停';
        this.hint.data = '从刚才的节拍继续。';
        this.actionText.data = '继续';
        break;
      default:
        this.title.data = s.death ? causes[s.death] : '通关';
        this.hint.data = this.restartHint;
        this.actionText.data = '重新开始';
    }
    this.action.focus();
  }
}
