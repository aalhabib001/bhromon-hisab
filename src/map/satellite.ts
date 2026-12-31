import { clamp, smooth, WORLD } from '../geo';
import type { CameraPath } from '../film/camera';
import type { Format } from '../film/frame';
import { MAP_STYLES, type MapStyle, type MapStyleName } from '../render/style';
import { SATELLITE } from './sources';
import { tileKey, type TileRange, visibleTiles } from './tile-grid';

const SIZE = SATELLITE.tileSize;
/** The free tile server refuses requests that come too fast. */
const PARALLEL_REQUESTS = 6;
const ATTEMPTS = 5;
const FIRST_RETRY_MS = 500;
const TIMEOUT_MS = 15_000;
/** Zoom levels given up against pixel-perfect tiles. Sentinel-2 pictures are soft anyway. */
const FINEST_BIAS = 0.4;
/** Extra levels given up in the first pass, so a preview appears quickly. */
const DRAFT_EXTRA_BIAS = 1.5;
/** Neighbouring frames need the same tiles, so only every nth is checked. */
const PLAN_EVERY_FRAMES = 3;
const MOSAIC_REFRESH_MS = 300;

interface Mosaic {
  key: string;
  canvas: HTMLCanvasElement;
  /** Tiles loaded when this was painted, or null when it has no gaps. */
  gapsAt: number | null;
  paintedAt: number;
}

/** Zoom level to draw and how far it has faded in over the level below. */
function levelFor(scale: number, bias: number): { z: number; mix: number } {
  const ideal = Math.log2(WORLD / SIZE / scale) - bias;
  const z = clamp(Math.ceil(ideal), 1, SATELLITE.maxZoom);
  return { z, mix: z === 1 ? 1 : smooth((ideal - (z - 1)) / 0.35) };
}

function recolour(pixels: Uint8ClampedArray, { saturation, darken, ceiling, gain, lift }: MapStyle): void {
  for (let i = 0; i < pixels.length; i += 4) {
    const grey = (pixels[i] + pixels[i + 1] + pixels[i + 2]) / 3;
    for (let c = 0; c < 3; c++) {
      pixels[i + c] = clamp(grey + (pixels[i + c] - grey) * saturation - darken, 0, ceiling) * gain[c] + lift[c];
    }
  }
}

/** Loads the satellite tiles a film needs and paints them under the camera. */
export class SatelliteMap {
  /** null marks a tile that could not be loaded. */
  private readonly tiles = new Map<string, HTMLCanvasElement | null>();
  private readonly mosaics = new Map<number, Mosaic>();
  private loaded = 0;
  private bias = FINEST_BIAS;
  private style: MapStyleName = 'night';

  /**
   * Loads every tile the camera will see, coarse levels first.
   *
   * @param maxTiles sharpness limit; 900 tiles take about 230 MB of memory
   * @param onDraft called once the whole film can be shown, still blurry
   * @returns share of tiles that failed, 0..1
   */
  async prepare(
    camera: CameraPath,
    style: MapStyleName,
    maxTiles: number,
    signal: AbortSignal,
    onProgress: (share: number) => void,
    onDraft: () => void,
  ): Promise<number> {
    // Tiles are stored recoloured; for another style they come from the browser's cache again.
    if (style !== this.style) this.tiles.clear();
    this.style = style;
    this.bias = FINEST_BIAS;
    let draft: Set<string>;
    let wanted: Set<string>;
    for (;;) {
      draft = this.plan(camera, this.bias + DRAFT_EXTRA_BIAS);
      wanted = new Set([...draft, ...this.plan(camera, this.bias)]);
      if (wanted.size <= maxTiles) break;
      this.bias += 0.25;
    }
    for (const [key, tile] of this.tiles) if (!wanted.has(key) || !tile) this.tiles.delete(key);
    this.mosaics.clear();

    const missing = [...wanted].filter((k) => !this.tiles.has(k));
    let done = 0;
    const load = async (keys: string[]) => {
      const queue = [...keys];
      const worker = async () => {
        for (let key = queue.shift(); key && !signal.aborted; key = queue.shift()) {
          await this.load(key, signal);
          if (!signal.aborted) onProgress(++done / missing.length);
        }
      };
      await Promise.all(Array.from({ length: PARALLEL_REQUESTS }, worker));
      signal.throwIfAborted();
    };
    await load(missing.filter((k) => draft.has(k)));
    onDraft();
    await load(missing.filter((k) => !draft.has(k)));
    return [...wanted].filter((k) => this.tiles.get(k) === null).length / wanted.size;
  }

  draw(ctx: CanvasRenderingContext2D, format: Format, cx: number, cy: number, scale: number): void {
    const { z, mix } = levelFor(scale, this.bias);
    for (const level of this.mosaics.keys()) if (level !== z && level !== z - 1) this.mosaics.delete(level);
    ctx.imageSmoothingQuality = 'medium';
    if (mix < 1) this.drawLevel(ctx, format, z - 1, cx, cy, scale, 1);
    this.drawLevel(ctx, format, z, cx, cy, scale, mix);
  }

