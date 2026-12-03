import type { ChartEventData, TileData } from '@schema/chart.schema';
export const tiles: Record<TileData['type'], string> = { normal: '平台', spike: '尖刺', gap: '断层', spring: '弹簧', portal: '传送门' };
export const events: Record<ChartEventData['type'], string> = { mirror_flip: '镜面翻转', camera_angle: '镜头角度', color_theme: '色彩主题', ripple_pulse: '涟漪脉冲' };
export const tileKeys = Object.keys(tiles) as TileData['type'][];
export const eventKeys = Object.keys(events) as ChartEventData['type'][];
export type Lane = 'tiles' | 'events' | 'timingPoints';
export function eventDefaults(type: ChartEventData['type']): ChartEventData['params'] {
  switch (type) {
    case 'mirror_flip': return { angleDeg: 180 };
    case 'camera_angle': return { angleDeg: 12 };
    case 'color_theme': return { theme: 'amethyst' };
    case 'ripple_pulse': return { strength: 1 };
  }
}
