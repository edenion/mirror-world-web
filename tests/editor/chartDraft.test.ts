import { describe, expect, it } from 'vitest';
import { AudioClock } from '@core/clock/AudioClock';
import { ChartDraft, snapBeat, validateChart } from '../../src/editor/model/ChartDraft';
import { Track } from '@core/chart/Track';
import { GameRun } from '@core/fsm/GameRun';
import { GameState } from '@core/fsm/GameState';
import { TILE_SPACING } from '@core/physics/Kinematics';

describe('studio authoring', () => {
  it('preserves phase and fractional periods through editing and identifies the beat of invalid mechanism fields', () => {
    const d = ChartDraft.create('moving',6);
    d.setTile(1,'pulse_spike',1,2.5,-0.25); d.setTile(2,'elevator',0,4,1.5); d.setTile(3,'fragile',1);
    d.spliceBeat(1,true);
    const next = ChartDraft.import(d.export());
    expect(next.data.tiles).toEqual(d.data.tiles);
    next.setTile(2,'pulse_spike',0,0.5);
    expect(()=>next.export()).toThrow(/tiles\[2\].periodBeats.*第 2 拍/);
    next.setTile(2,'normal',0,2); expect(()=>next.export()).toThrow(/periodBeats/);
    next.setTile(2,'fragile',0); expect(ChartDraft.import(next.export()).data.tiles[2]).toEqual({beat:2,type:'fragile',elevation:0});
  });
  it('round-trips all tracks including fractional keys, metadata and unknown event parameters', () => {
    const draft = ChartDraft.create('fresh',6);
    draft.setTile(1,'spike',0); draft.setTile(2,'spring',0); draft.setTile(3,'gap',0); draft.setTile(4,'portal',1);
    draft.data.meta.title = '海潮'; draft.data.meta.offsetMs = -160;
    draft.putEvent({ beat: 2.25,type:'color_theme',durationBeats:0.5,params:{theme:'amethyst',flag:true} });
    draft.setTempo(2.5,150); draft.setTempo(1.5,90); draft.setTempo(2.5,144);
    const loaded = ChartDraft.import(draft.export());
    expect(loaded.data).toEqual(draft.data);
    expect(loaded.data.timingPoints).toEqual([{beat:1.5,bpm:90},{beat:2.5,bpm:144}]);
    const track = Track.parse(loaded.data);
    expect(track.tileAt(3)?.type).toBe('gap');
  });

  it('points to the precise offending field and source beat on import and export', () => {
    const draft = ChartDraft.create('bad',4);
    expect(() => ChartDraft.import('{')).toThrow(/JSON 语法/);
    draft.setTile(2,'spike',-1);
    expect(() => draft.export()).toThrow(/tiles\[2\]\.elevation（第 2 拍）/);
    draft.data.tiles[2].elevation = 0; draft.data.tiles[3].beat = 2;
    expect(() => validateChart(draft.data)).toThrow(/tiles\[3\]\.beat（第 2 拍）/);
    draft.data.meta.bpm = 0;
    expect(() => ChartDraft.import(JSON.stringify(draft.data))).toThrow(/meta\.bpm/);
  });

  it('indexes unsorted inputs and shifts fractional tempo and event keys with inserted/deleted beats', () => {
    const draft = ChartDraft.create('keys',4);
    draft.data.tiles.reverse();
    const out = ChartDraft.import(draft.export());
    out.setTempo(2.25,140);
    const event = {beat:2.5,type:'camera_angle',durationBeats:1,params:{angleDeg:10}} as const;
    out.putEvent(event); out.spliceBeat(1,true);
    expect(out.data.events[0].beat).toBe(3.5);
    expect(out.data.timingPoints[0].beat).toBe(3.25);
    out.spliceBeat(1,false);
    expect(out.data.tiles.map(t=>t.beat)).toEqual([0,1,2,3]);
    out.spliceBeat(2,false);
    expect(out.data.events).toEqual([]); expect(out.data.timingPoints).toEqual([]);
    expect(() => out.spliceBeat(-1,true)).toThrow();
    out.resize(1); expect(() => out.spliceBeat(0,false)).toThrow();
    out.resize(6); expect(out.lastBeat).toBe(5); expect(() => out.resize(0.5)).toThrow();
  });

  it('updates or removes individual co-located events and moves tempo keys without duplicates', () => {
    const d = ChartDraft.create('layers',8);
    const a = {beat:3,type:'mirror_flip',durationBeats:1,params:{}} as const;
    const b = {...a,type:'ripple_pulse'} as const;
    d.putEvent(a); d.putEvent(b);
    const moved = {...a,beat:5.5};
    d.putEvent(moved,a); expect(d.data.events).toEqual([b,moved]);
    d.removeEvent(a); d.removeEvent(b);
    d.setTempo(3,110); d.setTempo(4,150); d.setTempo(4,160,3);
    expect(d.data.timingPoints).toEqual([{beat:4,bpm:160}]);
    d.resize(4); expect(d.data.events).toEqual([]); expect(d.data.timingPoints).toEqual([]);
  });

  it('snaps in audio milliseconds through fractional tempo changes and positive/negative offsets', () => {
    const clock = new AudioClock({ getCurrentTimeSec: () => 0 });
    clock.configure(60,0,0,[{beat:1.5,bpm:240}]);
    for (const offset of [-0.4,0.27]) {
      expect(snapBeat(clock,offset+1.32,offset,5)).toBe(2);
      expect(snapBeat(clock,offset+1.30,offset,5)).toBe(1);
      expect(snapBeat(clock,-10,offset,5)).toBe(0);
      expect(snapBeat(clock,20,offset,5)).toBe(5);
    }
  });

  it('playtests from the exact selected beat including hazards, final beat and restart', () => {
    const d = ChartDraft.create('play',7);
    d.setTile(2,'gap',0); d.setTile(3,'spring',1); d.setTile(6,'spike',0);
    const clock = new AudioClock({getCurrentTimeSec:()=>0});
    const run = new GameRun(Track.parse(d.data),clock);
    run.restart(3);
    expect(run.view).toMatchObject({state:GameState.Playing,beat:3,x:3*TILE_SPACING,combo:0});
    run.restart(2); expect(run.view.death).toBe('gap');
    run.restart(6); expect(run.view.death).toBe('spike');
    expect(()=>run.restart(7)).toThrow();
    d.setTile(6,'normal',0);
    const next = new GameRun(Track.parse(d.data),clock);
    next.restart(4); clock.start(); next.update(clock.getContextTimeAtBeat(6)); expect(next.view.state).toBe(GameState.Clear);
    next.restart(); expect(next.view.beat).toBe(0);
  });
});
