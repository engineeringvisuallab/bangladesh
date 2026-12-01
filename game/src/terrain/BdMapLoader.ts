import { BdMap, type BdMeta } from './BdMap';

async function pixels(url: string): Promise<Uint8ClampedArray> {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Cannot load ${url} (${res.status})`);
  const bmp = await createImageBitmap(await res.blob(), { premultiplyAlpha: 'none', colorSpaceConversion: 'none' });
  const cv = document.createElement('canvas');
  cv.width = bmp.width; cv.height = bmp.height;
  const g = cv.getContext('2d', { willReadFrequently: true });
  if (!g) throw new Error('2D canvas not available');
  g.drawImage(bmp, 0, 0);
  const data = g.getImageData(0, 0, bmp.width, bmp.height).data;
  bmp.close();
  return data;
}

/** Browser: loads public/data/bd_meta.json + bd_a.png + bd_b.png. */
export async function loadBdMap(): Promise<BdMap> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const dir = `${base}data/`;
  const meta = (await (await fetch(`${dir}bd_meta.json`)).json()) as BdMeta;
  const [a, b] = await Promise.all([pixels(`${dir}bd_a.png`), pixels(`${dir}bd_b.png`)]);
  return new BdMap(meta, a, b);
}
