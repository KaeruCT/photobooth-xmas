import { describe, expect, it, vi } from 'vitest';
import { RefreshTapSequence, refreshLatest } from './adult-refresh';

const registration = (values: Partial<ServiceWorkerRegistration>) => Object.assign(new EventTarget(), values) as ServiceWorkerRegistration;

describe('RefreshTapSequence', () => {
  it('requires five taps within three seconds and resets after triggering', () => {
    const taps = new RefreshTapSequence();
    expect([0, 500, 1000, 2000, 3000].map(t => taps.tap(true, t))).toEqual([false, false, false, false, true]);
    expect(taps.tap(true, 3001)).toBe(false);
  });
  it('resets for outside/interactive taps and expired windows', () => {
    const taps = new RefreshTapSequence();
    for (let i = 0; i < 4; i++) taps.tap(true, i);
    taps.tap(false, 5);
    expect(taps.tap(true, 6)).toBe(false);
    expect(taps.tap(true, 3007)).toBe(false);
    expect([3008, 3009, 3010, 3011].map(t => taps.tap(true, t))).toEqual([false, false, false, true]);
  });
});

describe('refreshLatest', () => {
  it('waits for new installation AND activation before cleanup and reload', async () => {
    vi.useFakeTimers();
    try {
      const events: string[] = [];
      const worker = { state: 'installing', postMessage: vi.fn(() => {
        events.push('skip');
        worker.state = 'activating';
        setTimeout(() => { worker.state = 'activated'; events.push('activated'); }, 100);
      }) };
      const reg = registration({ update: vi.fn(async () => registration({})), installing: worker as unknown as ServiceWorker });
      const task = refreshLatest(reg, true, () => events.push('cleanup'), () => events.push('reload'));
      await vi.advanceTimersByTimeAsync(100);
      expect(events).toEqual([]);
      Object.defineProperty(reg, 'waiting', { value: worker }); worker.state = 'installed';
      await vi.advanceTimersByTimeAsync(50);
      expect(events).toEqual(['skip']);
      await vi.advanceTimersByTimeAsync(100);
      await task;
      expect(events).toEqual(['skip', 'activated', 'cleanup', 'reload']);
    } finally { vi.useRealTimers(); }
  });
  it('reloads when current or without service workers', async () => {
    const ready = vi.fn(), reload = vi.fn();
    await refreshLatest(registration({ update: vi.fn(async () => registration({})) }), true, ready, reload);
    await refreshLatest(undefined, true, ready, reload);
    expect(ready).toHaveBeenCalledTimes(2); expect(reload).toHaveBeenCalledTimes(2);
  });
  it('preserves the session on offline, update failure and redundant installation', async () => {
    const ready = vi.fn(), reload = vi.fn();
    await expect(refreshLatest(undefined, false, ready, reload)).rejects.toThrow('Offline');
    await expect(refreshLatest(registration({ update: vi.fn(async () => { throw Error('network'); }) }), true, ready, reload)).rejects.toThrow('network');
    await expect(refreshLatest(registration({ update: vi.fn(async () => registration({})), installing: { state: 'redundant' } as ServiceWorker }), true, ready, reload)).rejects.toThrow('installation failed');
    expect(ready).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });
  it('detects an install that fails before update resolves', async () => {
    const ready = vi.fn(), reload = vi.fn();
    const reg = registration({ update: async () => {
      Object.defineProperty(reg, 'installing', { configurable: true, value: { state: 'redundant' } });
      reg.dispatchEvent(new Event('updatefound'));
      Object.defineProperty(reg, 'installing', { value: null });
      return reg;
    } });
    await expect(refreshLatest(reg, true, ready, reload)).rejects.toThrow('installation failed');
    expect(ready).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });
  it('bounds a stalled update without later cleanup/reload', async () => {
    const ready = vi.fn(), reload = vi.fn();
    await expect(refreshLatest(registration({ update: () => new Promise(() => {}) }), true, ready, reload, 10)).rejects.toThrow('timed out');
    expect(ready).not.toHaveBeenCalled(); expect(reload).not.toHaveBeenCalled();
  });
});
