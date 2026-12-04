import { expect, it } from 'vitest';
import { NORMAL_JUMP_HEIGHT, sampleBeatKinematics } from '@core/physics/Kinematics';

it('reuses one sample for takeoff, apex and landing, independent of previous frames', () => {
  const out = { x: 0, y: 0, phase: 0 };
  sampleBeatKinematics(600.5, 0, NORMAL_JUMP_HEIGHT, out);
  expect(out).toEqual({ x: 1201, y: 1.05, phase: 0.5 });
  sampleBeatKinematics(601, 0, NORMAL_JUMP_HEIGHT, out);
  expect(out).toEqual({ x: 1202, y: 0, phase: 0 });
  sampleBeatKinematics(-0.25, 1, 2, out);
  expect(out).toEqual({ x: -0.5, y: 2.7, phase: 0.75 });
});
