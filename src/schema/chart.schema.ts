import { z } from 'zod';
import { spikeUp } from '@core/physics/Mechanisms';

export const TimingPointSchema = z.object({
  beat: z.number().finite().min(0),
  bpm: z.number().finite().positive(),
});

export const TileTypeSchema = z.enum(['normal', 'spike', 'gap', 'spring', 'portal', 'pulse_spike', 'elevator', 'fragile']);

export const TileSchema = z.object({
  beat: z.number().int().min(0),
  elevation: z.number().int().min(0).default(0),
  type: TileTypeSchema.default('normal'),
  periodBeats: z.number().finite().min(1, '周期至少一拍，以保留半拍预警。').optional(),
  phaseBeats: z.number().finite().optional(),
});

export const EventTypeSchema = z.enum([
  'mirror_flip',
  'camera_angle',
  'color_theme',
  'ripple_pulse',
]);

export const ChartEventSchema = z.object({
  beat: z.number().finite().min(0),
  type: EventTypeSchema,
  durationBeats: z.number().finite().min(0).default(1),
  params: z.record(z.union([z.number().finite(), z.string(), z.boolean()])).default({}),
});

export const ChartSchemaV1 = z.object({
  version: z.literal('1.0.0'),
  meta: z.object({
    id: z.string().min(1),
    title: z.string().min(1),
    audioUrl: z.string(),
    bpm: z.number().finite().positive(),
    offsetMs: z.number().finite().default(0),
    difficulty: z.union([z.literal(1), z.literal(2), z.literal(3), z.literal(4), z.literal(5)]),
  }),
  timingPoints: z.array(TimingPointSchema).default([]),
  tiles: z.array(TileSchema),
  events: z.array(ChartEventSchema).default([]),
}).superRefine((chart, ctx) => {
  const seen = new Set<number>();
  for (const [index, tile] of chart.tiles.entries()) {
    if (seen.has(tile.beat) || tile.beat >= chart.tiles.length) {
      ctx.addIssue({ code: 'custom', path: ['tiles', index, 'beat'], message: '每拍需要一个地块，拍号须从 0 连续且唯一。' });
    }
    if (tile.type !== 'pulse_spike' && tile.type !== 'elevator') {
      for (const field of ['periodBeats', 'phaseBeats'] as const) {
        if (tile[field] !== undefined) ctx.addIssue({ code: 'custom', path: ['tiles', index, field], message: '仅伸缩尖刺和升降台使用周期与相位。' });
      }
    }
    if (tile.beat === 0 && (tile.type === 'gap' || spikeUp(tile, 0))) {
      ctx.addIssue({ code: 'custom', path: ['tiles', index, 'type'], message: '第 0 拍需要安全的起点。' });
    }
    seen.add(tile.beat);
  }
  if (!seen.has(0)) ctx.addIssue({ code: 'custom', path: ['tiles'], message: '缺少第 0 拍的起点。' });
});

export type ChartData = z.infer<typeof ChartSchemaV1>;
export type TileData = z.infer<typeof TileSchema>;
export type ChartEventData = z.infer<typeof ChartEventSchema>;
