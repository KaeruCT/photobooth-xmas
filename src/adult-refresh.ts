import { reportFailure } from './monitoring';
// Five primary pointer releases in one three-second window; no click/touch duplicate path.
export class RefreshTapSequence {
  private count = 0;
  private started = 0;
  tap(inside: boolean, now: number): boolean {
    if (!inside) { this.count = 0; return false; }
    if (!this.count || now - this.started > 3000) { this.count = 0; this.started = now; }
    if (++this.count < 5) return false;
    this.count = 0;
    return true;
  }
}

const confirmMessage = 'Reload the latest version? Any unsaved photo will be lost.';
const failureMessage = 'Could not refresh. Connect to the internet and try the five taps again. The existing offline app has been kept.';

// Native Workbox SKIP_WAITING protocol: routine update events never activate or reload.
export async function refreshLatest(
  registration: ServiceWorkerRegistration | undefined,
  online: boolean,
  ready: () => void,
  reload: () => void,
  timeout = 30_000,
): Promise<void> {
  if (!online) throw new Error('Offline');
  const deadline = Date.now() + timeout;
  async function bounded<T>(promise: Promise<T>): Promise<T> {
    let timer: ReturnType<typeof setTimeout>;
    try {
      return await Promise.race([promise, new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error('Refresh timed out')), Math.max(0, deadline - Date.now()));
      })]);
    } finally { clearTimeout(timer!); }
  }
  async function until(test: () => boolean) {
    while (!test()) {
      if (Date.now() >= deadline) throw new Error('Refresh timed out');
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
  if (registration) {
    // Capture updatefound too: a fast failed install can disappear from .installing
    // before update() resolves. Never mistake that failure for an already-current app.
    let installing = registration.installing;
    const updateFound = () => { installing = registration.installing; };
    registration.addEventListener('updatefound', updateFound);
    try { await bounded(registration.update()); }
    finally { registration.removeEventListener('updatefound', updateFound); }
    installing ??= registration.installing;
    if (installing) {
      const worker = installing;
      await until(() => worker.state === 'activated' || worker.state === 'redundant' || (worker.state === 'installed' && registration.waiting === worker));
      if (installing.state === 'redundant') throw new Error('Update installation failed');
    }
    const waiting = registration.waiting;
    if (waiting) {
      waiting.postMessage({ type: 'SKIP_WAITING' });
      await until(() => waiting.state === 'activated' || waiting.state === 'redundant');
      if (waiting.state !== 'activated') throw new Error('Update activation failed');
    }
  }
  ready();
  reload();
}

export function installAdultRefresh(options: {
  registration: () => Promise<ServiceWorkerRegistration | undefined>;
  ready: () => void;
}) {
  const sequence = new RefreshTapSequence();
  let refreshing = false;
  document.addEventListener('pointerup', event => {
    if (!event.isPrimary || event.button !== 0 || refreshing) return;
    const style = getComputedStyle(document.documentElement);
    const right = parseFloat(style.getPropertyValue('--refresh-safe-right')) || 0;
    const top = parseFloat(style.getPropertyValue('--refresh-safe-top')) || 0;
    const viewport = window.visualViewport;
    const edge = (viewport?.offsetLeft ?? 0) + (viewport?.width ?? window.innerWidth) - right;
    const upper = (viewport?.offsetTop ?? 0) + top;
    const interactive = event.composedPath().some(target => target instanceof Element && target.matches('button, a, input, select, textarea, [role="button"], [contenteditable]:not([contenteditable="false"])'));
    const inside = !interactive && event.clientX >= edge - 48 && event.clientX <= edge && event.clientY >= upper && event.clientY <= upper + 48;
    if (!sequence.tap(inside, performance.now())) return;
    refreshing = true;
    if (!window.confirm(confirmMessage)) { refreshing = false; return; }
    // Registration can itself fail (or stall). Bound the entire request, not just update().
    let timer: ReturnType<typeof setTimeout>;
    const registration = Promise.race([options.registration(), new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error('Registration timed out')), 30_000);
    })]);
    void registration.then(value => refreshLatest(value, navigator.onLine, options.ready, () => window.location.reload()))
      .catch(error => { reportFailure('update', error); window.alert(failureMessage); })
      .finally(() => { clearTimeout(timer!); refreshing = false; });
  });
}
