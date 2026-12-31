import type { CameraPath } from '../film/camera';
import type { Format } from '../film/frame';
import { clamp, WORLD } from '../geo';
import { tileKey, visibleTiles } from './tile-grid';
import { loadVectorTile } from './vector-tiles';

/** Border tiles stay sharp when enlarged to this many pixels, which keeps downloads small. */
const TILE_PX = 1024;
const MAX_ZOOM = 8;
/** Further out than this the state borders would cover the map. */
const STATE_MIN_ZOOM = 5;
const PLAN_EVERY_FRAMES = 10;
const STYLE = { country: { width: 2.2, alpha: 0.5 }, state: { width: 1.2, alpha: 0.24 } };

interface BorderTile {
  /** Lines in tile units, 0 to extent. */
  country: Path2D;
  state: Path2D;
  extent: number;
}

const zoomFor = (scale: number) => clamp(Math.floor(Math.log2(WORLD / TILE_PX / scale)), 0, MAX_ZOOM);

async function loadTile(key: string): Promise<BorderTile | null> {
  const layer = (await loadVectorTile(key)).layers.boundary;
  // Tiles over open sea have no borders.
  if (!layer) return null;
  const tile = { country: new Path2D(), state: new Path2D(), extent: layer.extent };
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const { admin_level: level, maritime } = feature.properties;
    if (maritime || (level !== 2 && level !== 4)) continue;
    const path = level === 2 ? tile.country : tile.state;
    for (const line of feature.loadGeometry()) line.forEach((p, n) => (n ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
  }
  return tile;
}

/** Thin country and state borders. */
export class BorderMap {
  private readonly tiles = new Map<string, BorderTile>();

  /**
   * Loads the borders the camera will see.
   *
   * @throws when a tile fails; the ones that did load are drawn
   */
  async prepare(camera: CameraPath): Promise<void> {
    const keys = new Set<string>();
    for (let frame = 0; frame < camera.x.length; frame += PLAN_EVERY_FRAMES) {
      const z = zoomFor(camera.scale[frame]);
      const r = visibleTiles(camera.format, z, camera.x[frame], camera.y[frame], camera.scale[frame] * 1.04);
      for (let x = r.x0; x <= r.x1; x++) for (let y = r.y0; y <= r.y1; y++) keys.add(tileKey(z, x, y));
    }
    await Promise.all(
      [...keys].map(async (key) => {
        if (this.tiles.has(key)) return;
        const tile = await loadTile(key);
        if (tile) this.tiles.set(key, tile);
      }),
    );
  }

  /** @param zoom canvas pixels per video pixel */
  draw(ctx: CanvasRenderingContext2D, format: Format, cx: number, cy: number, scale: number, zoom: number): void {
    const z = zoomFor(scale);
    const span = WORLD / 2 ** z;
    const range = visibleTiles(format, z, cx, cy, scale);
    ctx.strokeStyle = '#fff';
    for (let x = range.x0; x <= range.x1; x++) {
      for (let y = range.y0; y <= range.y1; y++) {
        const tile = this.tiles.get(tileKey(z, x, y));
        if (!tile) continue;
        const px = span / scale / tile.extent;
        ctx.save();
        ctx.setTransform(
          zoom * px, 0, 0, zoom * px,
          zoom * (format.width / 2 + (x * span - WORLD / 2 - cx) / scale),
          zoom * (format.height / 2 - (WORLD / 2 - y * span - cy) / scale),
        );
        // Neighbouring tiles repeat each other's edge; drawn twice, the line would be brighter there.
        ctx.beginPath();
        ctx.rect(0, 0, tile.extent, tile.extent);
        ctx.clip();
        for (const kind of z >= STATE_MIN_ZOOM ? (['state', 'country'] as const) : (['country'] as const)) {
          ctx.globalAlpha = STYLE[kind].alpha;
          ctx.lineWidth = STYLE[kind].width / px;
          ctx.stroke(tile[kind]);
        }
        ctx.restore();
      }
    }
  }
}
