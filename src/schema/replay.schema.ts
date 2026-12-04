import { z } from 'zod';
import { MAX_OFFSET_MS } from '@core/clock/TapCalibration';
import { PlayModeSchema } from './mode.schema';

export const ReplaySchema = z.object({
  chartId: z.string().min(1),
  mode: PlayModeSchema.default('standard'),
  seed: z.number().int().min(0).max(0xffffffff),
  offsetMs: z.number().finite().min(-MAX_OFFSET_MS).max(MAX_OFFSET_MS),
  inputs: z.array(z.object({ beatTime: z.number().finite(), action: z.enum(['JUMP', 'START']),
    appliedBeat: z.number().finite().optional() })),
}).superRefine((data, ctx) => {
  let previous = -Infinity;
  let previousApplied = -Infinity;
  for (let i = 0; i < data.inputs.length; i++) {
    const { action, beatTime, appliedBeat } = data.inputs[i];
    if (action === 'START') {
      if (i !== 0 || !Number.isSafeInteger(beatTime) || beatTime < 0 || appliedBeat !== undefined) {
        ctx.addIssue({ code: 'custom', path: ['inputs', i], message: '选段起点必须是第一个动作，拍数须为非负整数。' });
      }
    } else {
      if (beatTime < previous) ctx.addIssue({ code: 'custom', path: ['inputs', i, 'beatTime'], message: '跳跃输入须按时间排列。' });
      previous = beatTime;
      const applied = appliedBeat ?? beatTime;
      if (applied < beatTime || applied < previousApplied) {
        ctx.addIssue({ code:'custom',path:['inputs',i,'appliedBeat'],message:'生效拍须按时间排列，且不能早于输入。' });
      }
      previousApplied = applied;
    }
  }
});
export type ReplayPayload = z.infer<typeof ReplaySchema>;
export type ReplayInputEvent = ReplayPayload['inputs'][number];
