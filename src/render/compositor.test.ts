import { expect, it, vi } from 'vitest';
import { renderPhoto, coverRect, cutoutCameraRect, photoSize, threePersonCameraRects } from './compositor';
import type { LoadedAssets } from '../assets';
it('draws the camera base, then rotated props, then cutout', () => {
  const operations: string[] = [];
  let id = 0;
  const makeCanvas = () => {
    const name = `canvas${id++}`;
    const context = {
      clearRect: vi.fn(), drawImage: (image: { name?: string }) => operations.push(`draw:${image.name ?? 'buffer'}`),
      save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: () => operations.push('rotate'),
    };
    return { name, width: 100, height: 100, getContext: () => context };
  };
  vi.stubGlobal('document', { createElement: makeCanvas });
  const out = makeCanvas() as unknown as HTMLCanvasElement;
  const assets = {
    manifest: { backgrounds: [{ id: 'none', type: 'none' }], props: [{ id: 'hat', layers: [{ src: 'hat', anchor: 'forehead', widthScale: 1, offsetY: 0, attachment: { x: .59, y: .74 } }, { src: 'beard', anchor: 'upperLip', widthScale: 1, offsetY: 0, attachment: { x: .5, y: .17 } }] }], cutouts: [{ id: 'santa', src: 'cutout', openingBounds: { x: .3, y: .2, width: .3, height: .2 } }] },
    images: new Map([['hat', { name: 'hat', width: 100, height: 100 }], ['beard', { name: 'beard', width: 100, height: 200 }], ['cutout', { name: 'cutout' }]]),
  } as unknown as LoadedAssets;
  renderPhoto(out, { assets, camera: makeCanvas() as unknown as HTMLCanvasElement, mask: makeCanvas() as unknown as HTMLCanvasElement, landmarks: [Array.from({ length: 478 }, () => ({ x: .5, y: .5 }))], selections: { background: 'none', prop: 'hat', cutout: 'santa' } });
  expect(operations[0]).toBe('draw:canvas1');
  expect(operations.indexOf('draw:canvas1')).toBeLessThan(operations.indexOf('draw:hat'));
  expect(operations.indexOf('rotate')).toBeLessThan(operations.indexOf('draw:hat'));
  expect(operations.at(-1)).toBe('draw:cutout');
  vi.unstubAllGlobals();
});

it('retains the full camera without a cutout and uses portrait art aspect with one', () => {
  expect(photoSize(1600, 1200, false)).toEqual({ width: 1600, height: 1200 });
  for (const [w, h] of [[1600, 1200], [1200, 1600], [960, 720]]) {
    const size = photoSize(w, h, true);
    expect(size.width / size.height).toBeCloseTo(3508 / 4961, 3);
    expect(size.height).toBe(h);
  }
});
it('uses the same proportional centered camera crop for preview and capture', () => {
  const preview = coverRect(960, 720, 509, 720);
  const capture = coverRect(1600, 1200, 848, 1200);
  expect(preview.width / preview.height).toBeCloseTo(4 / 3);
  expect(capture.width / capture.height).toBeCloseTo(4 / 3);
  expect(preview.x / 720).toBeCloseTo(capture.x / 1200, 3);
  expect(preview.y).toBe(0);
});
it('transforms camera, segmentation mask and prop anchors together behind full cutout art', () => {
  const context = {
    clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn(),
  };
  const makeCanvas = () => ({ width: 100, height: 100, getContext: () => context });
  vi.stubGlobal('document', { createElement: makeCanvas });
  const out = { ...makeCanvas(), width: 70 } as unknown as HTMLCanvasElement;
  const camera = makeCanvas() as unknown as HTMLCanvasElement;
  const mask = makeCanvas() as unknown as HTMLCanvasElement;
  const art = { width: 1131, height: 1600 };
  const assets = {
    manifest: {
      backgrounds: [{ id: 'blur', type: 'blur' }],
      props: [{ id: 'hat', layers: [{ src: 'hat', anchor: 'forehead', widthScale: 1, offsetY: 0, attachment: { x: .59, y: .74 } }, { src: 'beard', anchor: 'upperLip', widthScale: 1, offsetY: 0, attachment: { x: .5, y: .17 } }] }],
      cutouts: [{ id: 'santa', src: 'art', openingBounds: { x: .3, y: .2, width: .3, height: .2 } }],
    },
    images: new Map([['hat', { width: 100, height: 100 }], ['beard', { width: 100, height: 200 }], ['art', art]]),
  } as unknown as LoadedAssets;
  renderPhoto(out, { assets, camera, mask, landmarks: [Array.from({ length: 478 }, () => ({ x: .5, y: .5 }))], selections: { background: 'blur', prop: 'hat', cutout: 'santa' } });
  const crop = cutoutCameraRect(100, 100, 70, 100, { x: .3, y: .2, width: .3, height: .2 });
  expect(context.drawImage).toHaveBeenCalledWith(camera, crop.x, crop.y, crop.width, crop.height);
  expect(context.drawImage).toHaveBeenCalledWith(mask, crop.x, crop.y, crop.width, crop.height);
  expect(context.translate).toHaveBeenCalledWith(crop.x + crop.width / 2, crop.y + crop.height / 2);
  expect(context.drawImage).toHaveBeenCalledWith(camera, 0, 0, 32, 32);
  expect(context.drawImage).toHaveBeenCalledWith(expect.objectContaining({ width: 32, height: 32 }), crop.x, crop.y, crop.width, crop.height);
  expect(context.drawImage.mock.calls.at(-1)).toEqual([art, 0, 0, 70, 100]);
  vi.unstubAllGlobals();
});


