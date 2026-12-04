import { GameState } from '@core/fsm/GameState';
import type { RunSnapshot } from '@core/fsm/GameRun';
import type { Track } from '@core/chart/Track';

const percentText = Array.from({ length: 101 }, (_, i) => i + '%');
const countText = ['', '预备　1', '预备　2', '预备　3', '预备　4'];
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
  private readonly grade = this.header.querySelector('#grade')!.firstChild as Text;
  private readonly title = this.overlay.querySelector('#title')!.firstChild as Text;
  private readonly hint = this.overlay.querySelector('#hint')!.firstChild as Text;
  private comboText: string[] = [];
  private lastBeat = 1;
  private state = GameState.Boot;
  private shownProgress = -1;
  private shownCombo = -1;
  private shownGrade = ' ';
  private shownCount = 0;
  private readonly count = this.header.querySelector<HTMLElement>('#count-in')!;

  public countIn(value: number): void {
    if (this.state !== GameState.Playing) value = 0;
    if (value === this.shownCount) return;
    this.shownCount = value;
    this.count.hidden = value === 0;
    (this.count.firstChild as Text).data = countText[value];
  }
  private restartHint = '轻触任意位置或按空格，从第 0 拍重新开始。';

  public load(track: Track, startBeat = 0): void {
    this.lastBeat = track.lastBeat;
    this.restartHint = '轻触任意位置或按空格，从第 ' + startBeat + ' 拍重新开始。';
    this.comboText = Array.from({ length: track.tiles.length + 1 }, (_, i) => String(i));
    this.overlay.querySelector('#track-name')!.textContent = track.data.meta.title + ' · ' + track.lastBeat + ' 拍';
  }

  public message(text: string): void { this.hint.data = text; }

  public result(beat: number, totals: { PERFECT: number; GOOD: number; MISS: number }, replay: boolean): void {
    this.summary.textContent = (replay ? '录像回放　' : '') + '第 ' + Number(beat.toFixed(4)) + ' 拍　　PERFECT ' +
      totals.PERFECT + '　GOOD ' + totals.GOOD + '　MISS ' + totals.MISS;
  }

  public update(s: Readonly<RunSnapshot>): void {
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
    const grade = s.judgment && s.judgment !== 'MISS' && s.beat < s.feedbackUntil ? s.judgment : '';
    if (this.shownGrade !== grade) {
      this.shownGrade = grade;
      this.grade.data = grade;
    }
    if (this.state === s.state) return;
    this.state = s.state;
    const playing = s.state === GameState.Playing;
    this.overlay.hidden = playing;
    this.header.hidden = s.state === GameState.Menu;
    this.pause.hidden = !playing;
    if (playing) return;
    this.countIn(0);
    const terminal = s.state === GameState.Dead || s.state === GameState.Clear;
    this.tools.hidden = terminal;
    this.replays.hidden = false;
    this.watch.hidden = this.download.hidden = this.summary.hidden = !terminal;
    this.action.hidden = false;
    switch (s.state) {
      case GameState.Menu:
        this.title.data = '镜世界';
        this.hint.data = '落地时轻触、按空格或 ↑ 大跳，越过尖刺、断层和高台。';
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
