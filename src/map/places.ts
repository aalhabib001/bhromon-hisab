import type { Film } from '../film/film';
import { type LatLon, WORLD } from '../geo';
import { loadVectorTile } from './vector-tiles';

export const PLACE_KINDS = ['city', 'town', 'suburb', 'village', 'quarter', 'neighbourhood'] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

export interface Place extends LatLon {
  name: string;
  kind: PlaceKind;
}

/** Zoom 8 tiles hold the cities and towns, zoom 12 tiles the smaller places. */
const TOWNS = { z: 8, max: 30 };
const SMALL_PLACES_ZOOM = 12;

async function placesIn(key: string): Promise<Place[]> {
  const [z, x, y] = key.split('/').map(Number);
  const layer = (await loadVectorTile(key)).layers.place;
  // Tiles over open sea have no place layer.
  if (!layer) return [];
  const places: Place[] = [];
  for (let i = 0; i < layer.length; i++) {
    const feature = layer.feature(i);
    const kind = PLACE_KINDS.find((k) => k === feature.properties.class);
    const name = feature.properties['name:en'] ?? feature.properties['name:latin'];
    const { geometry } = feature.toGeoJSON(x, y, z);
    if (!kind || typeof name !== 'string' || geometry.type !== 'Point') continue;
    places.push({ name, kind, lon: geometry.coordinates[0], lat: geometry.coordinates[1] });
  }
  return places;
}

/** Tiles the visible routes pass through, busiest first, trips counting extra. */
function tilesAlong(film: Film, z: number, max: number): string[] {
  const n = 2 ** z;
  const visits = new Map<string, number>();
  for (const leg of film.legs) {
    const touched = new Set<string>();
    leg.x.forEach((x, i) => {
      if (leg.hidden[i] || leg.jump[i]) return;
      const column = Math.floor(((((x / WORLD + 0.5) % 1) + 1) % 1) * n);
      touched.add(`${z}/${column}/${Math.floor((0.5 - leg.y[i] / WORLD) * n)}`);
    });
    for (const key of touched) visits.set(key, (visits.get(key) ?? 0) + (leg.trip === null ? 1 : 3));
  }
  return [...visits].sort((a, b) => b[1] - a[1]).slice(0, max).map(([key]) => key);
}

/**
 * Loads the place names around the film's routes.
 *
 * @param smallPlaceTiles most tiles with suburbs and villages to load
 * @throws when any tile fails; a later call retries only the failed ones
 */
export async function loadPlaces(film: Film, smallPlaceTiles: number): Promise<Place[]> {
  const keys = [...tilesAlong(film, TOWNS.z, TOWNS.max), ...tilesAlong(film, SMALL_PLACES_ZOOM, smallPlaceTiles)];
  const lists = await Promise.all(keys.map(placesIn));
  // A town appears in the tiles of both zoom levels.
  const unique = new Map(lists.flat().map((p) => [`${p.name}/${p.lat.toFixed(1)}/${p.lon.toFixed(1)}`, p]));
  return [...unique.values()];
}