it('keeps no-cutout camera placement unchanged', () => {
  const context = { clearRect: vi.fn(), drawImage: vi.fn() };
  const makeCanvas = () => ({ width: 160, height: 120, getContext: () => context });
  vi.stubGlobal('document', { createElement: makeCanvas });
  const camera = makeCanvas() as unknown as HTMLCanvasElement;
  const out = makeCanvas() as unknown as HTMLCanvasElement;
  const assets = { manifest: { backgrounds: [{ id: 'none', type: 'none' }], props: [{ id: 'none', layers: [] }], cutouts: [{ id: 'none', src: null }] }, images: new Map() } as unknown as LoadedAssets;
  renderPhoto(out, { camera, mask: camera, assets, landmarks: [], selections: { background: 'none', prop: 'none', cutout: 'none' } });
  expect(context.drawImage).toHaveBeenCalledWith(camera, 0, 0, 160, 120);
  vi.unstubAllGlobals();
});

for (const background of ['none', 'blur', 'image'] as const) {
  it(`three-person ${background}: camera/mask/props stay in their own clipped source third`, () => {
    // Arrange: separate contexts expose source rectangles and prop clipping.
    const contexts: Array<ReturnType<typeof makeContext>> = [];
    function makeContext() {
      return { clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(),
        translate: vi.fn(), rotate: vi.fn(), beginPath: vi.fn(), rect: vi.fn(), clip: vi.fn(), globalCompositeOperation: 'source-over' };
    }
    const makeCanvas = () => { const c = makeContext(); contexts.push(c); return { width: 900, height: 1200, getContext: () => c }; };
    vi.stubGlobal('document', { createElement: makeCanvas });
    const out = makeCanvas() as unknown as HTMLCanvasElement;
    const ctx = contexts[0];
    const camera = makeCanvas() as unknown as HTMLCanvasElement;
    const mask = makeCanvas() as unknown as HTMLCanvasElement;
    const openings = [.1, .4, .7].map(x => ({ x, y: .35, width: .15, height: .14 }));
    const art = { width: 1131, height: 1600 }, hat = { width: 100, height: 100 };
    const assets = { manifest: { backgrounds: [{ id: background, type: background, src: 'bg' }],
      props: [{ id: 'hat', layers: [{ src: 'hat', anchor: 'forehead', widthScale: 1, offsetY: 0, attachment: { x: .59, y: .74 } }, { src: 'beard', anchor: 'upperLip', widthScale: 1, offsetY: 0, attachment: { x: .5, y: .17 } }] }],
      cutouts: [{ id: 'three-elves', src: 'art', openingBounds: { x: .1, y: .35, width: .75, height: .14 }, openings }] },
      images: new Map([['art', art], ['hat', hat], ['beard', { width: 100, height: 200 }], ['bg', art]]) } as unknown as LoadedAssets;
    const landmarks = [.15, .5, .85].map(x => Array.from({ length: 478 }, () => ({ x, y: .5 })));
    // Act: all three people have a prop, under every background type.
    renderPhoto(out, { camera, mask, assets, landmarks, selections: { background, prop: 'hat', cutout: 'three-elves' } });
    // Assert: no whole-camera sampling or duplicate props; clips surround every prop.
    const cameraCalls = contexts.flatMap(c => c.drawImage.mock.calls).filter(call => call[0] === camera);
    expect(cameraCalls.length).toBe(background === 'blur' ? 6 : 3);
    for (const call of cameraCalls) {
      expect([0, 300, 600]).toContain(call[1]);
      expect(call.slice(2, 5)).toEqual([0, 300, 1200]);
    }
    if (background !== 'none') {
      const maskCalls = contexts.flatMap(c => c.drawImage.mock.calls).filter(call => call[0] === mask);
      expect(maskCalls.map(call => call.slice(1, 5))).toEqual([[0, 0, 300, 1200], [300, 0, 300, 1200], [600, 0, 300, 1200]]);
      const personCalls = contexts.flatMap(c => c.drawImage.mock.calls).filter(call => call[0] === camera && call[5] !== 0);
      expect(maskCalls.map(call => call.slice(5))).toEqual(personCalls.map(call => call.slice(5)));
    }
    expect(ctx.clip).toHaveBeenCalledTimes(3);
    expect(ctx.translate).toHaveBeenCalledTimes(6);
    expect(ctx.drawImage.mock.calls.filter(call => call[0] === hat)).toHaveLength(3);
    const rects = threePersonCameraRects(900, 1200, 900, 1200, openings);
    for (const [i, rect] of rects.entries()) {
      const mirroredX = [ .15, .5, .85 ][i];
      expect(ctx.translate.mock.calls[i * 2][0]).toBeCloseTo(rect.x + (mirroredX * 3 - i) * rect.width, 10);
      expect(ctx.translate.mock.calls[i * 2][1]).toBeCloseTo(rect.y + rect.height / 2, 10);
      expect(ctx.rect).toHaveBeenCalledWith(openings[i].x * 900 - 12, .35 * 1200 - 12, .15 * 900 + 24, .14 * 1200 + 24);
    }
    expect(ctx.drawImage.mock.calls.at(-1)).toEqual([art, 0, 0, 900, 1200]);
    vi.unstubAllGlobals();
  });
}

