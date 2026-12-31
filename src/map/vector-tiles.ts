import { VectorTile } from '@mapbox/vector-tile';
import { PbfReader } from 'pbf';
import { OPEN_MAP } from './sources';

const cache = new Map<string, Promise<VectorTile>>();
let template: Promise<string> | undefined;

async function fetchOk(url: string): Promise<Response> {
  const reply = await fetch(url);
  if (!reply.ok) throw new Error(`${url}: HTTP ${reply.status}`);
  return reply;
}

async function download(key: string): Promise<VectorTile> {
  template ??= fetchOk(OPEN_MAP.tileJson).then(async (r) => (await r.json()).tiles[0]);
  const [z, x, y] = key.split('/');
  const url = (await template).replace('{z}', z).replace('{x}', x).replace('{y}', y);
  return new VectorTile(new PbfReader(new Uint8Array(await (await fetchOk(url)).arrayBuffer())));
}

/**
 * Loads a tile with names and borders once. A failed tile is tried again on the next call.
 *
 * @param key "z/x/y"
 */
export function loadVectorTile(key: string): Promise<VectorTile> {
  let tile = cache.get(key);
  if (!tile) {
    cache.set(key, (tile = download(key)));
    tile.catch(() => {
      cache.delete(key);
      template = undefined;
    });
  }
  return tile;
}
