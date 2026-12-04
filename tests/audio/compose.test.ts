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

it('scores both the approach and obstacle on the tempo grid, including unordered editor tiles', () => {
  const clock = new AudioClock({getCurrentTimeSec:()=>0});
  clock.configure(120, 0, 0, [{beat:1.5,bpm:150}]);
  const ctx = offline(12000);
  const tiles = [{beat:3,elevation:0,type:'gap' as const}, {beat:1,elevation:0,type:'normal' as const},
    {beat:0,elevation:0,type:'normal' as const}, {beat:2,elevation:0,type:'spring' as const},
    {beat:4,elevation:2,type:'normal' as const}];
  const plain = compose(ctx,clock,5).getChannelData(0);
  const accented = compose(ctx,clock,5,0,tiles).getChannelData(0);
  const frame = (beat: number) => Math.round(clock.beatToSeconds(beat)*ctx.sampleRate);
  expect(accented.slice(0,frame(2))).toEqual(plain.slice(0,frame(2)));
  for (const beat of [2,3,4]) {
    const at = frame(beat);
    expect(accented.slice(at,at+500).some((v,i)=>Math.abs(v-plain[at+i])>0.08)).toBe(true);
  }
  expect(accented.slice(frame(5))).toEqual(plain.slice(frame(5)));
});