it('draws both independently attached layers for four faces with native aspect and mirrored tilt', () => {
  // Arrange: two different image aspects and asymmetric attachment points.
  const context = { clearRect: vi.fn(), drawImage: vi.fn(), save: vi.fn(), restore: vi.fn(), translate: vi.fn(), rotate: vi.fn() };
  const makeCanvas = () => ({ width: 1000, height: 500, getContext: () => context });
  vi.stubGlobal('document', { createElement: makeCanvas });
  const camera = makeCanvas() as unknown as HTMLCanvasElement;
  const hat = { width: 200, height: 100 }, beard = { width: 100, height: 200 };
  const assets = { manifest: { backgrounds: [{ id: 'none', type: 'none' }], cutouts: [{ id: 'none', src: null }],
    props: [{ id: 'santa', layers: [
      { src: 'hat', anchor: 'forehead', widthScale: 1.5, offsetY: 0, attachment: { x: .59, y: .74 } },
      { src: 'beard', anchor: 'upperLip', widthScale: 1.15, offsetY: 0, attachment: { x: .5, y: .17 } },
    ] }] }, images: new Map([['hat', hat], ['beard', beard]]) } as unknown as LoadedAssets;
  const landmarks = [.2, .4, .6, .8].map(x => {
    const p = Array.from({ length: 478 }, () => ({ x, y: .5 }));
    p[10] = { x, y: .2 }; p[164] = { x, y: .55 }; p[152] = { x, y: .8 };
    p[234] = { x: x - .05, y: .5 }; p[454] = { x: x + .05, y: .5 };
    p[33] = { x: x - .03, y: .4 }; p[263] = { x: x + .03, y: .42 };
    return p;
  });
  // Act: use the same path as full-resolution capture.
  renderPhoto(camera, { camera, mask: camera, landmarks, assets, selections: { background: 'none', prop: 'santa', cutout: 'none' } });
  // Assert: every face gets both layers, rotated about their own attachment.
  expect(context.rotate).toHaveBeenCalledTimes(8);
  for (const call of context.rotate.mock.calls) expect(call[0]).toBeCloseTo(-Math.atan2(10, 60));
  for (const [image, width, height, ax, ay] of [[hat, 150, 75, .59, .74], [beard, 115, 230, .5, .17]] as const) {
    const calls = context.drawImage.mock.calls.filter(call => call[0] === image);
    expect(calls).toHaveLength(4);
    for (const call of calls) for (const [i, expected] of [-width * ax, -height * ay, width, height].entries()) expect(call[i + 1]).toBeCloseTo(expected);
  }
  expect(context.translate.mock.calls[0]).toEqual([800, 100]);
  expect(context.translate.mock.calls[1]).toEqual([800, 275]);
  vi.unstubAllGlobals();
});
