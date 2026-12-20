import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseAssetManifest } from '../assets';
import { placeProp, type Point } from './props';

describe('prop placement', () => {
  const points: Point[] = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.5 }));
  points[10] = { x: 0.5, y: 0.2 };
  points[33] = { x: 0.35, y: 0.4 };
  points[263] = { x: 0.65, y: 0.4 };
  points[234] = { x: 0.25, y: 0.4 };
  points[454] = { x: 0.75, y: 0.4 };

  it('scales and anchors a prop in mirrored camera coordinates', () => {
    const result = placeProp(points, 'forehead', 1.4, -0.5, true, 1000, 500);
    expect(result?.center.x).toBe(500);
    expect(result?.center.y).toBeLessThan(100);
    expect(result?.width).toBeCloseTo(700);
    expect(result?.rotation).toBeCloseTo(0);
  });

  it('returns null when required landmarks are missing', () => {
    expect(placeProp([], 'eyes', 1, 0, false, 100, 100)).toBeNull();
  });
});

it('uses eye or face reference widths and reflects tilt exactly once', () => {
  const p = Array.from({ length: 478 }, () => ({ x: .5, y: .5 }));
  p[33] = { x: .2, y: .3 }; p[263] = { x: .8, y: .5 };
  p[234] = { x: .1, y: .4 }; p[454] = { x: .9, y: .4 };
  p[61] = { x: .4, y: .6 }; p[291] = { x: .6, y: .6 };
  p[168] = { x: .4, y: .4 }; p[10] = { x: .5, y: .1 }; p[152] = { x: .5, y: .9 };
  const eyes = placeProp(p, 'eyes', 1, 0, false, 100, 100)!;
  const mirrored = placeProp(p, 'eyes', 1, 0, true, 100, 100)!;
  expect(eyes.width).toBeCloseTo(Math.hypot(60, 20));
  expect(mirrored.center.x).toBe(60);
  expect(mirrored.rotation).toBeCloseTo(-eyes.rotation);
  expect(placeProp(p, 'upperLip', 1, 0, true, 100, 100)!.width).toBeCloseTo(80);
  expect(placeProp(p, 'chin', 1, 0, true, 100, 100)!.width).toBeCloseTo(80);
});

it.each([false, true])('raises reindeer antlers in rotated face coordinates without moving the nose (mirrored=%s)', mirrored => {
  // Arrange: a tilted face on a non-square camera and the shipped reindeer tuning.
  const p = Array.from({ length: 478 }, () => ({ x: .5, y: .5 }));
  p[10] = { x: .45, y: .2 }; p[152] = { x: .55, y: .9 };
  p[33] = { x: .3, y: .35 }; p[263] = { x: .7, y: .55 };
  p[234] = { x: .2, y: .4 }; p[454] = { x: .8, y: .5 };
  p[1] = { x: .52, y: .6 };
  const manifest = parseAssetManifest(JSON.parse(readFileSync('public/assets.json', 'utf8')));
  const [antlers, nose] = manifest.props.find(prop => prop.id === 'reindeer')!.layers;
  const width = 1000, height = 500;
  // Act: compare the tuned antlers with their original zero-offset placement.
  const before = placeProp(p, antlers.anchor, antlers.widthScale, 0, mirrored, width, height)!;
  const after = placeProp(p, antlers.anchor, antlers.widthScale, antlers.offsetY, mirrored, width, height)!;
  const nosePlacement = placeProp(p, nose.anchor, nose.widthScale, nose.offsetY, mirrored, width, height)!;
  const dx = after.center.x - before.center.x, dy = after.center.y - before.center.y;
  const faceHeight = Math.hypot((p[152].x - p[10].x) * width, (p[152].y - p[10].y) * height);
  // Assert: only local vertical placement changes; nose tuning and attachment stay intact.
  expect(antlers.offsetY).toBe(-.25);
  expect(dx * Math.cos(after.rotation) + dy * Math.sin(after.rotation)).toBeCloseTo(0);
  expect(-dx * Math.sin(after.rotation) + dy * Math.cos(after.rotation)).toBeCloseTo(-.25 * faceHeight);
  expect(after.center.y).toBeLessThan(before.center.y);
  expect(after.width).toBe(before.width);
  expect(after.rotation).toBe(before.rotation);
  expect(nose).toEqual({ src: '/assets/props/reindeer-red-nose.png', anchor: 'nose', widthScale: .55, offsetY: 0, attachment: { x: .44, y: .51 } });
  expect(nosePlacement.center.x).toBeCloseTo((mirrored ? 1 - p[1].x : p[1].x) * width);
  expect(nosePlacement.center.y).toBeCloseTo(p[1].y * height);
});

