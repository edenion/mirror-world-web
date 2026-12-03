export interface ReplayInputEvent {
  beatTime: number;
  action: 'JUMP';
}

export interface ReplayPayload {
  chartId: string;
  offsetMs: number;
  inputs: ReplayInputEvent[];
}
