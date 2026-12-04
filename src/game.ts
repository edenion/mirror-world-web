import { AudioManager } from '@audio/AudioManager';
import type { LevelAudio } from '@audio/LevelAudio';
import { synthOrigin } from '@audio/LevelAudio';
import { windowsFor } from '@core/judge/JudgeSystem';
import { Track } from '@core/chart/Track';
import { AudioClock } from '@core/clock/AudioClock';
import { GameState } from '@core/fsm/GameState';
import { GameRun, type JudgmentListener, type RunCue } from '@core/fsm/GameRun';
import { parseReplay, ReplayRecorder, startBeatOf, type ReplayPayload } from '@core/replay/ReplayRecorder';
import { ReplaySchema } from '@schema/replay.schema';
import type { GameGraphics } from '@render/GameGraphics';
import { HudController } from '@ui/HudController';
import { readSettings, SettingsPanel } from '@ui/SettingsPanel';
import { LocalBest } from '@ui/LocalBest';

interface Playtest { track: Track; audio: AudioManager; song: AudioBuffer; startBeat: number; onExit(): void }
let crownSelected = false;

const levels = [
  {slug:'demo-01', title:'镜面脉冲'},
  {slug:'demo-02', title:'折光夜行'},
  {slug:'demo-03', title:'镜渊螺旋'},
] as const;
type Level = typeof levels[number];

async function loadLevel(level: Level): Promise<Track> {
  const response = await fetch('./charts/' + level.slug + '.json');
  if (!response.ok) throw new Error('无法读取关卡。');
  return Track.parse(await response.json());
}

export async function startGame(test?: Playtest): Promise<void> {
  const slug = new URLSearchParams(location.search).get('level');
  await openLevel(levels.find(level => level.slug === slug) ?? levels[0], test);
}

