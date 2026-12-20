import { test, expect } from '@playwright/test';
import { readFileSync } from 'node:fs';
import ts from 'typescript';

// Exercise the real renderer without adding test hooks to the app or using a person's photo.
const javascript = (path: string) => ts.transpileModule(readFileSync(path, 'utf8'), { compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.ES2022 } }).outputText;
const propsUrl = `data:text/javascript;base64,${Buffer.from(javascript('src/render/props.ts')).toString('base64')}`;
const renderer = javascript('src/render/compositor.ts').replace("'./props'", JSON.stringify(propsUrl));

test('layered costumes on synthetic tilted faces, preview/export and independent strips', async ({ page }) => {
  await page.goto('/');
  const result = await page.evaluate(async (source) => {
    const url = URL.createObjectURL(new Blob([source], { type: 'text/javascript' }));
    const { renderPhoto } = await import(/* @vite-ignore */ url); URL.revokeObjectURL(url);
    const manifest = await (await fetch('/assets.json')).json();
    const images = new Map();
    for (const item of [...manifest.props.flatMap((p: any) => p.layers), ...manifest.cutouts.filter((c: any) => c.src)]) {
      const image = new Image(); image.src = item.src; await image.decode(); images.set(item.src, image);
    }
    document.body.replaceChildren(); document.body.style.cssText = 'background:#dde7ee;display:flex;align-items:flex-start;flex-wrap:wrap;gap:12px;padding:12px';
    const camera = document.createElement('canvas'); camera.width = 960; camera.height = 720;
    const c = camera.getContext('2d')!;
    c.fillStyle = '#98c5d5'; c.fillRect(0, 0, 960, 720);
    const landmarks = [.18, .5, .82].map((x, i) => {
      const p = Array.from({ length: 478 }, () => ({ x, y: .5 }));
      const angle = [-.15, 0, .15][i];
      const point = (dx: number, dy: number) => ({ x: x + (dx * Math.cos(angle) - dy * Math.sin(angle)) / 960, y: .5 + (dx * Math.sin(angle) + dy * Math.cos(angle)) / 720 });
      p[10] = point(0, -105); p[152] = point(0, 105);
      p[33] = point(-40, -30); p[263] = point(40, -30);
      p[234] = point(-65, 0); p[454] = point(65, 0);
      p[1] = point(0, 0); p[164] = point(0, 20);
      c.save(); c.translate((1 - x) * 960, 360); c.rotate(-angle);
      c.fillStyle = '#f4cba3'; c.beginPath(); c.ellipse(0, 0, 65, 105, 0, 0, 2 * Math.PI); c.fill();
      c.fillStyle = '#332233'; for (const dx of [-40, 40]) { c.beginPath(); c.arc(dx, -30, 5, 0, 2 * Math.PI); c.fill(); }
      c.fillRect(-15, 20, 30, 3); c.restore(); return p;
    });
    const checks: number[] = [];
    for (const prop of ['santa', 'santa-hat', 'reindeer']) for (const cutout of ['none', 'three-elves']) {
      const canvases = [1, 2].map(scale => {
        const out = document.createElement('canvas'); out.width = (cutout === 'none' ? 960 : 509) * scale; out.height = 720 * scale;
        renderPhoto(out, { camera, mask: camera, landmarks, selections: { background: 'none', prop, cutout }, assets: { manifest, images } });
        if (scale === 1) { out.style.width = '480px'; out.style.height = 'auto'; document.body.append(out); }
        return out;
      });
      const normalized = document.createElement('canvas'); normalized.width = canvases[0].width; normalized.height = 720;
      normalized.getContext('2d')!.drawImage(canvases[1], 0, 0, normalized.width, 720);
      const a = canvases[0].getContext('2d')!.getImageData(0, 0, normalized.width, 720).data;
      const b = normalized.getContext('2d')!.getImageData(0, 0, normalized.width, 720).data;
      let error = 0; for (let i = 0; i < a.length; i++) error += Math.abs(a[i] - b[i]);
      checks.push(error / a.length);
    }
    return checks;
  }, renderer);
  for (const error of result) expect(error).toBeLessThan(3);
  await page.screenshot({ path: 'screenshots/costume-placement-synthetic.png', fullPage: true });
});
