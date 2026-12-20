import { test, expect } from '@playwright/test';
test('loads real models, decorates, captures full resolution, retakes and preserves choices while idle', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  for (const [category, item] of [['Backgrounds', 'space'], ['Props', 'Santa']]) {
    await page.getByRole('button', { name: category, exact: true }).click();
    await page.getByRole('button', { name: item, exact: true }).click();
  }
  await page.screenshot({ path: 'screenshots/ui-revamp/live.png' });
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
  const dimensions = await page.locator('#review').evaluate(async (img: HTMLImageElement) => { await img.decode(); return [img.naturalWidth, img.naturalHeight]; });
  const camera = await page.locator('video').evaluate((video: HTMLVideoElement) => [video.videoWidth, video.videoHeight]);
  expect(dimensions).toEqual(camera);
  await page.screenshot({ path: 'screenshots/ui-revamp/review.png' });
  await page.getByRole('button', { name: 'Retake photo' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled();
  await expect(page.locator('#status')).toHaveText('Pick some magic. Strike a pose!');
  // Assert: retaking keeps the selected background and costume.
  await page.getByRole('button', { name: 'Backgrounds', exact: true }).click();
  await expect(page.getByRole('button', { name: 'space', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Backgrounds', exact: true }).click();
  await page.getByRole('button', { name: 'Props', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Santa', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Santa', exact: true }).click();
  await page.clock.install();
  await page.clock.fastForward(61_000);
  await page.getByRole('button', { name: 'Props', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Santa', exact: true })).toHaveAttribute('aria-pressed', 'true');
  expect(errors).toEqual([]);
});
test('start and shutter camera icons stay centered across mobile and tablet viewports', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 768, height: 1024 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(page.locator('.booth')).toHaveAttribute('data-state', 'start');
    const checkCentered = async (id: 'start' | 'shutter', size: number) => {
      const button = page.locator(`#${id}`);
      await expect(button).toBeVisible();
      await expect(button).toBeEnabled();
      const image = button.locator('img');
      await image.evaluate((img: HTMLImageElement) => img.decode());
      const geometry = await button.evaluate(element => {
        const button = element.getBoundingClientRect();
        const icon = element.querySelector('img')!.getBoundingClientRect();
        return {
          width: button.width, height: button.height,
          dx: Math.abs(icon.x + icon.width / 2 - button.x - button.width / 2),
          dy: Math.abs(icon.y + icon.height / 2 - button.y - button.height / 2),
        };
      });
      expect(geometry.width).toBeCloseTo(size, 3);
      expect(geometry.height).toBeCloseTo(size, 3);
      expect(geometry.dx, `${id} horizontal center at ${viewport.width}x${viewport.height}`).toBeLessThan(1);
      expect(geometry.dy, `${id} vertical center at ${viewport.width}x${viewport.height}`).toBeLessThan(1);
    };
    await checkCentered('start', 160);
    // Exercise live control CSS without acquiring a camera or loading vision models.
    await page.evaluate(() => {
      document.querySelector<HTMLElement>('.booth')!.dataset.state = 'live';
      document.querySelector<HTMLButtonElement>('#start')!.hidden = true;
      document.querySelector<HTMLElement>('#categories')!.hidden = false;
      const shutter = document.querySelector<HTMLButtonElement>('#shutter')!;
      shutter.hidden = false;
      shutter.disabled = false;
    });
    await checkCentered('shutter', viewport.width <= 600 ? 56 : 88);
  }
});
test('camera permission error offers retry without page errors', async ({ page }) => {
  await page.addInitScript(() => { navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Denied', 'NotAllowedError'); }; });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await expect(page.getByRole('alert')).toContainText('camera permission');
});
test('installed shell and all models work after an offline reload', async ({ page, context }) => {
  await page.goto('/');
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;

  });
  await page.reload();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await context.setOffline(true);
  await page.reload();
  // Assert: all costume layers and picker icons are actually available offline.
  const offlineCostumes = await page.evaluate(async () => {
    const manifest = await (await fetch('/assets.json')).json();
    const paths = [...new Set<string>(manifest.props.flatMap((p: { thumb?: string; layers: { src: string }[] }) => [...p.layers.map(layer => layer.src), ...(p.thumb ? [p.thumb] : [])]))];
    return Promise.all(paths.map(async (src: string) => {
      const image = new Image(); image.src = src; await image.decode(); return image.naturalWidth > 0;
    }));
  });
  expect(offlineCostumes).toEqual(Array(6).fill(true));
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  // Act: select the standalone hat offline, then reopen its picker.
  await page.getByRole('button', { name: 'Props', exact: true }).click();
  await page.getByRole('button', { name: 'Santa hat', exact: true }).click();
  await page.getByRole('button', { name: 'Props', exact: true }).click();
  // Assert: the standalone choice stays selected and reuses the hat artwork.
  const hat = page.getByRole('button', { name: 'Santa hat', exact: true });
  await expect(hat).toHaveAttribute('aria-pressed', 'true');
  await expect(hat.locator('img')).toHaveAttribute('src', '/assets/props/santa-hat.png');
  await page.getByRole('button', { name: 'Backgrounds', exact: true }).click();
  await page.getByRole('button', { name: 'garden', exact: true }).click();
  await page.getByRole('button', { name: 'Group', exact: true }).click();
  await page.getByRole('button', { name: 'Santa Reindeer', exact: true }).click();
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
});
test('hiding during asynchronous encoding cancels capture and releases the camera', async ({ page }) => {
  // Arrange: hold the encoder completion until after camera cleanup.
  await page.addInitScript(() => {
    HTMLCanvasElement.prototype.toBlob = function (callback) {
      (window as unknown as { finishEncoding: () => void }).finishEncoding = () => callback(new Blob(['late'], { type: 'image/png' }));
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  // Act: shutter starts encoding synchronously; hiding cancels that action.
  await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#shutter')!.click();
    if (document.querySelector('.booth')!.getAttribute('data-state') !== 'encoding') throw new Error('Shutter did not freeze immediately');
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
    (window as unknown as { finishEncoding: () => void }).finishEncoding();
  });
  // Assert: late encoding cannot restore review or retain the stream.
  await expect(page.locator('#review')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled();
  expect(await page.locator('video').evaluate((video: HTMLVideoElement) => video.srcObject)).toBeNull();
});
test('late camera acquisition is stopped after startup cancellation', async ({ page }) => {
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      (window as unknown as { acquired: MediaStream }).acquired = stream;
      await new Promise(resolve => setTimeout(resolve, 1000));
      return stream;
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect.poll(() => page.evaluate(() => !!(window as unknown as { acquired?: MediaStream }).acquired)).toBe(true);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });
  await expect.poll(() => page.evaluate(() => (window as unknown as { acquired: MediaStream }).acquired.getTracks().every(track => track.readyState === 'ended'))).toBe(true);
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeEnabled();
  await expect(page.locator('#shutter')).toBeHidden();
  await expect(page.locator('#shutter')).toBeDisabled();
});
test('reduced motion never leaves the flash covering the review', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  await page.getByRole('button', { name: 'Take photo' }).click();
  await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
  await expect(page.locator('#review')).toBeVisible();
  expect(await page.locator('.stage').evaluate(stage => getComputedStyle(stage, '::after').display)).toBe('none');
});
test('capture uses one frozen full-resolution source for inference and composition', async ({ page }) => {
  await page.addInitScript(() => {
    const original = CanvasRenderingContext2D.prototype.drawImage;
    let frozen: HTMLCanvasElement | null = null;
    const reads: string[] = [];
    (window as unknown as { captureReads: string[] }).captureReads = reads;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: [CanvasImageSource, number, number] | [CanvasImageSource, number, number, number, number] | Parameters<typeof original>) {
      const source = args[0];
      if (source instanceof HTMLVideoElement && args.length === 3) {
        frozen = this.canvas;
        reads.push(`freeze:${frozen.width}x${frozen.height}`);
      } else if (frozen && source === frozen) {
        reads.push(this.canvas.width <= 480 ? 'infer:frozen' : 'compose:frozen');
      }
      return original.apply(this, args);
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  // Act and assert in the same JavaScript turn, without advancing any timers.
  const immediate = await page.evaluate(() => {
    document.querySelector<HTMLButtonElement>('#shutter')!.click();
    document.querySelector<HTMLButtonElement>('#shutter')!.click();
    return { reads: [...(window as unknown as { captureReads: string[] }).captureReads],
      locked: document.querySelector<HTMLButtonElement>('#shutter')!.disabled,
      flash: document.querySelector('.stage')!.classList.contains('flash') };
  });
  expect(immediate.reads).toHaveLength(3);
  expect(immediate.locked).toBe(true);
  expect(immediate.flash).toBe(true);
  await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
  const size = await page.locator('video').evaluate((video: HTMLVideoElement) => `${video.videoWidth}x${video.videoHeight}`);
  expect(await page.evaluate(() => (window as unknown as { captureReads: string[] }).captureReads)).toEqual([
    `freeze:${size}`, 'infer:frozen', 'compose:frozen',
  ]);
});
for (const failure of ['throw', 'null'] as const) {
  test(`PNG encoding ${failure} recovers visibly and allows a successful retry`, async ({ page }) => {
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.addInitScript(mode => {
      const original = HTMLCanvasElement.prototype.toBlob;
      let failed = false;
      HTMLCanvasElement.prototype.toBlob = function (callback, ...args) {
        if (!failed) {
          failed = true;
          if (mode === 'throw') throw new Error('injected encoding failure');
          callback(null);
          return;
        }
        return original.call(this, callback, ...args);
      };
    }, failure);
    await page.goto('/');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
    await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(page.locator('#status')).toContainText('Photo failed:', { timeout: 10_000 });
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled();
    await expect(page.locator('#review')).toBeHidden();
    await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
    expect(errors).toEqual([]);
  });
}
test('startup cannot reopen while asset loading owns a camera', async ({ page }) => {
  let releaseAssets!: () => void;
  const blockedAssets = new Promise<void>(resolve => { releaseAssets = resolve; });
  await page.route('**/assets.json', async route => {
    await blockedAssets;
    await route.continue();
  }, { times: 1 });
  await page.addInitScript(() => {
    const original = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
    const streams: MediaStream[] = [];
    (window as unknown as { acquiredStreams: MediaStream[] }).acquiredStreams = streams;
    navigator.mediaDevices.getUserMedia = async constraints => {
      const stream = await original(constraints);
      streams.push(stream);
      return stream;
    };
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.locator('#status')).toContainText('Loading our festive magic');
  await expect(page.getByRole('button', { name: 'Start camera' })).toBeDisabled();
  expect(await page.evaluate(() => (window as unknown as { acquiredStreams: MediaStream[] }).acquiredStreams.length)).toBe(1);
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { value: true, configurable: true });
    document.dispatchEvent(new Event('visibilitychange'));
    Object.defineProperty(document, 'hidden', { value: false, configurable: true });
  });
  expect(await page.evaluate(() => (window as unknown as { acquiredStreams: MediaStream[] }).acquiredStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')))).toBe(true);
  releaseAssets();
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  expect(await page.evaluate(() => (window as unknown as { acquiredStreams: MediaStream[] }).acquiredStreams.length)).toBe(2);
  await page.evaluate(() => window.dispatchEvent(new Event('pagehide')));
  expect(await page.evaluate(() => (window as unknown as { acquiredStreams: MediaStream[] }).acquiredStreams.every(stream => stream.getTracks().every(track => track.readyState === 'ended')))).toBe(true);
});

test('portrait decorations, capture and review stay reachable through orientation changes', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.goto('/');
  await expect(page.locator('#guide')).toHaveCount(0);
  await page.getByRole('button', { name: 'Start camera' }).click();
  const shutter = page.getByRole('button', { name: 'Take photo' });
  await expect(shutter).toBeEnabled({ timeout: 90_000 });
  await expect(page.locator('#categories button')).toHaveCount(4);
  const reachable = async (name: string, minimum = 88) => {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeVisible();
    await expect(button).toBeInViewport({ ratio: 1 });
    expect(await button.evaluate((element, size) => {
      const rect = element.getBoundingClientRect();
      const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return rect.width >= size && rect.height >= size && element.contains(hit);
    }, minimum)).toBe(true);
  };
  for (const [category, item] of [['Backgrounds', 'space'], ['Props', 'Santa']]) {
    await reachable(category);
    await page.getByRole('button', { name: category, exact: true }).click();
    const choice = page.getByRole('button', { name: item, exact: true });
    await choice.scrollIntoViewIfNeeded();
    await reachable(item, 120);
    await choice.click();
    await expect(page.locator('#choices')).toBeHidden();
    await expect(page.getByRole('button', { name: category, exact: true })).toHaveAttribute('aria-pressed', 'false');
    await reachable('Take photo');
  }
  await expect(page.locator('#view')).toHaveCSS('object-fit', 'contain');
  await page.screenshot({ path: 'screenshots/ui-revamp/portrait-live.png' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await reachable('Take photo');
  await page.setViewportSize({ width: 768, height: 1024 });
  await shutter.click();
  await expect(page.locator('#countdown')).toHaveCount(0);
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.setViewportSize({ width: 768, height: 1024 });
  await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
  await reachable('Keep photo');
  await reachable('Retake photo');
  const dimensions = await page.locator('#review').evaluate(async (img: HTMLImageElement) => {
    await img.decode(); return [img.naturalWidth, img.naturalHeight];
  });
  expect(dimensions).toEqual(await page.locator('video').evaluate((video: HTMLVideoElement) => [video.videoWidth, video.videoHeight]));
  await expect(page.locator('#review')).toHaveCSS('object-fit', 'contain');
  await page.screenshot({ path: 'screenshots/ui-revamp/portrait-review.png' });
  await page.setViewportSize({ width: 1024, height: 768 });
  await reachable('Keep photo');
  await reachable('Retake photo');
  await page.setViewportSize({ width: 768, height: 1024 });
  await page.getByRole('button', { name: 'Retake photo' }).click();
  await expect(shutter).toBeEnabled();
  expect(errors).toEqual([]);
});

test('PWA manifest allows both device orientations', async ({ request }) => {
  const response = await request.get('/manifest.webmanifest');
  expect(response.ok()).toBe(true);
  const manifest = await response.json();
  expect([undefined, 'any']).toContain(manifest.orientation);
  expect(manifest.display).toBe('standalone');
});

for (const orientation of ['portrait', 'landscape'] as const) {
  test(`${orientation} single and group cutouts preserve full art and capture geometry`, async ({ page }) => {
    await page.setViewportSize(orientation === 'portrait' ? { width: 768, height: 1024 } : { width: 1024, height: 768 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
    const checkArt = async (target: '#view' | '#review', src: string) => {
      const result = await page.locator(target).evaluate(async (element, path) => {
        const art = new Image(); art.src = path; await art.decode();
        const image = element as HTMLCanvasElement | HTMLImageElement;
        if (image instanceof HTMLImageElement) await image.decode();
        const width = image instanceof HTMLCanvasElement ? image.width : image.naturalWidth;
        const height = image instanceof HTMLCanvasElement ? image.height : image.naturalHeight;
        const expected = document.createElement('canvas'), actual = document.createElement('canvas');
        expected.width = actual.width = width; expected.height = actual.height = height;
        const e = expected.getContext('2d')!, a = actual.getContext('2d')!;
        e.drawImage(art, 0, 0, width, height); a.drawImage(image, 0, 0);
        let checked = 0, mismatches = 0;
        for (let y = .05; y < 1; y += .15) for (let x = .05; x < 1; x += .15) {
          const original = e.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data;
          const rendered = a.getImageData(Math.floor(x * width), Math.floor(y * height), 1, 1).data;
          if (original[3] !== 255) continue;
          checked++;
          if (original.some((v, i) => Math.abs(v - rendered[i]) > 1)) mismatches++;
        }
        return { ratio: width / height, checked, mismatches };
      }, src);
      expect(result.ratio).toBeCloseTo(3508 / 4961, 3);
      expect(result.checked).toBeGreaterThan(20);
      expect(result.mismatches).toBe(0);
    };
    for (const [category, name, src, count] of [
      ['Single person', 'Santa', '/assets/cutouts/07-santa.png', 7],
      ['Group', 'Santa Reindeer', '/assets/cutouts/01-santa-reindeer.png', 10],
    ] as const) {
      await page.getByRole('button', { name: category, exact: true }).click();
      await expect(page.locator('#choices button')).toHaveCount(count);
      await expect(page.getByRole('button', { name: 'None', exact: true })).toHaveAttribute('aria-pressed', String(category === 'Single person'));
      if (category === 'Group') {
        // Assert: opening another category keeps Santa active until a choice is selected.
        await checkArt('#view', '/assets/cutouts/07-santa.png');
      }
      if (category === 'Single person') await expect(page.getByRole('button', { name: 'Santa Reindeer', exact: true })).toHaveCount(0);
      else await expect(page.getByRole('button', { name: 'Santa', exact: true })).toHaveCount(0);
      await page.getByRole('button', { name, exact: true }).click();
      await expect(page.locator('#choices')).toBeHidden();
      await page.getByRole('button', { name: category, exact: true }).click();
      await expect(page.getByRole('button', { name, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect.poll(() => page.locator('#view').evaluate((c: HTMLCanvasElement) => c.width / c.height)).toBeCloseTo(3508 / 4961, 3);
      await checkArt('#view', src);
      await page.screenshot({ path: `screenshots/ui-revamp/cutout-${category === 'Group' ? 'group' : 'single'}-${orientation}.png` });
      await page.getByRole('button', { name: 'None', exact: true }).click();
      await expect(page.locator('#choices')).toBeHidden();
      await expect.poll(() => page.locator('#view').evaluate((c: HTMLCanvasElement) => c.width / c.height)).toBeCloseTo(await page.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth / v.videoHeight));
      await page.getByRole('button', { name: category, exact: true }).click();
      await page.getByRole('button', { name, exact: true }).click();
      if (category === 'Single person') {
        await page.getByRole('button', { name: 'Take photo' }).click();
        await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
        await checkArt('#review', src);
        await page.screenshot({ path: `screenshots/ui-revamp/cutout-single-${orientation}-review.png` });
        await page.getByRole('button', { name: 'Retake photo' }).click();
        await page.getByRole('button', { name: 'Single person', exact: true }).click();
        await page.getByRole('button', { name, exact: true }).click();
      }
    }
    await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
    await checkArt('#review', '/assets/cutouts/01-santa-reindeer.png');
    await page.screenshot({ path: `screenshots/ui-revamp/cutout-group-${orientation}-review.png` });
    await page.getByRole('button', { name: 'Retake photo' }).click();
    await page.getByRole('button', { name: 'Group', exact: true }).click();
    await expect(page.getByRole('button', { name: 'None', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect.poll(() => page.locator('#view').evaluate((c: HTMLCanvasElement) => c.width / c.height)).toBeCloseTo(await page.locator('video').evaluate((v: HTMLVideoElement) => v.videoWidth / v.videoHeight));
  });
}

test('narrow screen retains five reachable category controls without horizontal overflow', async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 900 });
  await page.goto('/');
  await page.getByRole('button', { name: 'Start camera' }).click();
  await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
  for (const name of ['Backgrounds', 'Props', 'Single person', 'Group', 'Take photo']) {
    const button = page.getByRole('button', { name, exact: true });
    await expect(button).toBeInViewport({ ratio: 1 });
    const rect = await button.boundingBox();
    expect(rect!.width).toBeGreaterThanOrEqual(name === 'Take photo' ? 56 : 48);
    expect(rect!.height).toBeGreaterThanOrEqual(56);
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.screenshot({ path: 'screenshots/ui-revamp/cutout-mobile.png' });
});

for (const viewport of [
  { width: 768, height: 1024 }, { width: 1024, height: 768 },
  { width: 1180, height: 820 }, { width: 390, height: 844 },
]) {
  test(`wordless controls maximize contained artwork at ${viewport.width}x${viewport.height}`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const prefix = `screenshots/ui-revamp/${viewport.width}x${viewport.height}`;
    await page.goto('/');
    const wordless = async () => {
      await expect(page.locator('h1, h2, header')).toHaveCount(0);
      const visibleText = await page.locator('body').evaluate(body => {
        const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
        const text: string[] = [];
        while (walker.nextNode()) {
          const parent = walker.currentNode.parentElement!;
          if (!parent.closest('.sr-only, [hidden], script') && parent.getClientRects().length) text.push(walker.currentNode.textContent ?? '');
        }
        return text.join('').trim();
      });
      expect(visibleText).not.toMatch(/\p{Extended_Pictographic}/u);
      for (const button of await page.locator('button:visible').all()) {
        expect((await button.innerText()).trim()).toBe('');
        await expect(button).toHaveAttribute('aria-label', /\S/);
      }
      // Normal flow is entirely pictorial; errors are separate states.
      expect(visibleText).toBe('');
    };
    const checkGeometry = async (target: '#view' | '#review') => {
      const image = await page.locator(target).evaluate(async node => {
        const element = node as HTMLCanvasElement | HTMLImageElement;
        if (element instanceof HTMLImageElement) await element.decode();
        const width = element instanceof HTMLCanvasElement ? element.width : element.naturalWidth;
        const height = element instanceof HTMLCanvasElement ? element.height : element.naturalHeight;
        const box = element.getBoundingClientRect();
        const scale = Math.min(box.width / width, box.height / height);
        return { x: box.x + (box.width - width * scale) / 2, y: box.y + (box.height - height * scale) / 2, width: width * scale, height: height * scale };
      });
      const minimum = viewport.width > viewport.height ? 700 : viewport.width >= 768 ? 880 : 510;
      expect(image.height).toBeGreaterThanOrEqual(minimum);
      const boxes = [];
      for (const button of await page.locator('#categories button:visible, #shutter:visible, #review-actions button:visible').all()) {
        await expect(button).toBeInViewport({ ratio: 1 });
        const box = (await button.boundingBox())!;
        const isCategory = await button.evaluate(element => element.closest('#categories') !== null);
        const minimumWidth = viewport.width < 600 ? (isCategory ? 48 : 56) : 88;
        const minimumHeight = viewport.width < 600 ? 56 : 88;
        expect(box.width).toBeGreaterThanOrEqual(minimumWidth);
        expect(box.height).toBeGreaterThanOrEqual(minimumHeight);
        const overlaps = (a: typeof box, b: typeof box) => a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
        expect(overlaps(box, image)).toBe(false);
        for (const other of boxes) expect(overlaps(box, other)).toBe(false);
        boxes.push(box);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth && document.documentElement.scrollHeight <= innerHeight)).toBe(true);
    };
    await wordless();
    await page.screenshot({ path: `${prefix}-start.png` });
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
    await wordless();
    await page.screenshot({ path: `${prefix}-live.png` });
    await page.getByRole('button', { name: 'Single person', exact: true }).click();
    await page.getByRole('button', { name: 'Santa', exact: true }).click();
    await expect(page.locator('#choices')).toBeHidden();
    await expect.poll(() => page.locator('#view').evaluate((c: HTMLCanvasElement) => c.width / c.height)).toBeCloseTo(3508 / 4961, 3);
    await checkGeometry('#view');
    await wordless();
    await page.screenshot({ path: `${prefix}-cutout.png` });
    await page.getByRole('button', { name: 'Single person', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Single person', exact: true })).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByRole('button', { name: 'Santa', exact: true })).toHaveAttribute('aria-pressed', 'true');
    if (viewport.width > viewport.height) await checkGeometry('#view');
    await wordless();
    await page.screenshot({ path: `${prefix}-picker.png` });
    await page.getByRole('button', { name: 'Santa', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Single person', exact: true })).toHaveAttribute('aria-pressed', 'false');
    await page.getByRole('button', { name: 'Take photo' }).click();
    await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
    await expect(page.locator('button:visible')).toHaveCount(2);
    await checkGeometry('#review');
    await wordless();
    await page.screenshot({ path: `${prefix}-review.png` });
  });
}
