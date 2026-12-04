import { Track } from '@core/chart/Track';
import { periodOf, spikeUp, spikeWarning, surfaceY } from '@core/physics/Mechanisms';
import { ELEVATION_STEP } from '@core/physics/Kinematics';
import type { ChartData, ChartEventData, TileData } from '@schema/chart.schema';
import { ChartDraft, snapBeat, validateChart } from './model/ChartDraft';
import { Timeline } from './Timeline';
import { Transport } from './Transport';
import { eventDefaults, eventKeys, events, tileKeys, tiles, type Lane } from './labels';
import markup from './studio.html?raw';
import './studio.css';

const digits = Array.from({ length: 100 }, (_, i) => String(i).padStart(2,'0'));
const fresh = () => ChartDraft.create('track-' + Date.now().toString(36));
function options(select: HTMLSelectElement, rows: [string,string][]): void {
  select.replaceChildren(...rows.map(([value,label]) => new Option(label,value)));
}
function number(input: HTMLInputElement, field: string): number {
  if (!input.value || !input.validity.valid || !Number.isFinite(input.valueAsNumber)) throw new Error(field + ' 的数值无效。');
  return input.valueAsNumber;
}
function filename(url: string): string {
  if (url.startsWith('synth:')) return '内置合成节拍器';
  const name = url.split('/').pop() || url;
  try { return decodeURIComponent(name); } catch { return name; }
}

