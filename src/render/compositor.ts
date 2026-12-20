import { placeProp, type Point } from './props';
import type { AssetProp, AssetCutout, LoadedAssets, OpeningBounds } from '../assets';

export interface RenderSelections { background: string; prop: string; cutout: string }
export interface RenderInput {
  /** Camera and alpha mask are already mirrored; landmarks remain model coordinates. */
  camera: HTMLCanvasElement;
  mask: HTMLCanvasElement;
  landmarks: Point[][];
  selections: RenderSelections;
  assets: LoadedAssets;
}
const buffers = new WeakMap<HTMLCanvasElement, HTMLCanvasElement[]>();
function buffer(target: HTMLCanvasElement, index: number, w: number, h: number) {
  let list = buffers.get(target);
  if (!list) { list = []; buffers.set(target, list); }
  const canvas = list[index] ?? (list[index] = document.createElement('canvas'));
  if (canvas.width !== w) canvas.width = w;
  if (canvas.height !== h) canvas.height = h;
  return canvas;
}
export function coverRect(sourceWidth: number, sourceHeight: number, w: number, h: number) {
  const scale = Math.max(w / sourceWidth, h / sourceHeight);
  return { x: (w - sourceWidth * scale) / 2, y: (h - sourceHeight * scale) / 2, width: sourceWidth * scale, height: sourceHeight * scale };
}
/** Fixed, proportional camera placement; the alpha union includes antialiased edges.
 * Start inside full art width / 55% height, then grow only to cover holes + 1% H per side.
 */