async function openLevel(level: Level, test?: Playtest, loaded?: Track): Promise<void> {
  const host = document.querySelector<HTMLElement>('#game')!;
  host.replaceChildren(document.querySelector<HTMLTemplateElement>('#game-view')!.content.cloneNode(true));
  const hud = new HudController();
  const track = test?.track ?? loaded ?? await loadLevel(level);
  const audio = test?.audio ?? new AudioManager();
  const clock = new AudioClock(audio);
  const prefs = readSettings();
  const meta = track.data.meta;
  const best = test ? undefined : new LocalBest(meta.id);
  const bestText = host.querySelector<HTMLElement>('#level-best')!;
  function showBest(): void {
    if (best) bestText.textContent = '最佳进度 ' + best.progress + '% · 最高连击 ' + best.combo;
  }
  function saveBest(): void {
    if (!best || game.replaying || game.view.state === GameState.Menu) return;
    const progress = track.lastBeat ? Math.floor(100 * game.view.beat / track.lastBeat) : 100;
    best.record(progress,game.view.peakCombo);
    showBest();
  }
  clock.configure(meta.bpm, meta.offsetMs, prefs.offsetMs, track.data.timingPoints);
  const query = new URLSearchParams(location.search);
  const forced = query.get('reflection');
  const initialReflection = forced === 'symmetry' || forced === 'planar' ? forced : prefs.reflection;
  const events = new AbortController();
  const listener = { signal: events.signal };
  const startBeat = test?.startBeat ?? 0;
  const seedWord = new Uint32Array(1);
  let seed = 0, terminalTime = -1, finalEffectBeat = 0, acceptingFromMs = 0, intent = 0;
  let redraw = true, activating = false, switching = false;
  let downbeatSec = 0, countPeriod = 0.5, countLimit = 0, pausedCount = 0, firstInputSec = 0;
  let graphics: GameGraphics | undefined, loading: Promise<GameGraphics> | undefined;
  let music: LevelAudio | undefined;
  const game = new GameRun(track,clock,cue,(b,g,c) => diagnostics?.onJudgment?.(b,g,c),new ReplayRecorder(queueMicrotask));
  game.setMenuMode(prefs.mode);
  const diagnostics = import.meta.env.DEV || query.get('stats') === '1' ? {
    onJudgment: undefined as JudgmentListener | undefined,
    snapshot: () => ({...game.view, brokenTiles:Array.from(game.view.brokenTiles), totals:{...game.totals},
      replaying:game.replaying, seed, offsetMs:clock.userOffsetMs}),
    export: () => game.exportReplay(),
  } : undefined;
  if (diagnostics) Object.assign(window,{mirrorReplay:diagnostics});

  const settings = new SettingsPanel(host,prefs,audio,ms => {
    if (!game.replaying) clock.setUserOffsetMs(ms);
  }, async mode => {
    if (switching) throw new Error('正在切换皮肤，请稍后再试。');
    switching = true;
    try {
      const g = await ensureGraphics();
      await g.reflect(mode,game.view,crownSelected,seed);
      if (events.signal.aborted) return;
      settings.describeQuality(g.quality);
      // An explicit menu choice supersedes a diagnostic URL override on subsequent reloads.
      if (query.has('reflection')) {
        const url = new URL(location.href); url.searchParams.delete('reflection');
        history.replaceState(history.state,'',url); query.delete('reflection');
      }
      redraw = true;
    } finally { switching = false; }
  }, events.signal, mode => { game.setMenuMode(mode); redraw = true; });

  function result(): void {
    if (!events.signal.aborted && (game.view.state === GameState.Dead || game.view.state === GameState.Clear)) {
      saveBest();
      hud.result(game.view.beat,game.totals,game.replaying);
    }
  }
  function cue(type: RunCue): void {
    graphics!.world.cue(type, game.view);
    if (type === 'dead' || type === 'clear') {
      terminalTime = audio.getOutputTimeSec();
      music!.silence();
      clock.stop();
      queueMicrotask(result);
    }
    music!.play(type, game.view.combo);
  }

  function draw(): void {
    const world = graphics!.world;
    const frameStart = world.stats ? performance.now() : 0;
    if (game.view.state === GameState.Playing) {
      const now = audio.getOutputTimeSec();
      const count = remainingCount(now);
      hud.countIn(count, downbeatSec > 0 && now < downbeatSec + 0.7 * countPeriod);
      if (count === 0) game.update(now);
    }
    else if (!redraw && !world.redraw && terminalTime < 0) return;
    let effectBeat = Math.max(game.view.beat,finalEffectBeat);
    if (terminalTime >= 0) {
      const elapsed = Math.max(0,audio.getOutputTimeSec()-terminalTime);
      effectBeat = clock.secondsToBeat(clock.beatToSeconds(effectBeat)+Math.min(elapsed,0.8));
      if (elapsed >= 0.8) { terminalTime = -1; finalEffectBeat = effectBeat; }
    }
    hud.update(game.view);
    world.render(game.view,effectBeat);
    hud.flipWarning(world.flipWarning);
    world.stats?.sample(game.view.state,frameStart);
    redraw = false;
  }

  async function prepareGraphics(): Promise<GameGraphics> {
    const { GameGraphics } = await import('@render/GameGraphics');
    if (events.signal.aborted) throw new Error('试玩已结束。');
    const canvas = host.querySelector<HTMLCanvasElement>('#renderCanvas')!;
    const g = await GameGraphics.open(canvas,track,game.view,initialReflection,query.get('backend') === 'webgl2');
    if (events.signal.aborted) { g.dispose(); throw new Error('试玩已结束。'); }
    try { if (crownSelected) await g.world.setCrown(true); }
    catch (error) { g.dispose(); throw error; }
    if (events.signal.aborted) { g.dispose(); throw new Error('试玩已结束。'); }
    graphics = g;
    g.world.publishStats();
    settings.describeQuality(g.quality);
    g.engine.onResizeObservable.add(() => { redraw = true; });
    g.engine.onContextRestoredObservable.add(() => { redraw = true; });
    window.addEventListener('resize', () => g.engine.resize(), listener);
    g.engine.runRenderLoop(draw);
    performance.mark('mirror-track-ready');
    return g;
  }
  function ensureGraphics(): Promise<GameGraphics> {
    return loading ??= prepareGraphics().catch(error => { loading = undefined; throw error; });
  }

  async function activate(replay?: ReplayPayload): Promise<void> {
    if (activating || switching || settings.open || game.view.state === GameState.Playing) return;
    activating = true;
    const revision = ++intent;
    try {
      if (audio.getContext()?.state !== 'running') await audio.unlock();
      if (revision !== intent || events.signal.aborted) return;
      if (!music) {
        const song = test?.song ?? (meta.audioUrl.startsWith('synth:') ? undefined : await audio.decodeUrl(meta.audioUrl));
        if (revision !== intent || events.signal.aborted) return;
        const offsetSec = meta.offsetMs/1000;
        music = audio.prepareLevel(clock,track,song,offsetSec,meta.audioUrl.startsWith('synth:') ? synthOrigin(offsetSec) : 0);
      }
      if (!graphics) { hud.message('正在准备 3D 轨道…'); await ensureGraphics(); }
      if (revision !== intent || document.hidden || settings.open || events.signal.aborted) return;
      const resuming = !replay && game.view.state === GameState.Paused;
      const offsetMs = replay?.offsetMs ?? (resuming && game.replaying ? clock.userOffsetMs : prefs.offsetMs);
      clock.setUserOffsetMs(offsetMs);
      const entry = replay ? startBeatOf(replay) : startBeat;
      const beat = resuming ? game.view.beat : entry;
      // On resume the saved position is already calibrated. Reconstruct its file time once.
      const count = resuming ? pausedCount : 4;
      const fileSec = clock.beatToSeconds(beat) + (meta.offsetMs + (resuming && count === 0 ? offsetMs : 0))/1000;
      countPeriod = clock.secondsPerBeatAt(beat);
      const when = audio.getCurrentTimeSec()+0.012+count*countPeriod;
      countLimit = count;
      downbeatSec = count ? when : 0;
      music.start(when,fileSec,count,countPeriod);
      clock.start(when-fileSec);
      const mode = replay?.mode ?? (resuming ? game.view.mode : prefs.mode);
      firstInputSec = count ? clock.getContextTimeAtBeat(beat)-windowsFor(mode).INPUT_BUFFER/1000 : 0;
      if (resuming) game.resume();
      else {
        terminalTime = -1; finalEffectBeat = 0;
        seed = replay?.seed ?? crypto.getRandomValues(seedWord)[0];
        graphics!.world.reset(seed);
        if (replay) game.playReplay(replay);
        else game.restart(startBeat,seed,mode);
      }
      acceptingFromMs = performance.now();
      hud.update(game.view);
      hud.countIn(count);
      graphics!.engine.getRenderingCanvas()?.focus({ preventScroll: true });
      redraw = true;
    } catch (error) {
      if (!events.signal.aborted) hud.message('启动失败：' + (error as Error).message);
    } finally { activating = false; }
  }

  function remainingCount(now: number): number {
    return Math.min(countLimit,Math.max(0,(downbeatSec-now)/countPeriod));
  }
  function pause(): void {
    if (game.view.state !== GameState.Playing) return;
    const now = audio.getOutputTimeSec();
    pausedCount = remainingCount(now);
    if (pausedCount === 0) game.update(now);
    if (game.view.state === GameState.Playing) {
      game.pause(); music!.silence(); clock.stop();
      saveBest();
    }
    hud.update(game.view); redraw = true;
  }
  function press(stamp: number): void {
    const ms = stamp > 1e12 ? stamp-performance.timeOrigin : stamp;
    const contextSec = audio.getOutputTimeSec(ms);
    if (ms >= acceptingFromMs && contextSec >= firstInputSec - 1e-9) game.press(contextSec);
  }
  function dispose(): void {
    intent++;
    events.abort(); clock.stop(); graphics?.dispose();
    if (test) audio.releaseLevel();
    else audio.dispose();
    if (diagnostics) Reflect.deleteProperty(window,'mirrorReplay');
    host.replaceChildren();
  }

  const back = host.querySelector<HTMLButtonElement>('#exit-test')!;
  const select = host.querySelector<HTMLSelectElement>('#level-select')!;
  if (!test) {
    for (const option of levels) select.add(new Option(option.title, option.slug));
    select.value = level.slug;
    host.querySelector<HTMLElement>('#level-picker')!.hidden = false;
    showBest();
    select.addEventListener('change', async () => {
      const next = levels.find(option => option.slug === select.value);
      if (!next || next === level || activating || switching) { select.value = level.slug; return; }
      switching = select.disabled = true;
      intent++;
      try {
        const nextTrack = await loadLevel(next);
        if (events.signal.aborted) return;
        const url = new URL(location.href);
        url.searchParams.set('level',next.slug);
        history.replaceState(history.state,'',url);
        dispose();
        await openLevel(next,undefined,nextTrack);
      } catch (error) {
        if (!events.signal.aborted) { select.value = level.slug; hud.message((error as Error).message); }
      } finally { switching = select.disabled = false; }
    }, listener);
  }
  back.hidden = !test;
  host.querySelector<HTMLAnchorElement>('#editor-link')!.hidden = !!test;
  back.addEventListener('click', () => { dispose(); test?.onExit(); }, listener);
  host.querySelector('#settings-open')!.addEventListener('click', () => {
    if (game.view.state !== GameState.Playing) { intent++; settings.show(); }
  }, listener);
  const skin = host.querySelector<HTMLSelectElement>('#skin')!;
  skin.value = crownSelected ? 'crown' : 'ink';
  skin.addEventListener('change', async () => {
    if (switching) { skin.value = crownSelected ? 'crown' : 'ink'; return; }
    skin.disabled = true; switching = true;
    try {
      const g = await ensureGraphics();
      await g.world.setCrown(skin.value === 'crown'); crownSelected = skin.value === 'crown';
    } catch (error) {
      await graphics?.world.setCrown(false); crownSelected = false; skin.value = 'ink';
      hud.message('皮肤加载失败：'+(error as Error).message);
    } finally { skin.disabled = switching = false; }
  }, listener);

  const file = host.querySelector<HTMLInputElement>('#replay-file')!;
  host.querySelector('#import-replay')!.addEventListener('click', () => {
    void audio.unlock().catch(() => {}); // Keep native file-picker user activation for Web Audio on return.
    file.click();
  }, listener);
  file.addEventListener('change', async () => {
    const input = file.files?.[0]; file.value = '';
    if (!input) return;
    const revision = ++intent;
    try {
      const replay = parseReplay(await input.text(),track);
      if (revision === intent && !events.signal.aborted) await activate(replay);
    } catch (error) { hud.message((error as Error).message); }
  }, listener);
  host.querySelector('#watch-replay')!.addEventListener('click', () => void activate(game.exportReplay()), listener);
  host.querySelector('#export-replay')!.addEventListener('click', () => {
    const tape = ReplaySchema.parse(game.exportReplay());
    const url = URL.createObjectURL(new Blob([JSON.stringify(tape)],{type:'application/json'}));
    const a = document.createElement('a');
    a.href = url; a.download = meta.id+'-'+tape.seed+'.replay.json'; a.click();
    window.setTimeout(() => URL.revokeObjectURL(url),1000);
  }, listener);
  hud.action.addEventListener('click', () => void activate(), listener);
  hud.pause.addEventListener('click', pause, listener);
  host.addEventListener('contextmenu', e => { if (!settings.open) e.preventDefault(); }, listener);
  window.addEventListener('pointerdown', event => {
    if (settings.open || !event.isPrimary || event.button !== 0) return;
    const state = game.view.state;
    if (state === GameState.Dead || state === GameState.Clear) {
      if (event.target instanceof Element && event.target.closest('button,input,a,select,label')) return;
      event.preventDefault(); void activate();
    } else if (state === GameState.Playing && event.target === graphics?.engine.getRenderingCanvas()) press(event.timeStamp);
  }, listener);
  window.addEventListener('keydown', event => {
    if (settings.open) return;
    if (event.code === 'Escape') {
      if (!event.repeat) { if (game.view.state === GameState.Paused) void activate(); else pause(); }
      return;
    }
    if (event.code !== 'Space' && event.code !== 'ArrowUp') return;
    if (event.target instanceof Element && event.target !== hud.action && event.target.closest('button,input,a,select')) return;
    event.preventDefault();
    if (event.repeat) return;
    if (game.view.state === GameState.Playing) press(event.timeStamp);
    else void activate();
  }, listener);
  document.addEventListener('visibilitychange', () => { if (document.hidden) { intent++; pause(); } }, listener);
  window.addEventListener('pagehide', e => { if (e.persisted) pause(); else { saveBest(); dispose(); } }, listener);
  hud.load(track,startBeat);
  hud.update(game.view);
  performance.mark('mirror-menu-ready');
  if (test) await activate();
  else void ensureGraphics().catch(error => { if (!events.signal.aborted) hud.message((error as Error).message); });
}