export async function openStudio(): Promise<void> {
  const studio = document.createElement('main');
  studio.id = 'studio'; studio.innerHTML = markup;
  document.body.append(studio);
  document.title = '打谱工作室 · 镜世界';
  const el = <T extends HTMLElement>(id: string) => studio.querySelector<T>('[data-id="'+id+'"]')!;
  const field = (id: string) => el<HTMLInputElement>(id);
  const combo = (id: string) => el<HTMLSelectElement>(id);
  const button = (action: string) => studio.querySelector<HTMLButtonElement>('[data-action="'+action+'"]')!;
  const status = el<HTMLOutputElement>('status');
  function notice(message: string, error = false): void {
    status.textContent = message; status.dataset.error = String(error);
    if (error) status.scrollIntoView({ block: 'nearest' });
  }

  let draft: ChartDraft;
  try {
    const response = await fetch('./charts/demo-01.json');
    if (!response.ok) throw new Error();
    draft = ChartDraft.import(await response.text());
  } catch { draft = fresh(); notice('示例谱面未能加载，已打开空白谱面。'); }
  const transport = new Transport();
  let selected = 0, lane: Lane = 'tiles', recording = false, dirty = false, pending = false;
  let activeEvent: ChartEventData | undefined, activeTempo: number | undefined;
  let frame = 0, pendingAccents = false;
  const eventList = combo('event-list'), tempoList = combo('tempo-list');
  const play = button('play'), record = button('record');
  const playIcon = el('play-icon');
  const timeSign = el('sign');
  const minute = el('minutes').firstChild as Text, second = el('seconds').firstChild as Text, hundredth = el('hundredths').firstChild as Text;
  const timeline = new Timeline(el('wave'),el('cursor'),field('pan'),transport,draft.data,selectTime,() => { void guard(start); });
  options(combo('tile'), tileKeys.map(key => [key,tiles[key]]));
  options(combo('event-type'), eventKeys.map(key => [key,events[key]]));
  const metadata = ['title','bpm','offset','difficulty','length'];
  const period = field('period'), phase = field('phase'), cycle = el('cycle');
  const previewBox = el('device-preview'), deviceState = el('device-state'), travel = el<HTMLMeterElement>('travel');
  const device: TileData = { beat: 0, type: 'normal', elevation: 0 };
  function paintDevice(beat: number): void {
    if (previewBox.hidden) return;
    const text = device.type === 'fragile' ? '起跳后碎裂' : device.type === 'elevator' ? '台面行程'
      : spikeUp(device,beat) ? '已弹出 · 致命' : spikeWarning(device,beat) > 0 ? '即将弹出' : '已缩回 · 安全';
    if (deviceState.textContent !== text) deviceState.textContent = text;
    if (!travel.hidden) travel.value = surfaceY(device,beat) / ELEVATION_STEP;
  }
  function deviceFields(): void {
    device.type = combo('tile').value as TileData['type'];
    const timed = device.type === 'pulse_spike' || device.type === 'elevator';
    cycle.hidden = !timed;
    previewBox.hidden = !timed && device.type !== 'fragile';
    travel.hidden = device.type !== 'elevator';
    device.periodBeats = Math.max(1, period.valueAsNumber || 1);
    device.phaseBeats = phase.valueAsNumber || 0;
    paintDevice(transport.clock.secondsToBeat(transport.position - transport.offset));
  }
  for (const id of metadata) el<HTMLInputElement>(id).required = true;

  function summary(): void {
    const { meta, tiles } = draft.data;
    el('song-title').textContent = meta.title || '未命名谱面';
    el('summary').textContent = meta.bpm + ' BPM　·　' + tiles.length + ' 个地块　·　' + (transport.end-transport.start).toFixed(1) + ' 秒　·　难度 ' + meta.difficulty + ' / 5';
    el('audio-name').textContent = filename(meta.audioUrl) + (transport.song ? '' : '（待载入）');
    field('beat').max = String(draft.lastBeat);
  }

  function paintTime(): void {
    const sec = transport.position;
    timeline.cursor(sec);
    paintDevice(transport.clock.secondsToBeat(sec - transport.offset));
    const t = Math.floor(Math.abs(sec)*100);
    const positive = sec >= 0 || t === 0;
    if (timeSign.hidden !== positive) timeSign.hidden = positive;
    const m = Math.floor(t/6000), s = Math.floor(t/100)%60, h = t%100;
    const mText = digits[m] ?? String(m);
    if (minute.data !== mText) minute.data = mText;
    if (second.data !== digits[s]) second.data = digits[s];
    if (hundredth.data !== digits[h]) hundredth.data = digits[h];
  }
  function playUI(): void {
    play.setAttribute('aria-label',transport.playing ? '暂停' : '播放');
    playIcon.className = transport.playing ? 'pause-icon' : 'triangle';
    record.setAttribute('aria-pressed',String(recording));
    paintTime();
  }
  function tick(): void {
    frame = 0;
    if (!transport.playing || studio.hidden) return;
    if (transport.position >= transport.end) { stop(); return; }
    timeline.reveal(transport.position);
    paintTime();
    frame = requestAnimationFrame(tick);
  }
  function stop(): void {
    cancelAnimationFrame(frame); frame = 0; transport.pause();
    if (pendingAccents) {
      pendingAccents = false;
      transport.configure(draft.data);
      timeline.configure(draft.data);
    }
    playUI();
  }
  async function start(): Promise<void> {
    const needsWave = !transport.song;
    await transport.resolve(draft.data);
    if (document.hidden) return;
    if (needsWave) { timeline.configure(draft.data); summary(); }
    await transport.play();
    playUI(); cancelAnimationFrame(frame); frame = requestAnimationFrame(tick);
  }
  async function guard(work: () => Promise<void>): Promise<void> {
    if (pending) return;
    pending = true; studio.inert = true;
    try { await work(); }
    catch (error) { notice((error as Error).message,true); }
    finally { studio.inert = false; pending = false; }
  }

  function eventParams(type: ChartEventData['type'], params: ChartEventData['params']): void {
    const isTheme = type === 'color_theme';
    field('param').hidden = isTheme; combo('theme').hidden = !isTheme;
    el('param-label').textContent = isTheme ? '色彩主题' : type === 'ripple_pulse' ? '涟漪强度' : '旋转角度（°）';
    const defaults = eventDefaults(type);
    field('param').value = String(params.angleDeg ?? params.strength ?? defaults.angleDeg ?? defaults.strength ?? 1);
    combo('theme').value = String(params.theme ?? 'amethyst');
  }
  function eventFields(event?: ChartEventData): void {
    activeEvent = event;
    eventList.value = event ? String(draft.data.events.indexOf(event)) : '';
    const type = event?.type ?? combo('event-type').value as ChartEventData['type'];
    combo('event-type').value = type;
    field('event-beat').value = String(event?.beat ?? selected);
    field('duration').value = String(event?.durationBeats ?? 1);
    eventParams(type,event?.params ?? eventDefaults(type));
    button('delete-event').disabled = !event;
  }
  function tempoFields(beat?: number): void {
    activeTempo = beat;
    tempoList.value = beat === undefined ? '' : String(beat);
    field('tempo-beat').value = String(beat ?? selected);
    field('tempo-bpm').value = String(draft.data.timingPoints.find(p => p.beat === beat)?.bpm ?? draft.data.meta.bpm);
    button('delete-tempo').disabled = beat === undefined;
  }
  function inspector(): void {
    field('beat').value = String(selected);
    for (const tab of studio.querySelectorAll<HTMLButtonElement>('[data-lane]')) tab.setAttribute('aria-pressed',String(tab.dataset.lane === lane));
    for (const pane of studio.querySelectorAll<HTMLElement>('[data-pane]')) pane.hidden = pane.dataset.pane !== lane;
    const tile = draft.data.tiles[selected];
    combo('tile').value = tile.type; field('elevation').value = String(tile.elevation);
    period.value = String(periodOf(tile)); phase.value = String(tile.phaseBeats ?? 0);
    deviceFields();
    options(eventList,[['','＋ 新事件'],...draft.data.events.map((e,i): [string,string] => [String(i),'第 '+e.beat+' 拍 · '+events[e.type]])]);
    options(tempoList,[['','＋ 新变速点'],...draft.data.timingPoints.map((p): [string,string] => [String(p.beat),'第 '+p.beat+' 拍 · '+p.bpm+' BPM'])]);
    eventFields(draft.data.events.find(e => e.beat === selected));
    tempoFields(draft.data.timingPoints.find(p => p.beat === selected)?.beat);
  }
  function selectTime(sec: number, track?: Lane, event?: ChartEventData, tempoBeat?: number): void {
    const beat = snapBeat(transport.clock,sec,transport.offset,draft.lastBeat);
    transport.seek(sec);
    if (beat !== selected || track) {
      selected = timeline.selection = beat;
      if (track) lane = track;
      inspector();
      if (event) eventFields(event);
      if (tempoBeat !== undefined) tempoFields(tempoBeat);
      timeline.draw();
    }
    paintTime();
  }
  function go(beat: number): void {
    stop();
    const sec = transport.beatTime(beat);
    selectTime(sec); timeline.reveal(sec); inspector();
  }
  function changed(rerenderAudio = false): void {
    dirty = true;
    if (rerenderAudio) {
      pendingAccents = false;
      stop();
      transport.configure(draft.data);
      timeline.configure(draft.data);
    }
    selected = timeline.selection = Math.min(selected,draft.lastBeat);
    field('length').value = String(draft.data.tiles.length);
    timeline.reveal(transport.position);
    summary(); inspector(); timeline.draw(); playUI();
    notice('已修改');
  }
  function load(next: ChartDraft): void {
    pendingAccents = false;
    stop(); recording = false; draft = next; selected = timeline.selection = 0;
    transport.configure(next.data); transport.seek(transport.start);
    timeline.configure(next.data);
    const meta = next.data.meta;
    field('title').value = meta.title; field('bpm').value = String(meta.bpm); field('offset').value = String(meta.offsetMs);
    combo('difficulty').value = String(meta.difficulty); field('length').value = String(next.data.tiles.length);
    dirty = false; summary(); inspector(); timeline.draw(); playUI();
  }

  function setMeta(id: string): void {
    const meta = draft.data.meta;
    if (id === 'title') meta.title = field(id).value.trim();
    else if (id === 'difficulty') meta.difficulty = Number(combo(id).value) as ChartData['meta']['difficulty'];
    else if (id === 'bpm') meta.bpm = number(field(id),'meta.bpm');
    else if (id === 'offset') meta.offsetMs = number(field(id),'meta.offsetMs');
    else draft.resize(number(field(id),'tiles.length'));
    changed(id === 'bpm' || id === 'offset' || id === 'length');
  }
  function valid(): ChartData {
    for (const id of metadata) {
      const input = field(id);
      if (!input.validity.valid) throw new Error(({ bpm: 'meta.bpm',offset:'meta.offsetMs',length:'tiles.length',title:'meta.title',difficulty:'meta.difficulty' })[id]+'：请填写有效值。');
    }
    return validateChart(draft.data);
  }

  async function preview(from: number): Promise<void> {
    const track = Track.parse(valid());
    stop(); notice('正在准备 3D 试玩…');
    await transport.resolve(draft.data);
    const { startGame } = await import('../game');
    studio.hidden = true;
    const host = document.querySelector<HTMLElement>('#game')!;
    try {
      await startGame({ track, audio: transport.audio, song: transport.song!, startBeat: from, onExit() {
        studio.hidden = false; notice('已返回编辑 · 第 '+selected+' 拍'); playUI(); timeline.draw();
      } });
    } catch (error) { studio.hidden = false; host.replaceChildren(); throw error; }
  }

  const actions: Record<string, () => void | Promise<void>> = {
    new: () => { if (!dirty || confirm('新建谱面会替换当前草稿。继续？')) { load(fresh()); notice('已新建谱面'); } },
    import: () => field('json-file').click(),
    export: () => {
      valid();
      const url = URL.createObjectURL(new Blob([draft.export()],{type:'application/json'}));
      const link = document.createElement('a');
      link.href = url; link.download = draft.data.meta.id+'.json'; link.click();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      dirty = false; notice('校验通过，已导出 JSON');
    },
    audio: () => field('audio-file').click(),
    synth: () => { draft.data.meta.audioUrl = 'synth:mirror-pulse'; changed(true); },
    play: () => transport.playing ? stop() : start(),
    record: () => { recording = !recording; playUI(); if (recording && !transport.playing) return start(); },
    'zoom-in': () => timeline.setZoom(timeline.zoom*1.4),
    'zoom-out': () => timeline.setZoom(timeline.zoom/1.4),
    'test-zero': () => preview(0), 'test-here': () => preview(selected),
    tile: () => {
      draft.setTile(selected,device.type,number(field('elevation'),'tiles.elevation'),
        cycle.hidden ? undefined : number(period,'tiles['+selected+'].periodBeats'),
        cycle.hidden ? undefined : number(phase,'tiles['+selected+'].phaseBeats'));
      changed(draft.data.meta.audioUrl.startsWith('synth:'));
    },
    insert: () => { draft.spliceBeat(selected,true); changed(true); },
    'delete-tile': () => { draft.spliceBeat(selected,false); changed(true); },
    event: () => {
      const type = combo('event-type').value as ChartEventData['type'];
      const params = { ...(activeEvent?.type === type ? activeEvent.params : eventDefaults(type)) };
      if (type === 'color_theme') params.theme = combo('theme').value;
      else params[type === 'ripple_pulse' ? 'strength' : 'angleDeg'] = number(field('param'),'events.params');
      const event = { type, beat: number(field('event-beat'),'events.beat'), durationBeats: number(field('duration'),'events.durationBeats'), params };
      draft.putEvent(event,activeEvent); changed(); eventFields(event);
    },
    'delete-event': () => { if (activeEvent) { draft.removeEvent(activeEvent); changed(); } },
    tempo: () => {
      const beat = number(field('tempo-beat'),'timingPoints.beat');
      draft.setTempo(beat,number(field('tempo-bpm'),'timingPoints.bpm'),activeTempo);
      changed(true); tempoFields(beat);
    },
    'delete-tempo': () => { if (activeTempo !== undefined) { draft.removeTempo(activeTempo); changed(true); } },
  };
  studio.addEventListener('click', e => {
    const target = (e.target as Element).closest<HTMLButtonElement>('button');
    if (!target) return;
    if (target.dataset.lane) { lane = target.dataset.lane as Lane; inspector(); return; }
    const action = target.dataset.action;
    if (action && actions[action]) {
      // File pickers need the initiating activation, before the workspace becomes inert.
      if (action === 'import' || action === 'audio') { actions[action](); return; }
      void guard(async () => { await actions[action](); });
    }
  });
  for (const id of metadata) el(id).addEventListener('change',() => {
    try { setMeta(id); } catch (e) { notice((e as Error).message,true); }
  });
  field('beat').addEventListener('change',() => go(Math.max(0,Math.min(draft.lastBeat,Math.round(Number(field('beat').value)||0)))));
  combo('rate').addEventListener('change',() => {
    const wasPlaying = transport.playing; stop(); transport.rate = Number(combo('rate').value);
    if (wasPlaying) void guard(start);
  });
  combo('event-type').addEventListener('change',() => {
    const type = combo('event-type').value as ChartEventData['type'];
    eventParams(type,eventDefaults(type));
  });
  combo('tile').addEventListener('change', () => {
    const tile = draft.data.tiles[selected];
    const type = combo('tile').value as TileData['type'];
    period.value = String(periodOf(type === tile.type ? tile : { ...tile, type, periodBeats: undefined }));
    phase.value = String(type === tile.type ? tile.phaseBeats ?? 0 : 0);
    deviceFields();
  });
  period.addEventListener('input',deviceFields);
  phase.addEventListener('input',deviceFields);
  eventList.addEventListener('change',() => {
    const event = eventList.value === '' ? undefined : draft.data.events[Number(eventList.value)];
    if (event) go(event.beat);
    eventFields(event);
  });
  tempoList.addEventListener('change',() => {
    const beat = tempoList.value === '' ? undefined : Number(tempoList.value);
    if (beat !== undefined) go(beat);
    tempoFields(beat);
  });
  field('json-file').addEventListener('change',() => { void guard(async () => {
    const input = field('json-file'), file = input.files?.[0]; input.value = '';
    if (!file) return;
    const next = ChartDraft.import(await file.text());
    if (dirty && !confirm('导入谱面会替换当前草稿。继续？')) return;
    load(next); notice('JSON 校验通过，已导入谱面');
  }); });
  field('audio-file').addEventListener('change',() => { void guard(async () => {
    const input = field('audio-file'), file = input.files?.[0]; input.value = '';
    if (!file) return;
    stop();
    draft.data.meta.audioUrl = await transport.load(file);
    changed(true); notice('音频已解码 · '+file.name);
  }); });

  window.addEventListener('keydown', e => {
    if (pending || studio.hidden || e.repeat || e.ctrlKey || e.metaKey || e.altKey ||
      (e.target instanceof Element && e.target.closest('input,select,textarea,[contenteditable="true"]'))) return;
    if (e.code === 'Space') { e.preventDefault(); play.click(); return; }
    if ((e.code === 'ArrowLeft' || e.code === 'ArrowRight') && !transport.playing) {
      e.preventDefault(); go(Math.max(0,Math.min(draft.lastBeat,selected + (e.code === 'ArrowRight' ? 1 : -1)))); return;
    }
    if (!recording || !transport.playing) return;
    const tile = /^Digit[1-8]$/.test(e.code) ? tileKeys[Number(e.code.slice(-1))-1] : undefined;
    const type = ({KeyQ:'mirror_flip',KeyW:'camera_angle',KeyE:'color_theme',KeyR:'ripple_pulse'} as const)[e.code as 'KeyQ'];
    if (!tile && !type) return;
    e.preventDefault();
    const beat = snapBeat(transport.clock,transport.positionAt(e.timeStamp),transport.offset,Number.MAX_SAFE_INTEGER);
    if (beat > draft.lastBeat) {
      notice('第 '+beat+' 拍超出谱面，请增加地块数后录制。');
      return;
    }
    selected = timeline.selection = beat;
    if (tile) {
      lane = 'tiles';
      const timed = !cycle.hidden && device.type === tile;
      draft.setTile(selected,tile,draft.data.tiles[selected].elevation,
        timed ? device.periodBeats : undefined, timed ? device.phaseBeats : undefined);
      pendingAccents = draft.data.meta.audioUrl.startsWith('synth:');
    }
    else { lane = 'events'; draft.putEvent({type,beat:selected,durationBeats:1,params:eventDefaults(type)}); }
    changed(); notice('已录入第 '+selected+' 拍 · '+(tile ? tiles[tile] : events[type]));
  });
  document.addEventListener('visibilitychange',() => { if (document.hidden && transport.playing) stop(); });
  window.addEventListener('pagehide', e => { stop(); if (!e.persisted) transport.audio.dispose(); });
  load(draft);
}
