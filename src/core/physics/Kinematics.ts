/**
 * 解析运动学：坐标严格为当前节拍数 B 的纯函数，零浮点漂移
 */
export const TILE_SPACING = 2.0;
export const ELEVATION_STEP = 1.2;
export const NORMAL_JUMP_HEIGHT = 1.5;
export const BIG_JUMP_HEIGHT = 2.8;

export interface KinematicSample {
  x: number;
  y: number;
  phase: number; // [0, 1)
}

/**
 * 零分配写入 out 对象
 */
export function sampleBeatKinematics(
  beat: number,
  baseElevation: number,
  jumpHeight: number,
  out: KinematicSample
): void {
  const phase = ((beat % 1) + 1) % 1;
  out.x = beat * TILE_SPACING;
  out.y = baseElevation * ELEVATION_STEP + 4 * jumpHeight * phase * (1 - phase);
  out.phase = phase;
}
