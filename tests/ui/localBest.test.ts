import { afterEach, expect, it, vi } from 'vitest';
import { LocalBest } from '@ui/LocalBest';

afterEach(() => vi.unstubAllGlobals());

it('restores independent progress and combo maxima per chart, even across menu instances', () => {
  const storage = new Map<string,string>();
  vi.stubGlobal('localStorage',{getItem:(key:string)=>storage.get(key),setItem:(key:string,v:string)=>storage.set(key,v)});
  const oldMenu = new LocalBest('a');
  new LocalBest('a').record(80,7);
  oldMenu.record(12,11);
  new LocalBest('a').record(10,3);
  expect(new LocalBest('a')).toMatchObject({progress:80,combo:11});
  expect(new LocalBest('b')).toMatchObject({progress:0,combo:0});
});

it('handles corrupt records and retains the session best when writes are denied', () => {
  vi.stubGlobal('localStorage',{getItem:()=>'{',setItem:()=>{throw new Error('unavailable');}});
  const score = new LocalBest('a');
  score.record(48,7); score.record(10,2);
  expect(score).toMatchObject({progress:48,combo:7});
});
