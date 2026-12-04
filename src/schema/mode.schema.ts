import { z } from 'zod';

export const PlayModeSchema = z.enum(['standard', 'hardcore']);
export type PlayMode = z.infer<typeof PlayModeSchema>;
