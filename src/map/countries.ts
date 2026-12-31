import { geoBounds, geoContains } from 'd3-geo';
import { feature } from 'topojson-client';
import type { GeometryCollection, Topology } from 'topojson-specification';
import type { LatLon } from '../geo';

/** Name of the country at a position, or null at sea. */
export type CountryAt = (at: LatLon) => string | null;

let loaded: Promise<CountryAt> | undefined;

/** Loads the country shapes (Natural Earth, public domain) that come with the app, once. A failed download is tried again on the next call. */
export function loadCountries(): Promise<CountryAt> {
  if (!loaded) {
    loaded = readShapes();
    loaded.catch(() => (loaded = undefined));
  }
  return loaded;
}

async function readShapes(): Promise<CountryAt> {
  const { default: atlas } = await import('world-atlas/countries-50m.json');
  const topology = atlas as unknown as Topology<{ countries: GeometryCollection<{ name: string }> }>;
  const shapes = feature(topology, topology.objects.countries).features.map((f) => ({ f, box: geoBounds(f) }));
  const known = new Map<string, string | null>();
  return ({ lat, lon }) => {
    const key = `${lat.toFixed(2)},${lon.toFixed(2)}`;
    let name = known.get(key);
    if (name === undefined) {
      const hit = shapes.find(({ f, box: [[west, south], [east, north]] }) => {
        const inside = lat >= south && lat <= north && (west <= east ? lon >= west && lon <= east : lon >= west || lon <= east);
        return inside && geoContains(f, [lon, lat]);
      });
      known.set(key, (name = hit?.f.properties.name ?? null));
    }
    return name;
  };
}
