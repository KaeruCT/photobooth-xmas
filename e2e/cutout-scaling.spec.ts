import { test, expect } from '@playwright/test';

for (const portrait of [false, true]) {
  test(`fixed cutout scaling with synthetic face-like pattern, ${portrait ? '3x4' : '4x3'} camera`, async ({ page }) => {
    await page.addInitScript(({ portrait }) => {
      navigator.mediaDevices.getUserMedia = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = portrait ? 720 : 960; canvas.height = portrait ? 960 : 720;
        const c = canvas.getContext('2d')!;
        (window as unknown as { syntheticCamera: HTMLCanvasElement }).syntheticCamera = canvas;
        const draw = () => {
          for (const [i, color] of ['#22bbbb', '#bb22bb', '#bbbb22'].entries()) {
            c.fillStyle = color; c.fillRect(i * canvas.width / 3, 0, canvas.width / 3, canvas.height);
          }
          // Deliberately synthetic: a repeated smiling oval pattern, not real-person evidence.
          for (const x of [.2, .5, .8]) {
            c.save(); c.translate(x * canvas.width, .5 * canvas.height);
            c.fillStyle = '#ffcc88'; c.beginPath(); c.ellipse(0, 0, canvas.width * .095, canvas.height * .18, 0, 0, Math.PI * 2); c.fill();
            c.fillStyle = '#442266';
            for (const dx of [-.03, .03]) { c.beginPath(); c.arc(dx * canvas.width, -.04 * canvas.height, 8, 0, Math.PI * 2); c.fill(); }
            c.strokeStyle = '#442266'; c.lineWidth = 5; c.beginPath(); c.arc(0, .03 * canvas.height, .035 * canvas.width, 0, Math.PI); c.stroke(); c.restore();
          }
          requestAnimationFrame(draw);
        };
        draw(); return canvas.captureStream(15);
      };
    }, { portrait });
    await page.goto('/');
    await page.getByRole('button', { name: 'Start camera' }).click();
    await expect(page.getByRole('button', { name: 'Take photo' })).toBeEnabled({ timeout: 90_000 });
    for (const [category, name] of [['Single person', 'Santa'], ['Group', 'Santa Reindeer Penguin'], ['Group', 'Three Elves'], ['Group', 'Santa two Reindeer']]) {
      await page.getByRole('button', { name: category, exact: true }).click();
      await page.getByRole('button', { name, exact: true }).click();
      await expect.poll(() => page.locator('#view').evaluate((c: HTMLCanvasElement) => c.width / c.height)).toBeCloseTo(3508 / 4961, 3);
      await page.waitForTimeout(300);
      const checkPixels = async (target: '#view' | '#review') => {
        if (name === 'Santa') return;
        const result = await page.locator(target).evaluate(async (element, selectedName) => {
          const manifest = await (await fetch('/assets.json')).json();
          const cutout = manifest.cutouts.find((c: { name: string }) => c.name === selectedName);
          if (cutout?.openings?.length !== 3) throw new Error(`Expected three openings for ${selectedName}`);
          const source = (window as unknown as { syntheticCamera: HTMLCanvasElement }).syntheticCamera;
          const mirror = document.createElement('canvas'); mirror.width = source.width; mirror.height = source.height;
          const m = mirror.getContext('2d')!; m.translate(source.width, 0); m.scale(-1, 1); m.drawImage(source, 0, 0);
          const image = element as HTMLCanvasElement | HTMLImageElement;
          if (image instanceof HTMLImageElement) await image.decode();
          const w = image instanceof HTMLCanvasElement ? image.width : image.naturalWidth;
          const h = image instanceof HTMLCanvasElement ? image.height : image.naturalHeight;
          const expected = document.createElement('canvas'), actual = document.createElement('canvas'), artCanvas = document.createElement('canvas');
          for (const canvas of [expected, actual, artCanvas]) { canvas.width = w; canvas.height = h; }
          const e = expected.getContext('2d')!, a = actual.getContext('2d')!, artContext = artCanvas.getContext('2d')!;
          const art = new Image(); art.src = cutout.src; await art.decode(); artContext.drawImage(art, 0, 0, w, h);
          for (const [i, b] of cutout.openings.entries()) {
            const scale = Math.max((b.width * w + .02 * h) / (source.width / 3), (b.height * h + .02 * h) / source.height);
            const dw = source.width / 3 * scale, dh = source.height * scale;
            e.drawImage(mirror, i * source.width / 3, 0, source.width / 3, source.height,
              (b.x + b.width / 2) * w - dw / 2, (b.y + b.height / 2) * h - dh / 2, dw, dh);
          }
          a.drawImage(image, 0, 0);
          const pixels = a.getImageData(0, 0, w, h).data, wanted = e.getImageData(0, 0, w, h).data, alpha = artContext.getImageData(0, 0, w, h).data;
          let checked = 0, mismatches = 0;
          for (let y = 0; y < h; y += 7) for (let x = 0; x < w; x += 7) {
            const p = (y * w + x) * 4;
            if (alpha[p + 3] !== 0) continue;
            checked++;
            if ([0, 1, 2, 3].some(c => Math.abs(pixels[p + c] - wanted[p + c]) > 3)) mismatches++;
          }
          return { checked, mismatches };
        }, name);
        expect(result.checked).toBeGreaterThan(0);
        expect(result.mismatches).toBe(0);
      };
      await checkPixels('#view');
      await page.screenshot({ path: `screenshots/ui-revamp/scaled-pattern-${portrait ? '3x4' : '4x3'}-${name.replaceAll(' ', '-')}.png` });
      await page.getByRole('button', { name: 'Take photo' }).click();
      await expect(page.getByRole('button', { name: 'Keep photo' })).toBeVisible({ timeout: 10_000 });
      const opaque = await page.locator('#review').evaluate(async (img: HTMLImageElement) => {
        await img.decode(); const c = document.createElement('canvas'); c.width = img.naturalWidth; c.height = img.naturalHeight;
        const ctx = c.getContext('2d')!; ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, c.width, c.height).data;
        for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return false;
        return true;
      });
      await checkPixels('#review');
      expect(opaque, 'all alpha openings must have camera pixels behind them').toBe(true);
      await page.screenshot({ path: `screenshots/ui-revamp/scaled-pattern-${portrait ? '3x4' : '4x3'}-${name.replaceAll(' ', '-')}-export.png` });
      await page.getByRole('button', { name: 'Retake photo' }).click();
    }
  });
}
