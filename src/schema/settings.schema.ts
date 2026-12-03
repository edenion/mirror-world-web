import { z } from 'zod';
import { MAX_OFFSET_MS } from '@core/clock/TapCalibration';

export const ReflectionSchema = z.enum(['auto', 'planar', 'symmetry']);
export const SettingsSchema = z.object({
  offsetMs: z.number().int().min(-MAX_OFFSET_MS).max(MAX_OFFSET_MS).default(0),
  reflection: ReflectionSchema.default('auto'),
});
export type Settings = z.infer<typeof SettingsSchema>;
export type Reflection = Settings['reflection'];