export function cutoutCameraRect(sourceWidth: number, sourceHeight: number, w: number, h: number, bounds: OpeningBounds) {
  const scale = Math.max(
    Math.min(w / sourceWidth, .55 * h / sourceHeight),
    (bounds.width * w + .02 * h) / sourceWidth,
    (bounds.height * h + .02 * h) / sourceHeight,
  );
  const width = sourceWidth * scale, height = sourceHeight * scale;
  return { x: (bounds.x + bounds.width / 2) * w - width / 2,
    y: (bounds.y + bounds.height / 2) * h - height / 2, width, height };
}
/** Each fixed mirrored camera third covers one opening without stretching. */
export function threePersonCameraRects(sourceWidth: number, sourceHeight: number, w: number, h: number, openings: OpeningBounds[]) {
  return openings.map((bounds, index) => {
    const scale = Math.max((bounds.width * w + .02 * h) / (sourceWidth / 3), (bounds.height * h + .02 * h) / sourceHeight);
    const width = sourceWidth / 3 * scale, height = sourceHeight * scale;
    return { x: (bounds.x + bounds.width / 2) * w - width / 2,
      y: (bounds.y + bounds.height / 2) * h - height / 2, width, height, index };
  });
}
function renderThreePersonPhoto(out: HTMLCanvasElement, input: RenderInput, cutout: AssetCutout) {
  const { camera, mask, assets, selections } = input;
  const w = out.width, h = out.height, ctx = out.getContext('2d')!;
  const bg = assets.manifest.backgrounds.find(x => x.id === selections.background)!;
  const prop = assets.manifest.props.find(x => x.id === selections.prop)!;
  ctx.clearRect(0, 0, w, h);
  if (bg.type === 'image') cover(assets.images.get(bg.src)!, ctx, w, h);
  for (const rect of threePersonCameraRects(camera.width, camera.height, w, h, cutout.openings!)) {
    const { x, y, width, height, index } = rect;
    const drawStrip = (context: CanvasRenderingContext2D, source: HTMLCanvasElement) =>
      context.drawImage(source, index * source.width / 3, 0, source.width / 3, source.height, x, y, width, height);
    // Clip to the padded opening, not the whole destination strip: adjacent people
    // and props must never bleed through another character's opening.
    const opening = cutout.openings![index];
    ctx.save(); ctx.beginPath();
    ctx.rect(opening.x * w - .01 * h, opening.y * h - .01 * h, opening.width * w + .02 * h, opening.height * h + .02 * h);
    ctx.clip();
    if (bg.type === 'none') drawStrip(ctx, camera);
    else {
      if (bg.type === 'blur') {
        const small = buffer(out, 1, 32, Math.max(1, Math.round(32 * camera.height / (camera.width / 3))));
        const sc = small.getContext('2d')!;
        sc.clearRect(0, 0, small.width, small.height);
        sc.drawImage(camera, index * camera.width / 3, 0, camera.width / 3, camera.height, 0, 0, small.width, small.height);
        ctx.drawImage(small, x, y, width, height);
      }
      const person = buffer(out, 2, w, h), p = person.getContext('2d')!;
      p.clearRect(0, 0, w, h);
      drawStrip(p, camera);
      p.globalCompositeOperation = 'destination-in';
      drawStrip(p, mask);
      p.globalCompositeOperation = 'source-over';
      ctx.drawImage(person, 0, 0);
    }
    drawCostume(ctx, prop, input, width * 3, height, x - index * width, y, index);
    ctx.restore();
  }
  ctx.drawImage(assets.images.get(cutout.src!)!, 0, 0, w, h);
}
export function photoSize(width: number, height: number, cutout: boolean) {
  return cutout ? { width: Math.round(height * 3508 / 4961), height } : { width, height };
}
function cover(image: HTMLImageElement, ctx: CanvasRenderingContext2D, w: number, h: number) {
  const scale = Math.max(w / image.width, h / image.height);
  ctx.drawImage(image, (w - image.width * scale) / 2, (h - image.height * scale) / 2, image.width * scale, image.height * scale);
}
export function renderPhoto(out: HTMLCanvasElement, input: RenderInput): void {
  const { camera, mask, assets, selections } = input;
  const w = out.width, h = out.height, ctx = out.getContext('2d')!;
  const base = buffer(out, 0, w, h), b = base.getContext('2d')!;
  b.clearRect(0, 0, w, h);
  const bg = assets.manifest.backgrounds.find(x => x.id === selections.background)!;
  const cutout = assets.manifest.cutouts.find(x => x.id === selections.cutout)!;
  if (cutout.openings) { renderThreePersonPhoto(out, input, cutout); return; }
  const crop = cutout.src
    ? cutoutCameraRect(camera.width, camera.height, w, h, cutout.openingBounds!)
    : coverRect(camera.width, camera.height, w, h);
  const drawCamera = (context: CanvasRenderingContext2D) => context.drawImage(camera, crop.x, crop.y, crop.width, crop.height);
  if (bg.type === 'none') drawCamera(b);
  else {
    if (bg.type === 'image') cover(assets.images.get(bg.src)!, b, w, h);
    else {
      // Downsample blur works on Safari at either output size.
      const small = buffer(out, 1, 32, Math.max(1, Math.round(32 * (cutout.src ? camera.height / camera.width : h / w))));
      const smallCrop = cutout.src
        ? { x: 0, y: 0, width: small.width, height: small.height }
        : coverRect(camera.width, camera.height, small.width, small.height);
      const smallContext = small.getContext('2d')!;
      smallContext.clearRect(0, 0, small.width, small.height);
      smallContext.drawImage(camera, smallCrop.x, smallCrop.y, smallCrop.width, smallCrop.height);
      b.imageSmoothingEnabled = true;
      // Downsample the whole camera for cutouts: no transparent padding bleeds into holes.
      if (cutout.src) b.drawImage(small, crop.x, crop.y, crop.width, crop.height);
      else b.drawImage(small, 0, 0, w, h);
    }
    const person = buffer(out, 2, w, h), p = person.getContext('2d')!;
    p.clearRect(0, 0, w, h);
    drawCamera(p);
    p.globalCompositeOperation = 'destination-in';
    p.drawImage(mask, crop.x, crop.y, crop.width, crop.height);
    p.globalCompositeOperation = 'source-over';
    b.drawImage(person, 0, 0);
  }
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(base, 0, 0);
  const prop = assets.manifest.props.find(x => x.id === selections.prop)!;
  drawCostume(ctx, prop, input, crop.width, crop.height, crop.x, crop.y);
  if (cutout.src) ctx.drawImage(assets.images.get(cutout.src)!, 0, 0, w, h);
}

/** Both render paths attach each layer in the same rotated face coordinate system. */
function drawCostume(ctx: CanvasRenderingContext2D, prop: AssetProp, input: RenderInput,
  width: number, height: number, x: number, y: number, strip?: number) {
  for (const face of input.landmarks) {
    // Assign the whole costume by nose, never by a layer's shifted attachment.
    const nose = face[1];
    if (strip !== undefined && (!nose || Math.min(2, Math.floor((1 - nose.x) * 3)) !== strip)) continue;
    for (const layer of prop.layers) {
      const image = input.assets.images.get(layer.src)!;
      const placement = placeProp(face, layer.anchor, layer.widthScale, layer.offsetY, true, width, height);
      if (!placement) continue;
      const layerHeight = placement.width * image.height / image.width;
      ctx.save();
      ctx.translate(x + placement.center.x, y + placement.center.y);
      ctx.rotate(placement.rotation);
      ctx.drawImage(image, -placement.width * layer.attachment.x, -layerHeight * layer.attachment.y, placement.width, layerHeight);
      ctx.restore();
    }
  }
}
