import type { Format } from '../film/frame';
import { clamp, WORLD } from '../geo';

export interface TileRange {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Tiles of zoom level z that the picture covers. x is not wrapped, so it can pass the date line. */
export function visibleTiles({ width, height }: Format, z: number, cx: number, cy: number, scale: number): TileRange {
  const span = WORLD / 2 ** z;
  const last = 2 ** z - 1;
  const row = (y: number) => clamp(Math.floor((WORLD / 2 - y) / span), 0, last);
  return {
    x0: Math.floor((cx - (width / 2) * scale + WORLD / 2) / span),
    x1: Math.floor((cx + (width / 2) * scale + WORLD / 2) / span),
    y0: row(cy + (height / 2) * scale),
    y1: row(cy - (height / 2) * scale),
  };
}

export function tileKey(z: number, x: number, y: number): string {
  const n = 2 ** z;
  return `${z}/${((x % n) + n) % n}/${y}`;
}
