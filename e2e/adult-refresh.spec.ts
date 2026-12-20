import { test, expect, type Page } from '@playwright/test';
import { startRefreshFixture } from './fixtures/refresh-server';

async function taps(page: Page, count = 5) {
  const size = page.viewportSize()!;
  for (let i = 0; i < count; i++) await page.mouse.click(size.width - 16, 16);
}
async function loaded(page: Page) {
  await page.goto('/');
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start camera' })).toHaveAttribute('aria-busy', 'false');
}

test('hidden shortcut: thresholds, outside reset, cancel, current-version reload and offline retry', async ({ page, context }) => {
  await loaded(page);
  let confirms = 0, alerts = 0;
  let accept = false;
  page.on('dialog', async dialog => {
    if (dialog.type() === 'confirm') {
      confirms++;
      expect(dialog.message()).toBe('Reload the latest version? Any unsaved photo will be lost.');
      if (accept) await dialog.accept(); else await dialog.dismiss();
    } else { alerts++; await dialog.dismiss(); }
  });
  await taps(page, 4);
  expect(confirms).toBe(0);
  await page.mouse.click(10, 100);
  await taps(page, 4);
  expect(confirms).toBe(0);
  await taps(page, 1);
  await expect.poll(() => confirms).toBe(1);
  expect(await page.locator('.booth').getAttribute('data-state')).toBe('start');
  accept = true;
  await Promise.all([page.waitForEvent('load'), taps(page)]);
  expect(confirms).toBe(2);
  await context.setOffline(true);
  await taps(page);
  await expect.poll(() => alerts).toBe(1);
  // Offline app/cache survives, and the invocation lock is released for another attempt.
  await taps(page);
  await expect.poll(() => alerts).toBe(2);
  await page.reload();
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeVisible();
});

test('bounded update integration: waits for installing and activation, ignores duplicate invocation', async ({ page }) => {
  // Deliberately mocked SW lifecycle, not evidence of a two-deployment network update.
  await page.addInitScript(() => {
    ServiceWorkerRegistration.prototype.update = async function () {
      sessionStorage.setItem('refresh-events', 'update');
      const worker = {
        state: 'installing',
        postMessage(message: { type: string }) {
          if (message.type !== 'SKIP_WAITING') throw Error('Wrong activation protocol');
          sessionStorage.setItem('refresh-events', 'installed,skip');
          worker.state = 'activating';
          setTimeout(() => {
            worker.state = 'activated';
            sessionStorage.setItem('refresh-events', 'activated');
          }, 600);
        },
      };
      Object.defineProperty(this, 'installing', { configurable: true, get: () => worker });
      Object.defineProperty(this, 'waiting', { configurable: true, get: () => worker.state === 'installed' ? worker : null });
      setTimeout(() => { worker.state = 'installed'; }, 600);
      return this;
    };
  });
  await loaded(page);
  let confirms = 0;
  page.on('dialog', async dialog => { confirms++; await dialog.accept(); });
  await taps(page);
  await taps(page);
  expect(confirms).toBe(1);
  await expect.poll(() => page.evaluate(() => sessionStorage.getItem('refresh-events'))).toBe('installed,skip');
  const reloaded = page.waitForEvent('load');
  await reloaded;
  expect(await page.evaluate(() => sessionStorage.getItem('refresh-events'))).toBe('activated');
});

test('interactive targets in the hotspot do not count and pointer/click events do not double count', async ({ page }) => {
  await loaded(page);
  let confirms = 0;
  page.on('dialog', async dialog => { confirms++; await dialog.dismiss(); });
  // Move an existing control into the corner; do not introduce shortcut UI.
  await page.locator('#start').evaluate(button => { button.style.cssText = 'transition:none;position:fixed;left:auto;right:0;top:0;transform:none;width:48px;height:48px;min-width:0;min-height:0'; button.onclick = null; });
  const size = page.viewportSize()!;
  await expect(page.locator('#start')).toHaveCSS('transition-duration', '0s');
  expect(await page.locator('#start').boundingBox()).toEqual({ x: size.width - 48, y: 0, width: 48, height: 48 });
  expect(await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)?.closest('button')?.id, { x: size.width - 16, y: 16 })).toBe('start');
  await taps(page);
  expect(confirms).toBe(0);
  await page.locator('#start').evaluate(button => { button.style.cssText = ''; });
  await taps(page, 3);
  expect(confirms).toBe(0);
  await taps(page, 2);
  await expect.poll(() => confirms).toBe(1);
});

for (const viewport of [{ width: 768, height: 1024 }, { width: 1024, height: 768 }]) {
  test(`hotspot stays usable without covering live controls at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await loaded(page);
    let confirms = 0;
    page.on('dialog', async dialog => { confirms++; await dialog.dismiss(); });
    // Exercise live layout without loading models; all existing controls keep their real CSS.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.booth')!.dataset.state = 'live';
      document.querySelector<HTMLElement>('#start')!.hidden = true;
      document.querySelector<HTMLElement>('#categories')!.hidden = false;
      document.querySelectorAll<HTMLButtonElement>('#categories button').forEach(button => { button.disabled = false; });
      document.querySelector<HTMLButtonElement>('#shutter')!.hidden = false;
    });
    const point = { x: viewport.width - 16, y: 16 };
    expect(await page.evaluate(({ x, y }) => Boolean(document.elementFromPoint(x, y)?.closest('button, a, input, select, textarea, [role="button"]')), point)).toBe(false);
    for (const button of await page.locator('#categories button, #shutter').all()) {
      const box = (await button.boundingBox())!;
      expect(box.x + box.width <= viewport.width - 48 || box.y >= 48).toBe(true);
    }
    await taps(page);
    await expect.poll(() => confirms).toBe(1);
  });
}

test('real new service worker installs, activates and serves its distinct cached version before reload', async ({ page }) => {
  const fixture = await startRefreshFixture();
  try {
    await page.goto(fixture.origin);
    await page.evaluate(async () => { await navigator.serviceWorker.ready; });
    await page.reload();
    await expect(page.locator('meta[name="refresh-fixture-version"]')).toHaveAttribute('content', '1');
    fixture.publishUpdate();
    let navigations = 0, confirms = 0;
    page.on('framenavigated', frame => { if (frame === page.mainFrame()) navigations++; });
    page.on('dialog', async dialog => {
      expect(dialog.type()).toBe('confirm');
      confirms++;
      await dialog.accept();
    });
    await taps(page);
    await expect.poll(() => fixture.installStarted).toBe(true);
    expect(navigations).toBe(0);
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.installing?.state)).toBe('installing');
    // A second five taps during the update must neither ask again nor reload.
    await taps(page);
    expect(confirms).toBe(1);
    fixture.releaseInstall();
    await expect.poll(() => fixture.activationStarted).toBe(true);
    expect(navigations).toBe(0);
    await expect(page.locator('meta[name="refresh-fixture-version"]')).toHaveAttribute('content', '1');
    const reloaded = page.waitForEvent('load');
    fixture.releaseActivation();
    await reloaded;
    expect(navigations).toBe(1);
    await expect(page.locator('meta[name="refresh-fixture-version"]')).toHaveAttribute('content', '2');
    expect(await page.evaluate(async () => (await navigator.serviceWorker.getRegistration())?.active?.state)).toBe('activated');
    expect(await page.evaluate(() => caches.keys())).toEqual(expect.arrayContaining(['refresh-fixture-1', 'refresh-fixture-2']));
  } finally { await fixture.close(); }
});
