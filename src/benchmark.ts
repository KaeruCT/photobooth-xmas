export type BenchmarkMode = 'camera' | 'segmenter' | 'landmarker' | 'both';
export interface Sample { mode: BenchmarkMode; startedAt: number; frames: number; elapsedMs: number; inferenceMs: number[] }
export function addFrame(sample: Sample, mode: BenchmarkMode, inferenceMs: number, elapsedMs: number): void {
  if (mode !== sample.mode) throw new Error('Benchmark mode changed during sample');
  sample.frames += 1;
  sample.elapsedMs = elapsedMs;
  sample.inferenceMs.push(inferenceMs);
}
export function summarize(sample: Sample) {
  return { mode: sample.mode, frames: sample.frames, elapsedMs: sample.elapsedMs,
    renderFps: sample.elapsedMs ? sample.frames * 1000 / sample.elapsedMs : 0,
    meanInferenceMs: sample.inferenceMs.length ? sample.inferenceMs.reduce((a,b)=>a+b,0)/sample.inferenceMs.length : 0 };
}
