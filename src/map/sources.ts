/** Satellite pictures. The credit must stay visible in every video (CC BY 4.0). */
export const SATELLITE = {
  url: (z: number, x: number, y: number) =>
    `https://tiles.maps.eox.at/wmts/1.0.0/s2cloudless_3857/default/g/${z}/${y}/${x}.jpg`,
  tileSize: 256,
  maxZoom: 14,
  credit: 'Sentinel-2 cloudless (cloudless.eox.at) by EOX IT Services GmbH, modified Copernicus Sentinel data 2016, CC BY 4.0, colours changed',
};

/** Place names and borders. The credit must stay visible in every video that shows them (ODbL). */
export const OPEN_MAP = {
  tileJson: 'https://tiles.openfreemap.org/planet',
  credit: '© OpenStreetMap contributors, OpenMapTiles, OpenFreeMap',
};
