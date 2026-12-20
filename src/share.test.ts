import { expect, it, vi } from 'vitest';
import { savePhoto } from './share';
const file = {} as File;
it('invokes native sharing synchronously from the gesture', async () => {
  const share = vi.fn().mockResolvedValue(undefined), download = vi.fn();
  const saved = savePhoto(file, { canShare: () => true, share }, download);
  expect(share).toHaveBeenCalledWith({ files: [file] });
  expect(await saved).toBe('saved'); expect(download).not.toHaveBeenCalled();
});
it('keeps review on native cancellation', async () => {
  const download = vi.fn();
  expect(await savePhoto(file, { canShare: () => true, share: async () => { throw new DOMException('cancel', 'AbortError'); } }, download)).toBe('cancelled');
  expect(download).not.toHaveBeenCalled();
});
it.each([false, true])('downloads for unsupported or failed sharing (%s)', async supported => {
  const download = vi.fn();
  expect(await savePhoto(file, { canShare: () => supported, share: async () => { throw Error('failed'); } }, download)).toBe('downloaded');
  expect(download).toHaveBeenCalledOnce();
});