  private plan(camera: CameraPath, bias: number): Set<string> {
    const keys = new Set<string>();
    for (let frame = 0; frame < camera.x.length; frame += PLAN_EVERY_FRAMES) {
      const { z, mix } = levelFor(camera.scale[frame], bias);
      for (const level of mix < 1 ? [z - 1, z] : [z]) {
        // Slightly wider than the picture, to cover the frames in between.
        const r = visibleTiles(camera.format, level, camera.x[frame], camera.y[frame], camera.scale[frame] * 1.04);
        for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) keys.add(tileKey(level, x, y));
      }
    }
    return keys;
  }

  private async load(key: string, signal: AbortSignal): Promise<void> {
    const [z, x, y] = key.split('/').map(Number);
    for (let attempt = 1; attempt <= ATTEMPTS; attempt++) {
      try {
        const reply = await fetch(SATELLITE.url(z, x, y), { signal: AbortSignal.any([signal, AbortSignal.timeout(TIMEOUT_MS)]) });
        if (!reply.ok) throw new Error(`Satellite tile ${key}: HTTP ${reply.status}`);
        const picture = await createImageBitmap(await reply.blob());
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = SIZE;
        const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
        ctx.drawImage(picture, 0, 0, SIZE, SIZE);
        picture.close();
        const image = ctx.getImageData(0, 0, SIZE, SIZE);
        recolour(image.data, MAP_STYLES[this.style]);
        ctx.putImageData(image, 0, 0);
        this.tiles.set(key, canvas);
        this.loaded++;
        return;
      } catch (e) {
        if (signal.aborted) return;
        if (attempt === ATTEMPTS) console.error(e);
        else await new Promise((r) => setTimeout(r, FIRST_RETRY_MS * 2 ** (attempt - 1)));
      }
    }
    this.tiles.set(key, null);
  }

  /** One canvas per zoom level: drawing tiles one by one would show seams between them. */
  private mosaic(z: number, r: TileRange): Mosaic {
    const key = `${r.x0},${r.y0},${r.x1},${r.y1}`;
    const old = this.mosaics.get(z);
    if (old?.key === key) {
      const canImprove = old.gapsAt !== null && old.gapsAt !== this.loaded;
      if (!canImprove || performance.now() - old.paintedAt < MOSAIC_REFRESH_MS) return old;
    }
    const canvas = old?.canvas ?? document.createElement('canvas');
    canvas.width = (r.x1 - r.x0 + 1) * SIZE;
    canvas.height = (r.y1 - r.y0 + 1) * SIZE;
    const ctx = canvas.getContext('2d')!;
    let gaps = false;
    for (let x = r.x0; x <= r.x1; x++) {
      for (let y = r.y0; y <= r.y1; y++) {
        const left = (x - r.x0) * SIZE;
        const top = (y - r.y0) * SIZE;
        const tile = this.tiles.get(tileKey(z, x, y));
        if (tile) ctx.drawImage(tile, left, top);
        else {
          gaps = true;
          this.drawAncestor(ctx, z, x, y, left, top);
        }
      }
    }
    const mosaic = { key, canvas, gapsAt: gaps ? this.loaded : null, paintedAt: performance.now() };
    this.mosaics.set(z, mosaic);
    return mosaic;
  }

  /** Fills a missing tile with the matching part of the nearest coarser one. */
  private drawAncestor(ctx: CanvasRenderingContext2D, z: number, x: number, y: number, left: number, top: number): void {
    for (let up = 1; up < z; up++) {
      const n = 2 ** up;
      const tile = this.tiles.get(tileKey(z - up, Math.floor(x / n), Math.floor(y / n)));
      if (!tile) continue;
      const part = SIZE / n;
      ctx.drawImage(tile, (((x % n) + n) % n) * part, (y % n) * part, part, part, left, top, SIZE, SIZE);
      return;
    }
  }

  private drawLevel(ctx: CanvasRenderingContext2D, format: Format, z: number, cx: number, cy: number, scale: number, alpha: number): void {
    const range = visibleTiles(format, z, cx, cy, scale);
    const { canvas } = this.mosaic(z, range);
    const span = WORLD / 2 ** z;
    const zoom = span / SIZE / scale;
    ctx.globalAlpha = alpha;
    ctx.drawImage(
      canvas,
      format.width / 2 + (range.x0 * span - WORLD / 2 - cx) / scale,
      format.height / 2 - (WORLD / 2 - range.y0 * span - cy) / scale,
      canvas.width * zoom,
      canvas.height * zoom,
    );
    ctx.globalAlpha = 1;
  }
}
