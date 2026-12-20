import type { Anchor } from './render/props';
interface Item { id: string; name?: string; thumb?: string }
export type Background = Item & ({ type: 'none' | 'blur' } | { type: 'image'; src: string });
export interface PropLayer { src: string; anchor: Anchor; widthScale: number; offsetY: number; attachment: { x: number; y: number } }
export type AssetProp = Item & { layers: PropLayer[] };
export interface OpeningBounds { x: number; y: number; width: number; height: number }
export type AssetCutout = Item & { src: string | null; category?: 'single' | 'group'; openingBounds?: OpeningBounds; openings?: OpeningBounds[] };
export interface AssetManifest { backgrounds: Background[]; props: AssetProp[]; cutouts: AssetCutout[] }
export interface LoadedAssets { manifest: AssetManifest; images: Map<string, HTMLImageElement> }
const groups = ['backgrounds', 'props', 'cutouts'] as const;
function record(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Expected asset object');
  return value as Record<string, unknown>;
}
function path(value: unknown): boolean {
  return typeof value === 'string' && /^\/assets\/[a-zA-Z0-9/_-]+\.(png|jpe?g|webp)$/.test(value);
}
export function parseAssetManifest(value: unknown): AssetManifest {
  const manifest = record(value);
  for (const group of groups) {
    const items = manifest[group];
    if (!Array.isArray(items) || !items.length) throw new Error(`Missing ${group}`);
    const ids = new Set<string>();
    for (const value of items) {
      const item = record(value);
      if (typeof item.id !== 'string' || !/^[a-z0-9-]+$/.test(item.id) || ids.has(item.id)) throw new Error(`Invalid or duplicate ${group} id`);
      ids.add(item.id);
      if (item.thumb !== undefined && !path(item.thumb)) throw new Error('Invalid thumbnail');
      if (group === 'backgrounds') {
        if (!['none', 'blur', 'image'].includes(String(item.type)) || (item.type === 'image' && !path(item.src))) throw new Error('Invalid background');
      } else if (group === 'props') {
        if (!Array.isArray(item.layers) || (item.id === 'none' ? item.layers.length !== 0 : !item.layers.length || !path(item.thumb))) throw new Error('Invalid costume layers');
        for (const value of item.layers) {
          const layer = record(value);
          const attachment = record(layer.attachment);
          if (!['forehead', 'eyes', 'upperLip', 'chin', 'nose'].includes(String(layer.anchor)) ||
            typeof layer.widthScale !== 'number' || !Number.isFinite(layer.widthScale) || layer.widthScale <= 0 ||
            typeof layer.offsetY !== 'number' || !Number.isFinite(layer.offsetY) || !path(layer.src) ||
            !['x', 'y'].every(key => typeof attachment[key] === 'number' && Number.isFinite(attachment[key]) && Number(attachment[key]) >= 0 && Number(attachment[key]) <= 1)) throw new Error('Invalid prop layer or anchor');
        }
      } else if (group === 'cutouts') {
        if (item.src !== null && !path(item.src)) throw new Error('Invalid cutout');
        if (item.src !== null) {
          if (!item.openingBounds) throw new Error(`Missing cutout openingBounds: ${item.id}`);
          const bounds = record(item.openingBounds);
          if (!['x', 'y', 'width', 'height'].every(key => typeof bounds[key] === 'number' && Number.isFinite(bounds[key])) ||
            Number(bounds.x) < 0 || Number(bounds.y) < 0 || Number(bounds.width) <= 0 || Number(bounds.height) <= 0 ||
            Number(bounds.x) + Number(bounds.width) > 1 || Number(bounds.y) + Number(bounds.height) > 1) {
            throw new Error(`Invalid cutout openingBounds: ${item.id}`);
          }
        }
        if (item.openings !== undefined) {
          if (!['santa-reindeer-penguin', 'three-elves', 'santa-two-reindeer'].includes(String(item.id)) ||
            !Array.isArray(item.openings) || item.openings.length !== 3) throw new Error('Invalid three-person openings');
          let right = 0;
          for (const value of item.openings) {
            const b = record(value);
            if (!['x', 'y', 'width', 'height'].every(key => typeof b[key] === 'number' && Number.isFinite(b[key])) ||
              Number(b.x) < right || Number(b.y) < 0 || Number(b.width) <= 0 || Number(b.height) <= 0 ||
              Number(b.x) + Number(b.width) > 1 || Number(b.y) + Number(b.height) > 1) throw new Error('Invalid three-person opening bounds');
            right = Number(b.x) + Number(b.width);
          }
        }
        if (typeof item.name !== 'string' || !item.name.trim() || (item.src !== null && !['single', 'group'].includes(String(item.category)))) throw new Error('Invalid cutout name or category');
      }
    }
    if (!ids.has('none')) throw new Error(`Missing none option in ${group}`);
  }
  return manifest as unknown as AssetManifest;
}
export function assetPaths(manifest: AssetManifest): string[] {
  return [...new Set(groups.flatMap(group => manifest[group].flatMap(item => [
    ...('layers' in item ? item.layers.map(layer => layer.src) : []),
    ...('src' in item && item.src ? [item.src] : []), ...(item.thumb ? [item.thumb] : []),
  ])))];
}
export async function loadAssets(url = '/assets.json'): Promise<LoadedAssets> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Manifest load failed: ${response.status}`);
  const manifest = parseAssetManifest(await response.json());
  const images = new Map<string, HTMLImageElement>();
  await Promise.all(assetPaths(manifest).map(src => new Promise<void>((resolve, reject) => {
    const image = new Image();
    image.onload = () => { images.set(src, image); resolve(); };
    image.onerror = () => reject(new Error(`Missing asset: ${src}`));
    image.src = src;
  })));
  return { manifest, images };
}
