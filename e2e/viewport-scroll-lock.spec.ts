import { test, expect, type CDPSession, type Page } from '@playwright/test';

test.use({ hasTouch: true });

async function swipe(session: CDPSession, x: number, y: number, dx: number, dy: number) {
  await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
  for (let step = 1; step <= 12; step++) {
    await session.send('Input.dispatchTouchEvent', {
      type: 'touchMove', touchPoints: [{ x: x + dx * step / 12, y: y + dy * step / 12 }],
    });
    await new Promise(resolve => setTimeout(resolve, 16));
  }
  await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
}

async function expectDocumentAtOrigin(page: Page) {
  await expect.poll(() => page.evaluate(() => [
    scrollX, scrollY, document.documentElement.scrollLeft, document.documentElement.scrollTop,
    document.body.scrollLeft, document.body.scrollTop,
  ])).toEqual([0, 0, 0, 0, 0, 0]);
}

for (const initialPortrait of [true, false]) {
  test(`viewport stays locked with real touch scrolling and rotation from ${initialPortrait ? 'portrait' : 'landscape'}`, async ({ page, context, browserName }) => {
    test.skip(browserName !== 'chromium', 'Trusted touch swipes use Chromium CDP; no synthetic DOM touch proof.');
    const session = await context.newCDPSession(page);
    await page.setViewportSize(initialPortrait ? { width: 768, height: 1024 } : { width: 1024, height: 768 });
    await page.goto('/');

    // Arrange: exert overflow pressure without changing the app's layout or controls.
    await page.evaluate(() => {
      const pressure = document.createElement('div');
      pressure.id = 'overflow-pressure';
      pressure.style.cssText = 'position:absolute;top:200vh;left:200vw;width:200px;height:200px';
      document.body.append(pressure);
    });
    await page.getByRole('button', { name: 'Start camera' }).tap();
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });

    for (const portrait of [initialPortrait, !initialPortrait]) {
      await page.setViewportSize(portrait ? { width: 768, height: 1024 } : { width: 1024, height: 768 });
      // Act: scroll the document by script, wheel and trusted touch, outside the picker.
      await page.evaluate(() => {
        window.scrollTo(9999, 9999);
        document.documentElement.scrollTo(9999, 9999);
        document.body.scrollTo(9999, 9999);
        document.getElementById('overflow-pressure')!.scrollIntoView();
      });
      const stage = (await page.locator('.stage').boundingBox())!;
      await page.mouse.move(stage.x + stage.width / 2, stage.y + stage.height / 2);
      await page.mouse.wheel(600, 600);
      await swipe(session, stage.x + stage.width / 2, stage.y + stage.height * .7, 0, -180);
      await swipe(session, stage.x + stage.width / 2, stage.y + stage.height * .3, 0, 180);
      await expectDocumentAtOrigin(page);

      await page.getByRole('button', { name: 'Group', exact: true }).tap();
      const picker = page.locator('#choices');
      const box = (await picker.boundingBox())!;
      // Arrange: begin at the leading edge, then swipe on actual option buttons.
      await picker.evaluate(element => element.scrollTo(0, 0));
      const offset = () => picker.evaluate((element, horizontal) => horizontal ? element.scrollLeft : element.scrollTop, portrait);
      const x = portrait ? box.x + box.width - 35 : box.x + box.width / 2;
      const y = portrait ? box.y + box.height / 2 : box.y + box.height - 35;
      const distance = portrait ? box.width - 70 : box.height - 70;
      await swipe(session, x, y, portrait ? -distance : 0, portrait ? 0 : -distance);
      // Assert: touch really scrolls the picker, rather than merely accepting CSS declarations.
      await expect.poll(offset).toBeGreaterThan(50);
      for (let i = 0; i < 5; i++) await swipe(session, x, y, portrait ? -distance : 0, portrait ? 0 : -distance);
      const last = picker.getByRole('button').last();
      await expect(last).toBeInViewport({ ratio: 1 });
      await expect.poll(async () => picker.evaluate((element, horizontal) => horizontal
        ? element.scrollWidth - element.clientWidth - element.scrollLeft
        : element.scrollHeight - element.clientHeight - element.scrollTop, portrait)).toBeLessThan(2);
      // Act: wheel beyond the trailing edge and across the blocked axis.
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await page.mouse.wheel(1000, 1000);
      await expectDocumentAtOrigin(page);
      // Assert before tapping: Playwright must not make the last choice reachable by scrolling it for us.
      await expect(last).toBeInViewport({ ratio: 1 });
      const lastName = await last.getAttribute('aria-label');
      await last.tap();
      await expect(picker).toBeHidden();
      await page.getByRole('button', { name: 'Group', exact: true }).tap();
      await expect(page.getByRole('button', { name: lastName!, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await page.getByRole('button', { name: 'Group', exact: true }).tap();

      // Assert: capture and review controls remain reachable after gestures and rotation.
      const shutter = page.getByRole('button', { name: 'Take photo' });
      await expect(shutter).toBeInViewport({ ratio: 1 });
      await shutter.tap();
      await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
      await expect(page.getByRole('button', { name: 'Keep photo' })).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('button', { name: 'Retake photo' })).toBeInViewport({ ratio: 1 });
      await expectDocumentAtOrigin(page);
      await page.getByRole('button', { name: 'Retake photo' }).tap();
    }

    // Assert: the fixed viewport does not intercept the adult five-tap gesture.
    let confirmations = 0;
    page.on('dialog', async dialog => { confirmations++; await dialog.dismiss(); });
    const size = page.viewportSize()!;
    for (let i = 0; i < 5; i++) await page.touchscreen.tap(size.width - 16, 16);
    await expect.poll(() => confirmations).toBe(1);
    await expectDocumentAtOrigin(page);
  });
}
