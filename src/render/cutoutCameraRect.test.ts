import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { expect, it } from 'vitest';
import { parseAssetManifest } from '../assets';
import { coverRect, cutoutCameraRect, threePersonCameraRects } from './compositor';
const manifest = parseAssetManifest(JSON.parse(readFileSync('public/assets.json', 'utf8')));
it('matches all 15 shipped PNG alpha unions, including partially transparent edges', () => {
  execFileSync('python3', ['scripts/cutout-bounds.py', '--check']);
}, 120_000);
for (const cutout of manifest.cutouts.filter(c => c.src)) {
  it(`${cutout.id}: shrinks 4:3 and 3:4 proportionally without uncovered openings at preview/export sizes`, () => {
    const b = cutout.openingBounds!;
    for (const [sw, sh] of [[1600, 1200], [1200, 1600]]) {
      let previous: ReturnType<typeof cutoutCameraRect> | undefined;
      for (const h of [720, 1600]) {
        const w = h * 3508 / 4961;
        const rect = cutoutCameraRect(sw, sh, w, h, b);
        expect(rect.width / rect.height).toBeCloseTo(sw / sh, 10);
        expect(rect.x).toBeLessThanOrEqual(b.x * w - .0099 * h);
        expect(rect.y).toBeLessThanOrEqual(b.y * h - .0099 * h);
        expect(rect.x + rect.width).toBeGreaterThanOrEqual((b.x + b.width) * w + .0099 * h);
        expect(rect.y + rect.height).toBeGreaterThanOrEqual((b.y + b.height) * h + .0099 * h);
        const ratio = rect.height / coverRect(sw, sh, w, h).height;
        expect(ratio).toBeLessThan(sw > sh ? .54 : .78);
        if (previous) for (const key of ['x', 'y', 'width', 'height'] as const) expect(rect[key] / h).toBeCloseTo(previous[key] / 720, 10);
        previous = rect;
      }
    }
  });
}

it('only the three verified three-person PNGs opt into independent strips', () => {
  expect(manifest.cutouts.filter(c => c.openings).map(c => c.id)).toEqual([
    'santa-reindeer-penguin', 'three-elves', 'santa-two-reindeer',
  ]);
});

for (const cutout of manifest.cutouts.filter(c => c.openings)) {
  it(`${cutout.id}: all three strips shrink faces, cover holes and match preview/export in both orientations`, () => {
    // Arrange: the previous whole-camera geometry is the baseline.
    for (const [sw, sh] of [[1600, 1200], [1200, 1600]]) {
      const baseline = cutoutCameraRect(sw, sh, 1600 * 3508 / 4961, 1600, cutout.openingBounds!);
      let previous: ReturnType<typeof threePersonCameraRects> | undefined;
      for (const h of [720, 1600]) {
        const w = h * 3508 / 4961;
        // Act: use the same normalized mapping at both render resolutions.
        const rects = threePersonCameraRects(sw, sh, w, h, cutout.openings!);
        for (const [i, rect] of rects.entries()) {
          const b = cutout.openings![i];
          // Assert: proportional strips, padded coverage, >=24% smaller faces.
          expect(rect.width / rect.height).toBeCloseTo(sw / 3 / sh, 10);
          expect(rect.height / h / (baseline.height / 1600)).toBeLessThan(.76);
          expect(rect.x).toBeLessThanOrEqual(b.x * w - .0099 * h);
          expect(rect.y).toBeLessThanOrEqual(b.y * h - .0099 * h);
          expect(rect.x + rect.width).toBeGreaterThanOrEqual((b.x + b.width) * w + .0099 * h);
          expect(rect.y + rect.height).toBeGreaterThanOrEqual((b.y + b.height) * h + .0099 * h);
          const expectedHeight = Math.max((b.width * w + .02 * h) * 3 / sw, (b.height * h + .02 * h) / sh) * sh;
          expect(rect.height).toBeCloseTo(expectedHeight, 10);
          if (previous) for (const key of ['x', 'y', 'width', 'height'] as const) expect(rect[key] / h).toBeCloseTo(previous[i][key] / 720, 10);
        }
        previous = rects;
      }
    }
  });
}

it('single/two-person cutout geometry retains the original 55%-height and union-coverage rule', () => {
  // Arrange: independent expected values from the original placement contract.
  for (const cutout of manifest.cutouts.filter(c => c.src && !c.openings)) {
    const b = cutout.openingBounds!;
    for (const [sw, sh] of [[1600, 1200], [1200, 1600]]) for (const h of [720, 1600]) {
      const w = h * 3508 / 4961;
      const scale = Math.max(Math.min(w / sw, .55 * h / sh), (b.width * w + .02 * h) / sw, (b.height * h + .02 * h) / sh);
      // Act: no per-opening placement for these designs.
      const actual = cutoutCameraRect(sw, sh, w, h, b);
      // Assert: every coordinate matches the unchanged original camera transform.
      expect(actual).toEqual({ x: (b.x + b.width / 2) * w - sw * scale / 2,
        y: (b.y + b.height / 2) * h - sh * scale / 2, width: sw * scale, height: sh * scale });
    }
  }
});
