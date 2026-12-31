export interface LatLon {
  lat: number;
  lon: number;
}

export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

const EARTH_RADIUS = 6378137;
const RAD = Math.PI / 180;

/** Width of the Web Mercator world in metres. */
export const WORLD = 2 * Math.PI * EARTH_RADIUS;

export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** Eases 0..1 with a soft start and end; values outside are clamped. */
export function smooth(v: number): number {
  const c = clamp(v, 0, 1);
  return c * c * (3 - 2 * c);
}

export const mercatorX = (lon: number) => lon * RAD * EARTH_RADIUS;
export const mercatorY = (lat: number) =>
  Math.log(Math.tan(Math.PI / 4 + (clamp(lat, -85, 85) * RAD) / 2)) * EARTH_RADIUS;

export const latitudeAt = (y: number) => (2 * Math.atan(Math.exp(y / EARTH_RADIUS)) - Math.PI / 2) / RAD;

/** Longitude of a mercator x, also when x has been unwrapped past the date line. */
export const longitudeAt = (x: number) => ((((x / WORLD + 0.5) % 1) + 1) % 1) * 360 - 180;

/** Mercator metres per real metre at this latitude. */
export const mercatorStretch = (lat: number) => 1 / Math.cos(lat * RAD);

export function distanceKm(a: LatLon, b: LatLon): number {
  const dLat = Math.sin(((b.lat - a.lat) * RAD) / 2);
  const dLon = Math.sin(((b.lon - a.lon) * RAD) / 2);
  const h = dLat * dLat + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * dLon * dLon;
  return 12742 * Math.asin(Math.min(1, Math.sqrt(h)));
}

export const emptyBox = (): Box => ({ x0: Infinity, y0: Infinity, x1: -Infinity, y1: -Infinity });

export function growBox(box: Box, x: number, y: number): void {
  box.x0 = Math.min(box.x0, x);
  box.x1 = Math.max(box.x1, x);
  box.y0 = Math.min(box.y0, y);
  box.y1 = Math.max(box.y1, y);
}
