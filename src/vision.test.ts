import { beforeEach, expect, it, vi } from 'vitest';
const mocks = vi.hoisted(() => ({ files: vi.fn(), segment: vi.fn(), face: vi.fn() }));
vi.mock('@mediapipe/tasks-vision', () => ({
  FilesetResolver: { forVisionTasks: mocks.files },
  ImageSegmenter: { createFromOptions: mocks.segment },
  FaceLandmarker: { createFromOptions: mocks.face },
}));
import { closeModels, loadModels } from './vision';
beforeEach(() => { vi.resetAllMocks(); mocks.files.mockResolvedValue({}); });
it('closes partial GPU initialization before CPU fallback and requests four faces', async () => {
  const gpu = { close: vi.fn() }, cpu = { close: vi.fn() }, face = { close: vi.fn() };
  mocks.segment.mockResolvedValueOnce(gpu).mockResolvedValueOnce(cpu);
  mocks.face.mockRejectedValueOnce(Error('GPU unsupported')).mockResolvedValueOnce(face);
  const models = await loadModels();
  expect(gpu.close).toHaveBeenCalledOnce();
  expect(mocks.segment.mock.calls[0][1].baseOptions.delegate).toBe('GPU');
  expect(mocks.segment.mock.calls[1][1].baseOptions.delegate).toBe('CPU');
  expect(mocks.face.mock.calls[1][1].numFaces).toBe(4);
  closeModels(models);
  expect(cpu.close).toHaveBeenCalledOnce(); expect(face.close).toHaveBeenCalledOnce();
});
it('cancels between model initializations without creating another task', async () => {
  const segmenter = { close: vi.fn() };
  let current = true;
  mocks.segment.mockImplementation(async () => { current = false; return segmenter; });
  await expect(loadModels(() => current)).rejects.toMatchObject({ name: 'AbortError' });
  expect(segmenter.close).toHaveBeenCalledOnce(); expect(mocks.face).not.toHaveBeenCalled();
});
it('closes both late acquisitions and does not retry CPU after cancellation', async () => {
  const segmenter = { close: vi.fn() }, landmarker = { close: vi.fn() };
  let current = true;
  mocks.segment.mockResolvedValue(segmenter);
  mocks.face.mockImplementation(async () => { current = false; return landmarker; });
  await expect(loadModels(() => current)).rejects.toMatchObject({ name: 'AbortError' });
  expect(segmenter.close).toHaveBeenCalledOnce(); expect(landmarker.close).toHaveBeenCalledOnce();
  expect(mocks.segment).toHaveBeenCalledOnce();
});
