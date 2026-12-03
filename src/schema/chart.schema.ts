import { z } from 'zod';

export const TimingPointSchema = z.object({
  beat: z.number().min(0),
  bpm: z.number().positive(),
});

export const TileTypeSchema = z.enum(['normal', 'spike', 'gap', 'spring', 'portal']);

export const TileSchema = z.object({
  beat: z.number().int().min(0),
  elevation: z.number().int().min(0).default(0),
  type: TileTypeSchema.default('normal'),
});

export const EventTypeSchema = z.enum([
  'mirror_flip',
  'camera_angle',
  'color_theme',
  'ripple_pulse',
]);

export const ChartEventSchema = z.object({
  beat: z.number().min(0),
  type: EventTypeSchema,
  durationBeats: z.number().min(0).default(1),
  params: z.record(z.union([z.number(), z.string(), z.boolean()])).default({}),
});

export const ChartSchemaV1 = z.object({
  version: z.literal('1.0.0'),
  meta: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    audioUrl: z.string(),
    bpm: z.number().positive(),
    offsetMs: z.number().default(0),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  }),
  timingPoints: z.array(TimingPointSchema).default([]),
  tiles: z.array(TileSchema),
  events: z.array(ChartEventSchema).default([]),
});

export type ChartData = z.infer<typeof ChartSchemaV1>;
export type TileData = z.infer<typeof TileSchema>;
export type ChartEventData = z.infer<typeof ChartEventSchema>;
