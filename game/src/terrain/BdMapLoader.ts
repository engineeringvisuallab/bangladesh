import { BdMap, type BdMeta } from './BdMap';
import { BdDem, decodeDem } from './BdDem';
import { Config } from '../core/Config';
import type { RailFile } from '../rail/RailLines';
import type { BusStopFile } from '../roads/BusStops';
import { BdRegions, type RegionFile } from './BdRegions';
import type { RoadLineFile, RoadTileIndex, RoadTileSource } from '../roads/RoadLines';
import { BdPlaces, type PlaceFile } from './BdPlaces';
import type { BorderFile } from '../world/BorderWall';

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
  const map = new BdMap(meta, a, b);
  if (meta.dem && Config.terrain.dem.enabled) {
    try { map.dem = await loadBdDem(dir, meta); } catch (e) { console.warn('Real elevation (bd_dem.bin) not loaded, the approximate terrain is used:', e); }
  }
  return map;
}

/** Browser: loads the real elevation raster (8 MB, zlib; needs DecompressionStream: Chrome 80+, Firefox 113+, Safari 16.4+). */
async function loadBdDem(dir: string, meta: BdMeta): Promise<BdDem> {
  const info = meta.dem!;
  const res = await fetch(`${dir}${info.file}`);
  if (!res.ok || !res.body) throw new Error(`Cannot load ${info.file} (${res.status})`);
  const bytes = new Uint8Array(await new Response(res.body.pipeThrough(new DecompressionStream('deflate'))).arrayBuffer());
  return new BdDem(info, decodeDem(bytes, info.cols, info.rows), meta.x0, meta.z0);
}

/** Browser: loads bd_regions.json (divisions) and bd_districts.json. A missing file is not an error (the name just is not shown). */
export async function loadBdRegions(): Promise<{ divisions: BdRegions | null; districts: BdRegions | null }> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const get = async (name: string): Promise<BdRegions | null> => {
    try { const r = await fetch(`${base}data/${name}`); return r.ok ? new BdRegions((await r.json()) as RegionFile) : null; } catch { return null; }
  };
  const [divisions, districts] = await Promise.all([get('bd_regions.json'), get('bd_districts.json')]);
  return { divisions, districts };
}

/** Browser: loads bd_thanas.json and bd_unions.json (1 MB + 3 MB). Called AFTER the game has started, never awaited by the boot; a missing file is not an error. */
export async function loadBdFinerRegions(): Promise<{ thanas: BdRegions | null; unions: BdRegions | null }> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  const get = async (name: string): Promise<BdRegions | null> => {
    try { const r = await fetch(`${base}data/${name}`); return r.ok ? new BdRegions((await r.json()) as RegionFile) : null; } catch { return null; }
  };
  const [thanas, unions] = await Promise.all([get('bd_thanas.json'), get('bd_unions.json')]);
  return { thanas, unions };
}

/** Browser: loads bd_roads.json (road centre lines, 0.1 MB). A missing file is not an error (no road lines). */
export async function loadBdRoadLines(): Promise<RoadLineFile | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_roads.json`); return r.ok ? ((await r.json()) as RoadLineFile) : null; } catch { return null; }
}

/** Browser: loads bd_places.json (the 0-key travel box: division > district > thana > union centres, 0.2 MB). Called AFTER the game has started; a missing file is not an error. */
export async function loadBdPlaces(): Promise<BdPlaces | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_places.json`); return r.ok ? new BdPlaces((await r.json()) as PlaceFile) : null; } catch { return null; }
}

/** Browser: road TILES (public/data/roads/index.json + r_<ix>_<iz>.json, made by make_bd_road_tiles.py). Only the index is loaded here (small); a tile is fetched when the player comes near it. Null = no tiles (the whole bd_roads.json is used instead). */
export async function loadBdRoadTiles(): Promise<RoadTileSource | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const r = await fetch(`${base}data/roads/index.json`);
    if (!r.ok) return null;
    const index = (await r.json()) as RoadTileIndex;
    if (!index || !Array.isArray(index.tiles)) return null;
    return {
      index,
      load: async (key: string) => {
        const t = await fetch(`${base}data/roads/r_${key}.json`);
        return t.ok ? ((await t.json()) as RoadLineFile) : null;
      },
    };
  } catch { return null; }
}

/** Browser: loads bd_border.json (the international boundary lines for the border wall, 0.3 MB). A missing file is not an error (no wall). */
export async function loadBdBorder(): Promise<BorderFile | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_border.json`); return r.ok ? ((await r.json()) as BorderFile) : null; } catch { return null; }
}

/** Browser: loads bd_railways.json (rail lines with gauge + stations, 0.3 MB). A missing file is not an error (no railways). */
export async function loadBdRailways(): Promise<RailFile | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_railways.json`); return r.ok ? ((await r.json()) as RailFile) : null; } catch { return null; }
}

/** Browser: loads bd_busstops.json (bus stops, 0.1 MB). A missing file is not an error (no bus stops). */
export async function loadBdBusStops(): Promise<BusStopFile | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_busstops.json`); return r.ok ? ((await r.json()) as BusStopFile) : null; } catch { return null; }
}

/** Browser: loads bd_places.json (the 0-key travel box: division > district > thana > union centres, 0.2 MB). Called AFTER the game has started; a missing file is not an error. */
export async function loadBdPlaces(): Promise<BdPlaces | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_places.json`); return r.ok ? new BdPlaces((await r.json()) as PlaceFile) : null; } catch { return null; }
}

/** Browser: road TILES (public/data/roads/index.json + r_<ix>_<iz>.json, made by make_bd_road_tiles.py). Only the index is loaded here (small); a tile is fetched when the player comes near it. Null = no tiles (the whole bd_roads.json is used instead). */
export async function loadBdRoadTiles(): Promise<RoadTileSource | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try {
    const r = await fetch(`${base}data/roads/index.json`);
    if (!r.ok) return null;
    const index = (await r.json()) as RoadTileIndex;
    if (!index || !Array.isArray(index.tiles)) return null;
    return {
      index,
      load: async (key: string) => {
        const t = await fetch(`${base}data/roads/r_${key}.json`);
        return t.ok ? ((await t.json()) as RoadLineFile) : null;
      },
    };
  } catch { return null; }
}

/** Browser: loads bd_border.json (the international boundary lines for the border wall, 0.3 MB). A missing file is not an error (no wall). */
export async function loadBdBorder(): Promise<BorderFile | null> {
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } }).env?.BASE_URL ?? '/';
  try { const r = await fetch(`${base}data/bd_border.json`); return r.ok ? ((await r.json()) as BorderFile) : null; } catch { return null; }
}
