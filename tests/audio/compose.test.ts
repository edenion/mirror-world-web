import { expect, it } from 'vitest';
import { compose, synthOrigin } from '@audio/LevelAudio';
import { AudioClock } from '@core/clock/AudioClock';

// Offline PCM only. No streaming or browser timer is involved in these assertions.
function offline(rate: number): Pick<BaseAudioContext, 'sampleRate' | 'createBuffer'> {
  return {sampleRate:rate, createBuffer(channels: number,length: number) {
    const data = Array.from({length:channels}, () => new Float32Array(length));
    return {getChannelData:(i:number)=>data[i],numberOfChannels:channels,length,sampleRate:rate,duration:length/rate,
      copyFromChannel: (out, channel, from=0) => out.set(data[channel].subarray(from,from+out.length)),
      copyToChannel: (input, channel, from=0) => data[channel].set(input.subarray(0,length-from),from),
    };
  }};
}
it('keeps the full stereo downbeat at sample zero for negative chart offsets', () => {
  const clock = new AudioClock({getCurrentTimeSec:()=>0});
  clock.configure(120,-240,0,[{beat:2,bpm:160}]);
  const ctx=offline(12000), zero=compose(ctx,clock,5), early=compose(ctx,clock,5,-0.24), late=compose(ctx,clock,5,0.24);
  expect(synthOrigin(-0.24)).toBe(-0.24);
  expect(early.numberOfChannels).toBe(2);
  expect(early.getChannelData(0).slice(0,1800)).toEqual(zero.getChannelData(0).slice(0,1800));
  expect(late.getChannelData(0).slice(2880,4680)).toEqual(zero.getChannelData(0).slice(0,1800));
  expect(early.getChannelData(0).slice(0,240).some(x=>Math.abs(x)>0.1)).toBe(true);
  expect(early.getChannelData(0).some((x,i)=>Math.abs(x-early.getChannelData(1)[i])>0.03)).toBe(true);
});