it('attaches the nose to landmark 1 using face width, independent of mouth movement', () => {
  // Arrange: different mouth and nose locations on a non-square camera.
  const p = Array.from({ length: 478 }, () => ({ x: .5, y: .5 }));
  p[1] = { x: .3, y: .6 }; p[164] = { x: .35, y: .65 };
  p[234] = { x: .2, y: .5 }; p[454] = { x: .4, y: .5 };
  // Act: use the same face-stable width for nose and beard.
  const nose = placeProp(p, 'nose', .55, 0, true, 1000, 500)!;
  const beard = placeProp(p, 'upperLip', 1.15, 0, false, 1000, 500)!;
  // Assert: attachments follow their own landmark, not chin or mouth width.
  expect(nose.center).toEqual({ x: 700, y: 300 });
  expect(nose.width).toBeCloseTo(110);
  expect(beard.center).toEqual({ x: 350, y: 325 });
  expect(beard.width).toBeCloseTo(230);
});

it.each([
  ['santa', 0, false], ['santa', 0, true],
  ['santa-hat', 0, false], ['santa-hat', 0, true],
  ['reindeer', -.15, false], ['reindeer', -.15, true],
] as const)('raises %s headwear another 10%% of face height from baseline %s (mirrored=%s)', (id, baselineOffset, mirrored) => {
  // Arrange: shipped tuning and a tilted face in non-square camera coordinates.
  const manifest = parseAssetManifest(JSON.parse(readFileSync('public/assets.json', 'utf8')));
  const headwear = manifest.props.find(prop => prop.id === id)!.layers[0];
  const p: Point[] = Array.from({ length: 478 }, () => ({ x: .5, y: .5 }));
  p[10] = { x: .45, y: .2 }; p[152] = { x: .55, y: .9 };
  p[33] = { x: .3, y: .35 }; p[263] = { x: .7, y: .55 };
  p[234] = { x: .2, y: .4 }; p[454] = { x: .8, y: .5 };
  const width = 1000, height = 500;
  // Act: compare against the pre-change offsets, not a new zero-offset baseline.
  const before = placeProp(p, headwear.anchor, headwear.widthScale, baselineOffset, mirrored, width, height)!;
  const after = placeProp(p, headwear.anchor, headwear.widthScale, headwear.offsetY, mirrored, width, height)!;
  const dx = after.center.x - before.center.x, dy = after.center.y - before.center.y;
  const faceHeight = Math.hypot((p[152].x - p[10].x) * width, (p[152].y - p[10].y) * height);
  // Assert: exactly 10% upward in face-local space; no lateral, scale or tilt changes.
  expect(headwear.offsetY).toBeCloseTo(baselineOffset - .1);
  expect(dx * Math.cos(after.rotation) + dy * Math.sin(after.rotation)).toBeCloseTo(0);
  expect(-dx * Math.sin(after.rotation) + dy * Math.cos(after.rotation)).toBeCloseTo(-.1 * faceHeight);
  expect(after.center.y).toBeLessThan(before.center.y);
  expect(after.width).toBe(before.width);
  expect(after.rotation).toBe(before.rotation);
});
