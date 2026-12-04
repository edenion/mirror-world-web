// Rest through the first four bounces. Vault at 4 and 7, with a rest between them.
export const demoTaps = [
  4, 7, 10, 11, 16, 19, 24, 26, 27, 31,
  35, 37, 38, 40, 45, 48, 50, 52, 56, 57, 58, 62,
] as const;

export const driveTaps = [
  4, 6, 8, 9, 16, 19, 21, 22, 24, 33, 34, 35, 36,
  38, 42, 49, 50, 52, 54, 60, 62, 64, 65, 72, 74, 78,
] as const;

export const spiralTaps = [
  4, 9, 12, 18, 21, 28, 35, 39, 42, 46, 52, 56, 59, 68, 70, 78, 80, 82, 92,
] as const;
