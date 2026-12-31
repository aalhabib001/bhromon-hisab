/** Route colours, taken in turn by each day or trip. */
export const PALETTES = {
  neon: ['#ff5d8f', '#4be36a', '#ffd93b', '#a974ff', '#3fc8ff', '#ff9142'],
  sunset: ['#ff6b4a', '#ffb23e', '#ff4f8b', '#ffd97a', '#d86bff', '#ff8f6b'],
  ice: ['#6fd6ff', '#b8f2ff', '#7f9bff', '#63f0d0', '#d5dcff', '#4fb0ff'],
};
export type PaletteName = keyof typeof PALETTES;

/** How the satellite picture is recoloured: contrast first, then a gain and a lift per channel. */
export interface MapStyle {
  /** 1 keeps the colours, 0 makes them grey. */
  saturation: number;
  /** Taken off every channel, which deepens the dark parts. */
  darken: number;
  /** Brightest value kept, so snow and sand don't outshine the routes. */
  ceiling: number;
  gain: [red: number, green: number, blue: number];
  lift: [red: number, green: number, blue: number];
}

export const MAP_STYLES = {
  night: { saturation: 0.95, darken: 18, ceiling: 165, gain: [0.7, 0.78, 0.73], lift: [3, 6, 8] },
  blue: { saturation: 0.35, darken: 18, ceiling: 165, gain: [0.5, 0.68, 1], lift: [4, 9, 22] },
  grey: { saturation: 0, darken: 18, ceiling: 165, gain: [0.75, 0.75, 0.75], lift: [5, 5, 5] },
  natural: { saturation: 1.15, darken: 4, ceiling: 235, gain: [0.95, 0.95, 0.95], lift: [0, 0, 0] },
} satisfies Record<string, MapStyle>;
export type MapStyleName = keyof typeof MAP_STYLES;
