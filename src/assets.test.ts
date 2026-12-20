import { describe, expect, it, vi } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import { assetPaths, loadAssets, parseAssetManifest } from './assets';
const source = () => JSON.parse(readFileSync('public/assets.json', 'utf8'));
describe('asset manifest', () => {
  it('ships every declared image and optional thumbnail', () => {
    const manifest = parseAssetManifest(source());
    expect(Object.keys(manifest).sort()).toEqual(['backgrounds', 'cutouts', 'props']);
    for (const path of assetPaths(manifest)) expect(existsSync(`public${path}`), path).toBe(true);
    expect(manifest.backgrounds.map(background => background.type)).toEqual(['none', 'image', 'image', 'image', 'image']);
    expect(manifest.backgrounds.map(background => background.id)).not.toContain('blur');
    expect(manifest.props.map(p => p.id)).toEqual(['none', 'santa', 'santa-hat', 'reindeer']);
    expect(manifest.props.map(p => p.layers.length)).toEqual([0, 2, 1, 2]);
    expect(manifest.cutouts.filter(item => item.category === 'single')).toHaveLength(6);
    expect(manifest.cutouts.filter(item => item.category === 'group')).toHaveLength(9);
    for (const cutout of manifest.cutouts.filter(item => item.src)) {
      const png = readFileSync(`public${cutout.src}`);
      expect(png.readUInt32BE(20)).toBe(1600);
      expect(png.readUInt32BE(16) / 1600).toBeCloseTo(3508 / 4961, 3);
      expect(png[25]).toBe(6);
      expect(cutout.thumb).toBeTruthy();
      expect(cutout.name).toBeTruthy();
    }
  });
  it('reuses the Santa hat layer and artwork for the standalone Santa hat', () => {
    // Arrange: read the shipped costume catalog.
    const manifest = parseAssetManifest(source());
    // Act: compare the standalone hat with the full Santa costume.
    const santa = manifest.props.find(p => p.id === 'santa')!;
    const hat = manifest.props.find(p => p.id === 'santa-hat')!;
    // Assert: identical tuning and artwork, without a beard or extra thumbnail asset.
    expect(hat.layers).toEqual([santa.layers[0]]);
    expect(hat.layers[0].widthScale).toBeCloseTo(1.5 * 1.1);
    expect(hat.layers[0].offsetY).toBe(-.1);
    expect(hat.layers[0].attachment).toEqual({ x: .59, y: .74 });
    expect(santa.layers[1]).toEqual({ src: '/assets/props/santa-beard.png', anchor: 'upperLip', widthScale: 1.15, offsetY: 0, attachment: { x: .5, y: .17 } });
    expect(hat.thumb).toBe(santa.layers[0].src);
    expect(hat.name).toBe('Santa hat');
  });
  it.each(['anchor', 'widthScale', 'offsetY', 'src', 'duplicate'])('rejects invalid %s', field => {
    const m = source();
    if (field === 'anchor') m.props[1].layers[0].anchor = 'invalid';
    if (field === 'widthScale') m.props[1].layers[0].widthScale = Infinity;
    if (field === 'offsetY') m.props[1].layers[0].offsetY = NaN;
    if (field === 'src') m.props[1].layers[0].src = '/assets/../bad.png';
    if (field === 'duplicate') m.props.push(m.props[0]);
    expect(() => parseAssetManifest(m)).toThrow();
  });
  it('reports missing images instead of silently omitting them', async () => {
    vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => source() }));
    vi.stubGlobal('Image', class { onerror?: () => void; set src(_src: string) { this.onerror?.(); } });
    await expect(loadAssets()).rejects.toThrow('Missing asset');
    vi.unstubAllGlobals();
  });
});
it('ships correctly sized real PNG installation icons', () => {
  for (const [file, size] of [['icon-192.png', 192], ['icon-512.png', 512], ['apple-touch-icon.png', 180]] as const) {
    const png = readFileSync(`public/${file}`);
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(size);
    expect(png.readUInt32BE(20)).toBe(size);
    expect(png[25]).toBe(6); // RGBA, not an SVG renamed to PNG.
  }
});

it.each(['name', 'category'])('rejects invalid cutout %s', field => {
  const manifest = source(); manifest.cutouts[1][field] = '';
  expect(() => parseAssetManifest(manifest)).toThrow();
});

it.each([undefined, null, {}, { x: 0, y: 0, width: NaN, height: .2 }, { x: .9, y: 0, width: .2, height: .2 }, { x: 0, y: -.1, width: .2, height: .2 }])('rejects missing or invalid cutout openingBounds %s', bounds => {
  const manifest = source(); manifest.cutouts[1].openingBounds = bounds;
  expect(() => parseAssetManifest(manifest)).toThrow();
});

it.each([{ openings: [] }, { openings: [{ x: 0, y: 0, width: 1, height: 1 }] }, { openings: [{}, {}, {}] }])('rejects invalid per-person openings $openings', ({ openings }) => {
  const manifest = source(); manifest.cutouts.find((c: { id: string }) => c.id === 'three-elves').openings = openings;
  expect(() => parseAssetManifest(manifest)).toThrow();
});
it('rejects strip metadata on single/two-person artwork', () => {
  const manifest = source(); manifest.cutouts[1].openings = manifest.cutouts.find((c: { id: string }) => c.id === 'three-elves').openings;
  expect(() => parseAssetManifest(manifest)).toThrow();
});

it('loads every costume layer and thumbnail, including offline asset paths', async () => {
  // Arrange: make image loading observable without a browser.
  const loaded: string[] = [];
  vi.stubGlobal('fetch', async () => ({ ok: true, json: async () => source() }));
  vi.stubGlobal('Image', class { onload?: () => void; set src(src: string) { loaded.push(src); this.onload?.(); } });
  try {
    // Act: load the actual catalog.
    const assets = await loadAssets();
    // Assert: every layer and thumbnail is fetched once, not just the first layer.
    for (const prop of assets.manifest.props) {
      for (const layer of prop.layers) expect(assets.images.has(layer.src)).toBe(true);
      if (prop.thumb) expect(assets.images.has(prop.thumb)).toBe(true);
    }
    expect(loaded).toEqual(assetPaths(assets.manifest));
    expect(new Set(loaded).size).toBe(loaded.length);
  } finally { vi.unstubAllGlobals(); }
});

it.each([undefined, null, {}, { x: -.1, y: .5 }, { x: .5, y: 1.1 }, { x: NaN, y: .5 }])('rejects invalid costume attachment %s', attachment => {
  const manifest = source(); manifest.props[1].layers[0].attachment = attachment;
  expect(() => parseAssetManifest(manifest)).toThrow();
});
it('rejects legacy or empty non-None costumes and decorated None', () => {
  for (const layers of [undefined, []]) {
    const manifest = source(); manifest.props[1].layers = layers;
    expect(() => parseAssetManifest(manifest)).toThrow();
  }
  const manifest = source(); manifest.props[0].layers = manifest.props[1].layers;
  expect(() => parseAssetManifest(manifest)).toThrow();
});
