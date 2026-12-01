/**
 * Game metres -> latitude / longitude (WGS84).
 * Game coordinates: x east, z south, (0, 0) = Khulna origin, which is UTM 46N (central meridian 93 E) E 145087.805 / N 2529535.377
 * (the same origin make_bd_terrain.py wrote into bd_meta.json). So E = originE + x, N = originN - z; the inverse transverse Mercator below is the
 * Kruger series (error < 1 mm inside the zone). Game metres are UTM grid metres (scale 0.9996 on the ground: a 1 km game road is ~1000.4 m on the earth).
 */
const A = 6378137, F = 1 / 298.257223563, K0 = 0.9996, FALSE_E = 500000, LON0 = 93;
const N1 = F / (2 - F);
const N2 = N1 * N1, N3 = N2 * N1, N4 = N2 * N2;
const RECT = (A / (1 + N1)) * (1 + N2 / 4 + N4 / 64);
const BETA = [N1 / 2 - (2 * N2) / 3 + (37 * N3) / 96, N2 / 48 + N3 / 15, (17 * N3) / 480];
const DELTA = [2 * N1 - (2 * N2) / 3 - 2 * N3, (7 * N2) / 3 - (8 * N3) / 5, (56 * N3) / 15];

export const DEFAULT_ORIGIN_UTM46N: [number, number] = [145087.8053294822, 2529535.3772732154];
let origin: [number, number] = DEFAULT_ORIGIN_UTM46N;
/** Set from bd_meta.json when the map is loaded (keeps the readout in line with the rasters). */
export function setGeoOrigin(utm46n: [number, number] | undefined): void { origin = utm46n ?? DEFAULT_ORIGIN_UTM46N; }

export interface LatLon { lat: number; lon: number }

export function utm46ToLatLon(e: number, n: number, out: LatLon = { lat: 0, lon: 0 }): LatLon {
  const xi0 = n / (K0 * RECT), eta0 = (e - FALSE_E) / (K0 * RECT);
  let xi = xi0, eta = eta0;
  for (let j = 1; j <= 3; j++) {
    xi -= BETA[j - 1] * Math.sin(2 * j * xi0) * Math.cosh(2 * j * eta0);
    eta -= BETA[j - 1] * Math.cos(2 * j * xi0) * Math.sinh(2 * j * eta0);
  }
  const chi = Math.asin(Math.sin(xi) / Math.cosh(eta));
  let lat = chi;
  for (let j = 1; j <= 3; j++) lat += DELTA[j - 1] * Math.sin(2 * j * chi);
  out.lat = (lat * 180) / Math.PI;
  out.lon = LON0 + (Math.atan2(Math.sinh(eta), Math.cos(xi)) * 180) / Math.PI;
  return out;
}

export function gameToLatLon(x: number, z: number, out: LatLon = { lat: 0, lon: 0 }): LatLon {
  return utm46ToLatLon(origin[0] + x, origin[1] - z, out);
}

/** 22.8361° N, 89.5425° E */
export function formatLatLon(p: LatLon): string {
  return `${Math.abs(p.lat).toFixed(4)}° ${p.lat >= 0 ? 'N' : 'S'}, ${Math.abs(p.lon).toFixed(4)}° ${p.lon >= 0 ? 'E' : 'W'}`;
}
